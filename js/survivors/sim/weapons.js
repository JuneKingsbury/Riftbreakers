// Weapon behaviours: how each kind of weapon finds targets and hurts them. A weapon slot is
// { id, level, stats, timer, ... } (stats from data/weapons.js weaponStats); tickWeapons runs
// every slot each step. Each behaviour is fire/update over the shared pools in combat.js.
import { WEAPONS } from '../data/weapons.js';
import { hitEnemy, emit, takeProjectile, take, release } from './combat.js';

const near = new Int32Array(512);      // scratch for spatial queries

/** The living enemy nearest (x, y) within `r`, skipping uids in `skip` (a Set), or null. */
export function nearestEnemy(world, x, y, r, skip = null) {
    const n = world.hash.query(x, y, r, near);
    const items = world.pools.enemies.items;
    let best = null, bd = r * r;
    for (let i = 0; i < n; i++) {
        const e = items[near[i]];
        if (!e.alive || (skip && skip.has(e.uid))) continue;
        const dx = e.x - x, dy = e.y - y, d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = e; }
    }
    return best;
}

/** Calls fn(e, dx, dy, dist) for each living enemy whose body overlaps the circle (x, y, r). */
function forEachTouching(world, x, y, r, fn) {
    const n = world.hash.query(x, y, r + 14, near);
    const items = world.pools.enemies.items;
    for (let i = 0; i < n; i++) {
        const e = items[near[i]];
        if (!e.alive) continue;
        const dx = e.x - x, dy = e.y - y, rr = r + e.size;
        const d2 = dx * dx + dy * dy;
        if (d2 <= rr * rr) fn(e, dx, dy, Math.sqrt(d2));
    }
}

// ---- Projectile: bolts, arrows, wisps --------------------------------------------------------

const TARGET_RANGE = 300;

function fireProjectiles(world, w, slot) {
    const s = w.stats, h = world.hero;
    const count = Math.max(1, Math.round(s.count));
    const angles = [];
    if (s.aim === 'facing' || s.aim === 'fan') {
        // A fan of shots: the way the hero faces, or ('fan') at the nearest enemy in range.
        const e = s.aim === 'fan' ? nearestEnemy(world, h.x, h.y, TARGET_RANGE) : null;
        if (s.aim === 'fan' && !e) return false;
        const base = e ? Math.atan2(e.y - h.y, e.x - h.x) : Math.atan2(h.faceY, h.faceX);
        const spread = s.spread ?? 0.15;
        for (let i = 0; i < count; i++) angles.push(base + (i - (count - 1) / 2) * spread);
    } else {
        // At the nearest enemies, one each; spare shots fan out around the first.
        const skip = new Set();
        for (let i = 0; i < count; i++) {
            const e = nearestEnemy(world, h.x, h.y, TARGET_RANGE, skip);
            if (e) { skip.add(e.uid); angles.push(Math.atan2(e.y - h.y, e.x - h.x)); }
            else if (angles.length) angles.push(angles[0] + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.35);
        }
        if (!angles.length) return false;           // nothing in range: hold the shot
    }
    for (const a of angles) {
        const p = takeProjectile(world);
        if (!p) break;
        p.slot = slot;
        p.x = p.px = h.x; p.y = p.py = h.y - 6;
        p.vx = Math.cos(a) * s.speed; p.vy = Math.sin(a) * s.speed;
        p.angle = a;
        p.life = s.duration;
        p.pierce = s.pierce ?? 0;
        p.stats = s;
        p.homing = s.homing ?? 0;
        p.hitN = 0;
        p.boomerang = false;
    }
    emit(world, { type: 'fire', slot, id: w.id, count: angles.length });
    return true;
}

