// The Rift Horde stage sim: determinism, the director, weapons, picks, statuses, the boss and
// the end of a stage. Headless: no DOM, the sim never reads the clock or Math.random.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createWorld, step, snapshotHash, setView, endStage } from '../../js/survivors/sim/world.js';
import { applyChoice, rollChoices, banishChoice } from '../../js/survivors/sim/progression.js';
import { spawnEnemy, hitEnemy, dropGem } from '../../js/survivors/sim/combat.js';
import { newWeaponSlot } from '../../js/survivors/sim/weapons.js';
import { refreshHero } from '../../js/survivors/sim/hero.js';
import { WEAPON_IDS, EVOLUTIONS } from '../../js/survivors/data/weapons.js';
import { PASSIVES } from '../../js/survivors/data/passives.js';
import { STEP, CAPS, MAX_WEAPONS, MAX_PASSIVES, WEAPON_MAX_LEVEL, BOSS_AT } from '../../js/survivors/data/economy.js';

const run = (w, secs, input = () => ({ x: 0, y: 0 }), pick = 0) => {
    const until = w.t + secs;
    while (!w.over && w.t < until) {
        if (w.choices) { applyChoice(w, pick); continue; }
        step(w, input(w));
    }
};
const circling = (w) => ({ x: Math.cos(w.t * 0.4), y: Math.sin(w.t * 0.4) });
const kindOf = (w) => ({ ...w.waves.pool[0].kind, ranged: null });
const HERO_TOUCH = 7 + 6;

/** A hero with no weapons, so a test controls every hit. */
function bareWorld(opts = {}) {
    const w = createWorld({ seed: 3, classKey: 'evoker', events: true, ...opts });
    w.hero.weapons.length = 0;
    w.director.acc = -1e9;            // the director spawns nothing
    return w;
}

test('the same seed and moves give the same stage', () => {
    const a = createWorld({ seed: 42, classKey: 'runebow', events: false });
    const b = createWorld({ seed: 42, classKey: 'runebow', events: false });
    run(a, 120, circling); run(b, 120, circling);
    assert.equal(snapshotHash(a), snapshotHash(b));
    const c = createWorld({ seed: 43, classKey: 'runebow', events: false });
    run(c, 120, circling);
    assert.notEqual(snapshotHash(a), snapshotHash(c), 'another seed plays differently');
});

test('the hero moves at the same speed on a diagonal as straight ahead', () => {
    const a = bareWorld(), b = bareWorld();
    for (let i = 0; i < 60; i++) { step(a, { x: 1, y: 0 }); step(b, { x: 1, y: 1 }); }
    assert.ok(Math.abs(Math.hypot(a.hero.x, a.hero.y) - Math.hypot(b.hero.x, b.hero.y)) < 1e-6);
});

test('enemies arrive from just out of sight and close in on the hero', () => {
    const w = createWorld({ seed: 5, classKey: 'warden', events: false });
    setView(w, 150, 100);
    w.hero.weapons.length = 0;
    w.director.acc = 5;                  // a few spawns are due on the first step
    step(w, { x: 0, y: 0 });
    const es = w.pools.enemies.items.filter(e => e.alive);
    assert.ok(es.length > 0);
    for (const e of es) {
        assert.ok(Math.abs(e.x) > 150 || Math.abs(e.y) > 100, 'spawned off screen');
    }
    const d0 = es.map(e => Math.hypot(e.x, e.y));
    run(w, 1);
    assert.ok(es.filter(e => e.alive).every((e, i) => Math.hypot(e.x, e.y) <= d0[i] + 1), 'they walk toward the hero');
});

test('the crowd never outgrows the enemy pool', () => {
    const w = createWorld({ seed: 9, classKey: 'warden', events: false });
    w.hero.weapons.length = 0;
    Object.defineProperty(w.hero, 'hp', { get: () => 999, set: () => {} });
    w.t = 840;
    run(w, 40);
    assert.ok(w.pools.enemies.alive <= CAPS.enemies);
    for (let i = 0; i < CAPS.enemies + 50; i++) spawnEnemy(w, kindOf(w), 500, 500);
    assert.equal(w.pools.enemies.alive, CAPS.enemies, 'spawns past the cap are dropped');
});

