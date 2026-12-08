// The pieces under Rift Horde that other 2D views can share: the spatial hash, sprite motion,
// pooled particles, input vectors, the element-keyed effect lookups, and the saves.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { SpatialHash } from '../../js/survivors/sim/spatial-hash.js';
import { compose, crowdMotion, motionState, stamp, MOTION } from '../../js/systems/sprite-motion.js';
import { Particles2D } from '../../js/systems/particles-2d.js';
import { keyVector, stickVector, dragStick, STICK_RADIUS, STICK_DEAD } from '../../js/survivors/input.js';
import { viewScale, MIN_VIEW_PORTRAIT, MIN_VIEW_LANDSCAPE } from '../../js/survivors/render/renderer2d.js';
import { abilityColors, projectileSprite, impactSprite, elementPalette, elementProjectileSprite, elementImpactSprite } from '../../js/tactical/fx-presets.js';
import { ABILITIES } from '../../js/tactical/abilities.js';

test('the spatial hash finds every entry in reach, once each', () => {
    const h = new SpatialHash(100, 32);
    const pts = [];
    for (let i = 0; i < 100; i++) { pts.push([(i * 37) % 400 - 200, (i * 91) % 400 - 200]); h.insert(i, ...pts[i]); }
    const out = new Int32Array(100);
    const n = h.query(10, -20, 60, out);
    const found = new Set(out.subarray(0, n));
    assert.equal(found.size, n, 'no duplicates');
    pts.forEach(([x, y], i) => { if (Math.hypot(x - 10, y + 20) <= 60) assert.ok(found.has(i), `entry ${i}`); });
});

test('the hit recoil starts and ends at rest', () => {
    const st = motionState('Swing', 1);
    stamp(st, 'recoil', 1000);
    const mid = compose(st, { now: 1000 + MOTION.recoilMs / 2, facing: 1 });
    assert.ok(mid.dx < 0, 'it rocks back');
    const after = compose(st, { now: 1000 + MOTION.recoilMs + 1, facing: 1 });
    assert.equal(after.dx, 0);
    assert.equal(after.sy, 1);
});

test('a fall outranks an attack, and the body fades', () => {
    const st = motionState('Swing', 2);
    stamp(st, 'attack', 0);
    st.hp = 0;
    compose(st, { now: 0, facing: 1 });           // the fall starts on the first frame it's seen
    const a = compose(st, { now: 400, facing: 1 });
    assert.ok(a.rot > 0.5, 'toppling');
    assert.ok(a.alpha < 1);
    const kept = compose(motionState(), { now: 0, facing: 1 });
    assert.equal(kept.alpha, 1);
});

test('crowd motion squashes a freshly hit enemy and settles after', () => {
    const out = {};
    crowdMotion(out, 0, MOTION.recoilMs / 2, 3);
    assert.ok(out.sy < 1);
    crowdMotion(out, 0, Infinity, 3);
    assert.equal(out.sy, 1);
});

test('particles expire, and a layer never holds more than its capacity', () => {
    const p = new Particles2D({ unit: 16 });
    const cap = p.layers.spark.cap;
    for (let i = 0; i < 10; i++) p.burst({ x: 0, y: 0 }, { layer: 'spark', count: cap / 4, life: [0.1, 0.2] });
    assert.equal(p.layers.spark.n, cap);
    p.update(0.05); p.update(0.05); p.update(0.05); p.update(0.1);
    assert.equal(p.count, 0);
});

test('keys give a full-speed move, diagonals included', () => {
    assert.deepEqual(keyVector(new Set(['KeyD'])), { x: 1, y: 0 });
    const d = keyVector(new Set(['KeyW', 'ArrowRight']));
    assert.ok(Math.abs(Math.hypot(d.x, d.y) - 1) < 1e-9 && d.x > 0 && d.y < 0);
    assert.deepEqual(keyVector(new Set(['KeyA', 'KeyD'])), { x: 0, y: 0 }, 'opposite keys cancel');
});

test('the joystick ignores a resting thumb and caps at full speed', () => {
    assert.deepEqual(stickVector(STICK_RADIUS * STICK_DEAD * 0.5, 0), { x: 0, y: 0 });
    const half = stickVector(STICK_RADIUS * (STICK_DEAD + (1 - STICK_DEAD) / 2), 0);
    assert.ok(Math.abs(half.x - 0.5) < 1e-9);
    const far = stickVector(0, STICK_RADIUS * 3);
    assert.ok(Math.abs(far.y - 1) < 1e-9);
});

test('an upright phone and a wide screen both show a fair slice of the world', () => {
    for (const [w, h, dpr] of [[375, 667, 2], [390, 844, 3], [360, 740, 3]]) {
        const s = viewScale(w, h, dpr);
        assert.ok(w * dpr / s >= MIN_VIEW_PORTRAIT, `${w}x${h}: wide enough`);
        assert.ok(Number.isInteger(s), 'crisp whole-pixel scale');
    }
    for (const [w, h, dpr] of [[1280, 800, 1], [1920, 1080, 1], [844, 390, 3]]) {
        assert.ok(h * dpr / viewScale(w, h, dpr) >= MIN_VIEW_LANDSCAPE, `${w}x${h}: tall enough`);
    }
});

test('element-keyed effect lookups match what abilities of that element use', () => {
    for (const [key, ab] of Object.entries(ABILITIES)) {
        if (!ab.element) continue;
        if (elementPalette(ab.element)) assert.deepEqual(abilityColors(key), elementPalette(ab.element), key);
        assert.equal(impactSprite(key), elementImpactSprite(ab.element, ab.animType), key);
        if (ab.animType !== 'shot') assert.equal(projectileSprite(key), elementProjectileSprite(ab.element, ab.animType), key);
    }
    assert.equal(elementProjectileSprite('fire', 'shot'), 'projectile_arrow');
    assert.equal(elementPalette('nonsense'), null);
});

test('the joystick stays where the finger landed, unless set to follow it', () => {
    const fixed = dragStick({ x0: 100, y0: 100, x: 100, y: 100 }, 400, 100);
    assert.deepEqual([fixed.x0, fixed.y0], [100, 100], 'anchored');
    // Turning back from far out works straight away: anchored, the vector flips at once.
    assert.ok(stickVector(fixed.x - fixed.x0, 0).x > 0.99);
    const back = dragStick(fixed, 60, 100);
    assert.ok(stickVector(back.x - back.x0, 0).x < 0);

    const follow = dragStick({ x0: 100, y0: 100, x: 100, y: 100 }, 400, 100, true);
    assert.ok(follow.x0 > 100, 'the ring trails the finger');
    assert.ok(Math.abs((follow.x - follow.x0) - STICK_RADIUS * 1.4) < 1e-9);
});