function updateProjectiles(world, dt) {
    const pool = world.pools.projectiles;
    for (const p of pool.items) {
        if (!p.alive) continue;
        p.px = p.x; p.py = p.y;
        p.life -= dt;
        if (p.life <= 0) { release(pool, p); continue; }
        const s = p.stats;
        if (p.homing) {
            const e = nearestEnemy(world, p.x, p.y, 160);
            if (e) {
                const want = Math.atan2(e.y - p.y, e.x - p.x);
                let diff = want - p.angle;
                while (diff > Math.PI) diff -= Math.PI * 2;
                while (diff < -Math.PI) diff += Math.PI * 2;
                p.angle += Math.max(-p.homing * dt, Math.min(p.homing * dt, diff));
                p.vx = Math.cos(p.angle) * s.speed; p.vy = Math.sin(p.angle) * s.speed;
            }
        }
        if (p.boomerang) {
            // Out to its reach, then back to the hero (wherever it has gone), cutting both ways.
            const h = world.hero;
            p.spin += dt * 18;
            if (!p.back) {
                p.out += s.speed * dt;
                if (p.out >= s.radius) { p.back = true; p.hitN = 0; }
            } else {
                const dx = h.x - p.x, dy = h.y - 6 - p.y, d = Math.hypot(dx, dy) || 1;
                if (d < 10) { release(pool, p); continue; }
                const sp = s.speed * 1.15;
                p.vx = dx / d * sp; p.vy = dy / d * sp;
            }
            p.life = 2;
        }
        p.x += p.vx * dt; p.y += p.vy * dt;
        let spent = false;
        forEachTouching(world, p.x, p.y, s.size, (e) => {
            if (spent) return;
            for (let i = 0; i < p.hitN; i++) if (p.hits[i] === e.uid) return;
            if (p.hitN < p.hits.length) p.hits[p.hitN++] = e.uid;
            const sp = Math.hypot(p.vx, p.vy) || 1;
            hitEnemy(world, e, s.dmg, p.slot, s, p.vx / sp, p.vy / sp, s.knock ?? 30);
            if (!p.boomerang && p.pierce-- <= 0) spent = true;
        });
        if (spent) { emit(world, { type: 'pop', x: p.x, y: p.y, slot: p.slot }); release(pool, p); }
    }
}

// ---- Orbit: shields circling the hero ---------------------------------------------------------

function updateOrbit(world, w, slot, dt) {
    const s = w.stats, h = world.hero;
    w.timer -= dt;
    if (w.on) {
        if (w.timer <= 0) { w.on = false; w.timer = s.cd; return; }
        w.angle = (w.angle + s.speed * dt) % (Math.PI * 2);
        const n = Math.max(1, Math.round(s.count));
        for (let i = 0; i < n; i++) {
            const a = w.angle + i * Math.PI * 2 / n;
            const ox = h.x + Math.cos(a) * s.radius, oy = h.y + Math.sin(a) * s.radius;
            forEachTouching(world, ox, oy, s.size, (e, dx, dy, d) => {
                if (world.t - e.lastHit[slot] < s.hitEvery) return;
                const rx = e.x - h.x, ry = e.y - h.y, rl = Math.hypot(rx, ry) || 1;
                hitEnemy(world, e, s.dmg, slot, s, rx / rl, ry / rl, s.knock ?? 0);
            });
        }
    } else if (w.timer <= 0) {
        w.on = true;
        w.timer = s.duration;
        emit(world, { type: 'fire', slot, id: w.id, count: s.count });
    }
}

// ---- Aura: a ring around the hero that hurts on a beat ----------------------------------------

function updateAura(world, w, slot, dt) {
    const s = w.stats, h = world.hero;
    w.timer -= dt;
    if (w.timer > 0) return;
    w.timer = s.cd;
    let hits = 0;
    forEachTouching(world, h.x, h.y, s.radius, (e) => {
        if (world.t - e.lastHit[slot] < (s.hitEvery ?? 0) - 1e-6) return;
        hitEnemy(world, e, s.dmg, slot, s, 0, 0, 0);
        hits++;
    });
    emit(world, { type: 'aura', slot, id: w.id, r: s.radius, hits });
}

// ---- Chain: lightning that leaps between enemies ----------------------------------------------

function fireChain(world, w, slot) {
    const s = w.stats, h = world.hero;
    const n = world.hash.query(h.x, h.y, s.radius, near);
    const items = world.pools.enemies.items;
    const pool = [];
    for (let i = 0; i < n; i++) {
        const e = items[near[i]];
        if (e.alive && Math.hypot(e.x - h.x, e.y - h.y) <= s.radius) pool.push(e);
    }
    if (!pool.length) return false;
    const count = Math.max(1, Math.round(s.count));
    for (let c = 0; c < count && pool.length; c++) {
        let e = pool.splice(world.rng.int(pool.length), 1)[0];
        const hit = new Set();
        const pts = [{ x: h.x, y: h.y - 10 }];
        for (let j = 0; j <= s.chains && e; j++) {
            hit.add(e.uid);
            pts.push({ x: e.x, y: e.y });
            const ex = e.x, ey = e.y;
            hitEnemy(world, e, s.dmg, slot, s, 0, 0, 0);
            e = nearestEnemy(world, ex, ey, s.chainRange, hit);
        }
        emit(world, { type: 'chain', slot, id: w.id, pts });
    }
    emit(world, { type: 'fire', slot, id: w.id, count });
    return true;
}