test('each kind of weapon hurts an enemy standing in its reach', () => {
    const reach = { fire_bolt: [40, 0], rune_arrow: [40, 0], spirit_wisps: [40, 0], chain_thunder: [60, 0], thorn_ring: [20, 0], ward: [40, 0],
        phantasm: [56, 0], life_drain: [60, 0], temporal_slip: [30, 0], stone_fist: [30, 0], cleave: [30, 0], rune_edge: [60, 0],
        frost_nova: [30, 0], smite: [60, 0], void_rift: [60, 0], arrow_rain: [60, 0], acid_flask: [60, 0] };
    for (const id of WEAPON_IDS) {
        const w = bareWorld();
        w.hero.weapons.push(newWeaponSlot(id));
        refreshHero(w);
        const [x, y] = reach[id] ?? [30, 0];
        const kind = { ...kindOf(w), hp: 10000, speed: 0, contact: 0 };
        const e = spawnEnemy(w, kind, x, y);
        for (let i = 0; i < 240; i++) step(w, { x: 0, y: 0 });
        assert.ok(e.hp < e.maxHp, `${id} hurt it`);
    }
});

test('poison eats away each second, weakened foes take more, frozen foes stand still', () => {
    const w = bareWorld();
    const kind = { ...kindOf(w), hp: 1000, contact: 0, armor: 0 };
    const e = spawnEnemy(w, kind, 200, 0);
    hitEnemy(w, e, 1, -1, { status: 'poison', statusChance: 1, statusPow: 4, statusTime: 3 });
    const hp = e.hp;
    for (let i = 0; i < Math.round(1 / STEP); i++) step(w, { x: 0, y: 0 });
    assert.ok(hp - e.hp >= 3 && hp - e.hp <= 5, `about 4 poison damage (${hp - e.hp})`);

    const a = spawnEnemy(w, kind, 300, 0), b = spawnEnemy(w, kind, 300, 50);
    hitEnemy(w, b, 1, -1, { status: 'weaken', statusChance: 1, statusTime: 5 });
    const chance = w.rng.chance;
    w.rng.chance = () => false;           // no crits
    const da = hitEnemy(w, a, 40, -1), db = hitEnemy(w, b, 40, -1);
    w.rng.chance = chance;
    assert.ok(db > da, 'weakened takes more');

    const f = spawnEnemy(w, kind, 250, 0);
    hitEnemy(w, f, 1, -1, { status: 'freeze', statusChance: 1, statusTime: 1 });
    const x = f.x;
    for (let i = 0; i < 20; i++) step(w, { x: 0, y: 0 });
    assert.ok(Math.abs(f.x - x) < 0.5 && f.frozen);
});

test('a confused enemy wanders away from the hero', () => {
    const w = bareWorld();
    const e = spawnEnemy(w, { ...kindOf(w), hp: 1000, contact: 0 }, 100, 0);
    hitEnemy(w, e, 1, -1, { status: 'confuse', statusChance: 1, statusTime: 2 });
    for (let i = 0; i < 30; i++) step(w, { x: 0, y: 0 });
    assert.ok(e.x > 100, 'moved away');
});

test('an archer stops at range and its arrows hurt the hero', () => {
    const w = bareWorld();
    const archer = w.waves.pool.find(p => p.kind.ranged).kind;
    const e = spawnEnemy(w, { ...archer, contact: 0 }, archer.ranged.range * 0.6, 0);
    e.shootT = 0;
    const hp = w.hero.hp;
    for (let i = 0; i < 180; i++) step(w, { x: 0, y: 0 });
    assert.ok(Math.hypot(e.x, e.y) > HERO_TOUCH, 'it never closed to melee');
    assert.ok(w.hero.hp < hp, 'its shots landed');
});

test('the boss winds up, then uses its attacks in turn, and changes look at each phase', () => {
    const w = createWorld({ seed: 3, classKey: 'evoker', realmId: 'verdant_wilds', events: true });
    w.hero.weapons.length = 0;
    w.director.acc = -1e9;
    Object.defineProperty(w.hero, 'hp', { get: () => 999, set: () => {} });
    w.t = BOSS_AT;
    step(w, { x: 0, y: 0 });
    const boss = w.bossEnemy;
    assert.ok(boss.k.art?.length > 1, 'it has phase art');
    const kinds = new Set();
    for (let i = 0; i < 60 * 30; i++) {
        step(w, { x: 0, y: 0 });
        for (const ev of w.events) if (ev.type === 'bossAttack') kinds.add(ev.kind);
        w.events.length = 0;
    }
    assert.deepEqual([...kinds].sort(), ['burst', 'charge', 'hazards']);
    hitEnemy(w, boss, boss.maxHp * 0.6, -1);
    step(w, { x: 0, y: 0 });
    assert.equal(boss.phase, 1, 'it reached its next phase');
});