// ---- Boomerang: a blade that flies out and comes back ------------------------------------------

function fireBoomerang(world, w, slot) {
    const s = w.stats, h = world.hero;
    const e = nearestEnemy(world, h.x, h.y, TARGET_RANGE);
    if (!e) return false;
    const count = Math.max(1, Math.round(s.count));
    const base = Math.atan2(e.y - h.y, e.x - h.x);
    for (let i = 0; i < count; i++) {
        const p = takeProjectile(world);
        if (!p) break;
        const a = base + (i - (count - 1) / 2) * (Math.PI * 2 / Math.max(count, 3));
        p.slot = slot;
        p.x = p.px = h.x; p.y = p.py = h.y - 6;
        p.vx = Math.cos(a) * s.speed; p.vy = Math.sin(a) * s.speed;
        p.angle = a; p.life = 2; p.pierce = 0; p.stats = s; p.homing = 0; p.hitN = 0;
        p.boomerang = true; p.back = false; p.out = 0; p.spin = 0;
    }
    emit(world, { type: 'fire', slot, id: w.id, count });
    return true;
}

// ---- Zone: a patch of ground that hurts (acid, a rift, a rain of arrows, a smite) ------------

const zoneNear = new Int32Array(512);

function fireZone(world, w, slot) {
    const s = w.stats, h = world.hero;
    const n = world.hash.query(h.x, h.y, s.range, zoneNear);
    const items = world.pools.enemies.items;
    const targets = [];
    for (let i = 0; i < n; i++) {
        const e = items[zoneNear[i]];
        if (e.alive && (e.x - h.x) ** 2 + (e.y - h.y) ** 2 <= s.range * s.range) targets.push(e);
    }
    if (!targets.length) return false;
    const count = Math.max(1, Math.round(s.count));
    for (let c = 0; c < count; c++) {
        const z = take(world.pools.zones);
        if (!z) break;
        const e = targets[world.rng.int(targets.length)];
        z.slot = slot; z.stats = s;
        z.x = e.x + (world.rng.next() - 0.5) * 10; z.y = e.y + (world.rng.next() - 0.5) * 10;
        z.r = s.radius; z.delay = s.delay ?? 0; z.life = s.duration; z.tick = 0; z.hits = 0; z.born = world.t;
        z.fromX = h.x; z.fromY = h.y;
    }
    emit(world, { type: 'fire', slot, id: w.id, count });
    return true;
}

function updateZones(world, dt) {
    const pool = world.pools.zones;
    for (const z of pool.items) {
        if (!z.alive) continue;
        const s = z.stats;
        if (z.delay > 0) {
            z.delay -= dt;
            if (z.delay <= 0) emit(world, { type: 'zoneLand', x: z.x, y: z.y, r: z.r, slot: z.slot });
            continue;
        }
        z.life -= dt;
        if (s.pull) {
            forEachTouching(world, z.x, z.y, z.r * 1.6, (e, dx, dy, d) => {
                if (e.rank === 'boss' || d < 2) return;
                const k = s.pull * (e.rank === 'elite' ? 0.4 : 1) * dt;
                e.x -= dx / d * Math.min(k, d); e.y -= dy / d * Math.min(k, d);
            });
        }
        z.tick -= dt;
        if (z.tick <= 0) {
            z.tick = s.hitEvery ?? 0.5;
            forEachTouching(world, z.x, z.y, z.r, (e, dx, dy, d) => {
                hitEnemy(world, e, s.dmg, z.slot, s, dx / (d || 1), dy / (d || 1), s.knock ?? 0);
            });
            z.hits++;
            if (s.once) z.life = 0;
        }
        if (z.life <= 0) release(pool, z);
    }
}

// ---- Tether: a beam that drains the nearest enemies ------------------------------------------