test('a kill drops a gem, and walking over enough gems queues a level-up pick', () => {
    const w = bareWorld();
    const e = spawnEnemy(w, { ...kindOf(w), hp: 1 }, 0, 0);
    hitEnemy(w, e, 50, -1);
    assert.equal(w.kills, 1);
    assert.ok(w.pools.gems.items.some(g => g.alive));
    w.hero.xp = w.hero.xpNext - 1;
    for (let i = 0; i < 30 && !w.choices; i++) step(w, { x: 0, y: 0 });
    assert.ok(w.choices?.length >= 1, 'a pick opened');
    assert.equal(w.hero.level, 2);
    const t = w.t;
    step(w, { x: 1, y: 0 });
    assert.equal(w.t, t, 'the stage waits while a pick is open');
});

test('picking a weapon again raises its level, up to the top', () => {
    const w = bareWorld();
    w.hero.weapons.push(newWeaponSlot('fire_bolt'));
    for (let l = 2; l <= WEAPON_MAX_LEVEL + 2; l++) {
        w.pendingChoices = 1;
        w.choices = [{ type: 'weapon', id: 'fire_bolt', level: Math.min(l, WEAPON_MAX_LEVEL) }];
        applyChoice(w, 0);
    }
    assert.equal(w.hero.weapons[0].level, WEAPON_MAX_LEVEL);
    w.pendingChoices = 1;
    assert.ok(!rollChoices(w).some(c => c.type === 'weapon' && c.id === 'fire_bolt'), 'a maxed weapon is not offered');
});

test('picks never offer more weapons or passives than the hero can hold', () => {
    const w = bareWorld();
    for (const id of WEAPON_IDS.slice(0, MAX_WEAPONS)) w.hero.weapons.push(newWeaponSlot(id));
    for (const id of Object.keys(PASSIVES).slice(0, MAX_PASSIVES)) w.hero.passives.push({ id, level: 1 });
    for (let i = 0; i < 50; i++) {
        for (const c of rollChoices(w)) {
            if (c.type === 'weapon') assert.ok(w.hero.weapons.some(x => x.id === c.id), `new weapon ${c.id} offered with full slots`);
            if (c.type === 'passive') assert.ok(w.hero.passives.some(x => x.id === c.id), `new passive ${c.id} offered with full slots`);
        }
    }
});

test('with nothing left to learn, a pick offers gold or a heal', () => {
    const w = bareWorld();
    for (const id of WEAPON_IDS.slice(0, MAX_WEAPONS)) { const s = newWeaponSlot(id); s.level = WEAPON_MAX_LEVEL; w.hero.weapons.push(s); }
    for (const id of Object.keys(PASSIVES).slice(0, MAX_PASSIVES)) w.hero.passives.push({ id, level: PASSIVES[id].max });
    const types = rollChoices(w).map(c => c.type).sort();
    assert.deepEqual(types, ['gold', 'heal']);
});

test('a banished card never comes up again', () => {
    const w = bareWorld();
    w.banishes = 1;
    w.pendingChoices = 1;
    w.choices = rollChoices(w);
    const gone = w.choices[0].id;
    assert.ok(banishChoice(w, 0));
    for (let i = 0; i < 40; i++) assert.ok(!rollChoices(w).some(c => c.id === gone));
});

test('a passive raises the stat it names', () => {
    const w = bareWorld();
    const speed = w.hero.speed, hp = w.hero.maxHp;
    w.hero.passives.push({ id: 'swiftness', level: 2 }, { id: 'vigor', level: 1 });
    refreshHero(w);
    assert.ok(Math.abs(w.hero.speed - speed * (1 + 2 * PASSIVES.swiftness.per)) < 1e-9);
    assert.ok(w.hero.maxHp > hp && w.hero.hp === w.hero.maxHp, 'more max HP is filled in');
});

test('burning hurts every second, and stunned enemies stand still', () => {
    const w = bareWorld();
    const e = spawnEnemy(w, { ...kindOf(w), hp: 1000, contact: 0 }, 200, 0);
    hitEnemy(w, e, 1, -1, { status: 'burn', statusChance: 1, statusPow: 5, statusTime: 2 });
    const hp = e.hp;
    for (let i = 0; i < Math.round(1 / STEP); i++) step(w, { x: 0, y: 0 });
    assert.ok(hp - e.hp >= 4 && hp - e.hp <= 6, `about 5 burn damage in a second (${hp - e.hp})`);
    hitEnemy(w, e, 1, -1, { status: 'stun', statusChance: 1, statusTime: 0.5 });
    const x = e.x;
    step(w, { x: 0, y: 0 });
    assert.ok(Math.abs(e.x - x) < 0.5, 'stunned');
});