function updateTether(world, w, slot, dt) {
    const s = w.stats, h = world.hero;
    w.timer -= dt;
    // Keep each beam on its target while it lives and stays in reach.
    const items = world.pools.enemies.items;
    w.beams = (w.beams ?? []).filter(b => {
        const e = items[b.i];
        return e.alive && e.uid === b.uid && Math.hypot(e.x - h.x, e.y - h.y) <= s.radius * 1.1;
    });
    const want = Math.max(1, Math.round(s.count));
    if (w.beams.length < want) {
        const skip = new Set(w.beams.map(b => b.uid));
        while (w.beams.length < want) {
            const e = nearestEnemy(world, h.x, h.y, s.radius, skip);
            if (!e) break;
            skip.add(e.uid);
            w.beams.push({ i: e.i, uid: e.uid });
        }
    }
    if (w.timer > 0 || !w.beams.length) return;
    w.timer = s.cd;
    let drained = 0;
    for (const b of w.beams) drained += hitEnemy(world, items[b.i], s.dmg, slot, s, 0, 0, 0);
    if (drained && s.lifesteal) {
        h.hp = Math.min(h.maxHp, h.hp + drained * s.lifesteal);
        world.healed = (world.healed ?? 0) + drained * s.lifesteal;
    }
}

// ---- Nova: a burst all around the hero ------------------------------------------------------

function fireNova(world, w, slot) {
    const s = w.stats, h = world.hero;
    let hits = 0;
    forEachTouching(world, h.x, h.y, s.radius, (e, dx, dy, d) => {
        hitEnemy(world, e, s.dmg, slot, s, dx / (d || 1), dy / (d || 1), s.knock ?? 0);
        hits++;
    });
    if (!hits) return false;
    emit(world, { type: 'nova', slot, id: w.id, r: s.radius, x: h.x, y: h.y });
    emit(world, { type: 'fire', slot, id: w.id, count: 1 });
    return true;
}

// ---- Arc: a sweep of the blade in front ------------------------------------------------------

function fireArc(world, w, slot) {
    const s = w.stats, h = world.hero;
    const e = nearestEnemy(world, h.x, h.y, s.radius + 30);
    if (!e) return false;
    const count = Math.max(1, Math.round(s.count));
    const base = Math.atan2(e.y - h.y, e.x - h.x);
    for (let c = 0; c < count; c++) {
        // Extra swings go behind, then to the sides.
        const dir = base + [0, Math.PI, Math.PI / 2, -Math.PI / 2][c % 4];
        forEachTouching(world, h.x, h.y, s.radius, (en, dx, dy, d) => {
            let diff = Math.atan2(dy, dx) - dir;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            if (Math.abs(diff) > s.angle / 2 && d > en.size + 4) return;
            hitEnemy(world, en, s.dmg, slot, s, dx / (d || 1), dy / (d || 1), s.knock ?? 0);
        });
        emit(world, { type: 'arc', slot, id: w.id, dir, r: s.radius, angle: s.angle, x: h.x, y: h.y });
    }
    emit(world, { type: 'fire', slot, id: w.id, count });
    return true;
}

// ---- Dispatch --------------------------------------------------------------------------------

/** Fire-on-cooldown behaviours: fire() returns false to hold the shot (no target yet). */
const FIRING = { projectile: fireProjectiles, chain: fireChain, zone: fireZone, nova: fireNova, arc: fireArc, boomerang: fireBoomerang };
/** Behaviours that run every step. */
const RUNNING = { orbit: updateOrbit, aura: updateAura, tether: updateTether };

export const BEHAVIOURS = new Set([...Object.keys(FIRING), ...Object.keys(RUNNING)]);

export function tickWeapons(world, dt) {
    const ws = world.hero.weapons;
    for (let slot = 0; slot < ws.length; slot++) {
        const w = ws[slot];
        const kind = WEAPONS[w.id].behaviour;
        if (RUNNING[kind]) { RUNNING[kind](world, w, slot, dt); continue; }
        w.timer -= dt;
        if (w.timer > 0) continue;
        w.timer = FIRING[kind](world, w, slot) ? w.stats.cd : 0.1;
    }
    updateProjectiles(world, dt);
    updateZones(world, dt);
}

/** A new weapon slot, ready to fire on the next step. */
export function newWeaponSlot(id) {
    return { id, level: 1, stats: null, timer: 0.2, on: false, angle: 0, beams: [] };
}