test('the realm\'s boss arrives on time and calls its reserves at half health', () => {
    const w = bareWorld();
    Object.defineProperty(w.hero, 'hp', { get: () => 999, set: () => {} });
    w.t = BOSS_AT - 0.5;
    run(w, 1);
    assert.ok(w.bossSpawned && w.bossEnemy?.alive, 'the boss is here');
    const boss = w.bossEnemy;
    const phases = w.boss.phases;
    assert.ok(phases.length >= 1);
    const before = w.pools.enemies.alive;
    hitEnemy(w, boss, boss.maxHp * (1 - phases[0].at) + boss.armor + 1, -1);
    step(w, { x: 0, y: 0 });
    assert.ok(w.pools.enemies.alive > before, 'the phase summoned adds');
    assert.ok(w.events.some(e => e.type === 'bossPhase'));
});

test('slaying the boss clears the realm and pays a bonus', () => {
    const w = bareWorld();
    w.t = BOSS_AT;
    step(w, { x: 0, y: 0 });
    const boss = w.bossEnemy;
    hitEnemy(w, boss, boss.maxHp * 10, -1);
    step(w, { x: 0, y: 0 });
    assert.ok(w.over && w.result.cleared);
    const lost = bareWorld();
    lost.t = BOSS_AT;
    endStage(lost, false);
    assert.ok(w.result.gold > lost.result.gold);
});

test('a hero at no health falls, and the stage ends', () => {
    const w = bareWorld();
    w.hero.hp = 1;
    spawnEnemy(w, { ...kindOf(w), contact: 50, speed: 0 }, 0, 0);
    step(w, { x: 0, y: 0 });
    assert.ok(w.over);
    assert.equal(w.result.cleared, false);
    const t = w.t;
    step(w, { x: 1, y: 0 });
    assert.equal(w.t, t, 'nothing steps after the end');
});

test('a top-level weapon with its passive evolves when a chest opens, and leaves the pool', () => {
    const w = bareWorld();
    const slot = newWeaponSlot('fire_bolt');
    slot.level = WEAPON_MAX_LEVEL;
    w.hero.weapons.push(slot);
    w.hero.passives.push({ id: EVOLUTIONS.sunfire_barrage.passive, level: 1 });
    refreshHero(w);
    const before = slot.stats.dmg;
    dropGem(w, 0, 0, 0, 'chest');
    step(w, { x: 0, y: 0 });
    assert.equal(slot.id, 'sunfire_barrage');
    assert.ok(slot.stats.dmg > before, 'stronger than the top-level weapon');
    assert.equal(w.choices, null, 'the chest went to the evolution, not a pick');
    assert.deepEqual(w.evolved, ['sunfire_barrage']);
    for (let i = 0; i < 30; i++) assert.ok(!rollChoices(w).some(c => c.id === 'fire_bolt' || c.id === 'sunfire_barrage'));
});

test('without its passive, a top-level weapon does not evolve and the chest holds a pick', () => {
    const w = bareWorld();
    const slot = newWeaponSlot('fire_bolt');
    slot.level = WEAPON_MAX_LEVEL;
    w.hero.weapons.push(slot);
    refreshHero(w);
    dropGem(w, 0, 0, 0, 'chest');
    step(w, { x: 0, y: 0 });
    assert.equal(slot.id, 'fire_bolt');
    assert.ok(w.choices, 'a pick instead');
});

test('Second Wind brings the hero back once, clearing room around it', () => {
    const w = bareWorld({ meta: { revive: 1 } });
    const e = spawnEnemy(w, { ...kindOf(w), contact: 500, speed: 0, hp: 50 }, 0, 0);
    w.hero.hp = 1;
    step(w, { x: 0, y: 0 });
    assert.ok(!w.over, 'rose again');
    assert.ok(w.hero.hp >= w.hero.maxHp * 0.5 - 1);
    assert.ok(!e.alive, 'the blast cleared the crowd');
    w.hero.iframes = 0;
    spawnEnemy(w, { ...kindOf(w), contact: 500, speed: 0, hp: 5000 }, 0, 0);
    w.hero.hp = 1;
    step(w, { x: 0, y: 0 });
    assert.ok(w.over, 'only once a run');
});
