// Enemies, hits, deaths, statuses and pickups: the parts of the sim every weapon shares.
// Enemies, projectiles, enemy shots and pickups live in fixed pools of reused objects (no
// allocation per spawn).
import { CAPS, BASE_CRIT, MAX_WEAPONS, GEM_TIERS, DROP_CHANCE } from '../data/economy.js';
import { hpScale, damageScale } from '../data/waves.js';

// ---- Pools ---------------------------------------------------------------------------------

function newEnemy(i) {
    return {
        i, alive: false, uid: 0, k: null, rank: 'normal',
        x: 0, y: 0, px: 0, py: 0, hp: 0, maxHp: 0, speed: 0, contact: 0, armor: 0, size: 6,
        kbx: 0, kby: 0,
        // Damage over time, by channel: burning and poison stack with each other, not themselves.
        burnT: 0, burnDps: 0, burnAcc: 0, burnSlot: 0,
        poisonT: 0, poisonDps: 0, poisonAcc: 0, poisonSlot: 0,
        slowT: 0, stunT: 0, weakT: 0, confuseT: 0, frozen: false,
        hitAt: -1e9, dist: 0, face: 1, seed: 0,
        lastHit: new Float32Array(MAX_WEAPONS).fill(-1e9),
        shootT: 0,
        // bosses
        phase: 0, attackCd: 0, attackN: 0, dashT: 0, windT: 0, windKind: null, dashX: 0, dashY: 0,
    };
}

function newProjectile(i) {
    return { i, alive: false, slot: 0, x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0, life: 0, pierce: 0,
        stats: null, homing: 0, hits: new Int32Array(32), hitN: 0, angle: 0, boomerang: false, back: false, out: 0, spin: 0 };
}

function newShot(i) {
    return { i, alive: false, x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0, life: 0, dmg: 0, size: 4, arrow: false };
}

function newGem(i) {
    return { i, alive: false, x: 0, y: 0, value: 0, type: 'xp', pulled: false };
}

function newZone(i) {
    return { i, alive: false, slot: 0, x: 0, y: 0, r: 0, delay: 0, life: 0, tick: 0, stats: null, hits: 0, born: 0, fromX: 0, fromY: 0 };
}

export function makePools() {
    const pool = (n, make) => ({ items: Array.from({ length: n }, (_, i) => make(i)), free: Array.from({ length: n }, (_, i) => n - 1 - i), alive: 0 });
    return {
        enemies: pool(CAPS.enemies, newEnemy), projectiles: pool(CAPS.projectiles, newProjectile),
        shots: pool(CAPS.shots, newShot), gems: pool(CAPS.gems, newGem), zones: pool(CAPS.zones, newZone),
    };
}

export function take(p) {
    const i = p.free.pop();
    if (i === undefined) return null;
    p.alive++;
    const o = p.items[i];
    o.alive = true;
    return o;
}

export function release(p, o) {
    if (!o.alive) return;
    o.alive = false;
    p.alive--;
    p.free.push(o.i);
}

export const takeProjectile = (world) => take(world.pools.projectiles);

// ---- Events --------------------------------------------------------------------------------

/** Queues an event for the view (hits, kills, level-ups ...). Headless runs keep none. */
export function emit(world, ev) {
    if (!world.events || world.events.length > 3000) return;
    world.events.push(ev);
}

// ---- Enemies -------------------------------------------------------------------------------

/** Spawns an enemy of `kind` at (x, y), scaled for the stage's time. Returns it, or null when full. */
export function spawnEnemy(world, kind, x, y) {
    const e = take(world.pools.enemies);
    if (!e) return null;
    const hpMul = kind.rank === 'boss' ? 1 : hpScale(world.t);
    e.k = kind;
    e.rank = kind.rank;
    e.uid = ++world.uid;
    e.x = e.px = x; e.y = e.py = y;
    e.maxHp = e.hp = Math.max(1, Math.round(kind.hp * hpMul));
    e.speed = kind.speed;
    e.contact = kind.contact * damageScale(world.t);
    e.armor = kind.armor;
    e.size = kind.size;
    e.kbx = e.kby = 0;
    e.burnT = e.burnDps = e.burnAcc = 0;
    e.poisonT = e.poisonDps = e.poisonAcc = 0;
    e.slowT = e.stunT = e.weakT = e.confuseT = 0;
    e.frozen = false;
    e.hitAt = -1e9;
    e.dist = 0;
    e.face = x < world.hero.x ? 1 : -1;
    e.seed = world.rng.int(1 << 30);
    e.lastHit.fill(-1e9);
    e.shootT = kind.ranged ? kind.ranged.cd * (0.5 + world.rng.next()) : 0;
    e.phase = 0; e.attackCd = 3.5; e.attackN = 0; e.dashT = 0; e.windT = 0; e.windKind = null;
    if (kind.rank !== 'normal') emit(world, { type: 'spawn', rank: kind.rank, e, name: kind.name });
    return e;
}

const KNOCK_RESIST = { normal: 1, elite: 0.35, boss: 0.08 };
/** Weakened enemies take this much more damage. */
export const WEAKEN_MULT = 1.25;

/**
 * Deals `dmg` to `e` from weapon slot `slot` (stats: the weapon's stats, for statuses).
 * (kx, ky): knockback direction (unit), `knock`: px/s. Returns the damage dealt.
 */
export function hitEnemy(world, e, dmg, slot, stats = null, kx = 0, ky = 0, knock = 0) {
    if (!e.alive || e.hp <= 0) return 0;
    const crit = world.rng.chance(BASE_CRIT + (world.hero.mods?.crit ?? 0));
    let d = dmg * (crit ? 2 : 1) * (e.weakT > 0 ? WEAKEN_MULT : 1) - e.armor;
    d = Math.max(1, Math.round(d));
    e.hp -= d;
    e.hitAt = world.t;
    if (slot >= 0) e.lastHit[slot] = world.t;
    if (knock > 0) {
        const k = knock * KNOCK_RESIST[e.rank];
        e.kbx += kx * k; e.kby += ky * k;
    }
    if (stats?.status && world.rng.chance(stats.statusChance ?? 1)) applyStatus(world, e, stats, slot);
    world.damage[slot] = (world.damage[slot] ?? 0) + d;
    emit(world, { type: 'hit', x: e.x, y: e.y, dmg: d, crit, slot, e });
    if (e.hp <= 0) killEnemy(world, e);
    return d;
}

/**
 * Puts a weapon's status on an enemy:
 *   burn, poison  damage each second (statusPow) for statusTime
 *   slow          half speed            stun    stands still (elites half as long; bosses shrug it off)
 *   freeze        frozen solid: stands still (bosses are only slowed)
 *   weaken        takes WEAKEN_MULT damage      confuse  wanders away from the hero (not bosses)
 */
export function applyStatus(world, e, s, slot) {
    const time = s.statusTime ?? 1;
    const tough = e.rank === 'elite' ? 0.5 : 1;
    switch (s.status) {
        case 'burn': e.burnT = Math.max(e.burnT, time); e.burnDps = Math.max(e.burnDps, s.statusPow ?? 2); e.burnSlot = slot; break;
        case 'poison': e.poisonT = Math.max(e.poisonT, time); e.poisonDps = Math.max(e.poisonDps, s.statusPow ?? 2); e.poisonSlot = slot; break;
        case 'slow': e.slowT = Math.max(e.slowT, time); break;
        case 'stun': if (e.rank !== 'boss') e.stunT = Math.max(e.stunT, time * tough); break;
        case 'freeze':
            if (e.rank === 'boss') e.slowT = Math.max(e.slowT, time);
            else { e.stunT = Math.max(e.stunT, time * tough); e.frozen = true; }
            break;
        case 'weaken': e.weakT = Math.max(e.weakT, time); break;
        case 'confuse': if (e.rank !== 'boss') e.confuseT = Math.max(e.confuseT, time * tough); break;
    }
}

export function killEnemy(world, e) {
    world.kills++;
    emit(world, { type: 'kill', x: e.x, y: e.y, rank: e.rank, kind: e.k, e });
    if (e.rank === 'elite') {
        world.elitesKilled++;
        dropGem(world, e.x, e.y, 0, 'chest');
    } else if (e.rank === 'boss') {
        world.bossKilled = true;
    } else {
        // Now and then a coin, rarely a potion.
        const r = world.rng.next();
        if (r < DROP_CHANCE.potion) dropGem(world, e.x + 4, e.y, 0, 'potion');
        else if (r < DROP_CHANCE.potion + DROP_CHANCE.coin) dropGem(world, e.x + 4, e.y, 1, 'coin');
    }
    if (e.k.xp > 0) dropGem(world, e.x, e.y, e.k.xp, 'xp');
    release(world.pools.enemies, e);
}

function tickDot(world, e, dt, ch) {
    const T = ch + 'T', Dps = ch + 'Dps', Acc = ch + 'Acc', Slot = ch + 'Slot';
    e[T] -= dt;
    e[Acc] += e[Dps] * dt;
    if (e[Acc] >= 1 || (e[T] <= 0 && e[Acc] > 0)) {
        const d = Math.max(1, Math.round(e[Acc]));
        e[Acc] = 0;
        e.hp -= d;
        world.damage[e[Slot]] = (world.damage[e[Slot]] ?? 0) + d;
        emit(world, { type: ch, x: e.x, y: e.y, dmg: d, e });
        if (e.hp <= 0) { killEnemy(world, e); return false; }
    }
    if (e[T] <= 0) e[Dps] = 0;
    return true;
}

/** Ticks an enemy's statuses. Returns false if they killed it. */
export function tickStatuses(world, e, dt) {
    if (e.burnT > 0 && !tickDot(world, e, dt, 'burn')) return false;
    if (e.poisonT > 0 && !tickDot(world, e, dt, 'poison')) return false;
    if (e.slowT > 0) e.slowT -= dt;
    if (e.stunT > 0) { e.stunT -= dt; if (e.stunT <= 0) e.frozen = false; }
    if (e.weakT > 0) e.weakT -= dt;
    if (e.confuseT > 0) e.confuseT -= dt;
    return true;
}

// ---- Pickups -------------------------------------------------------------------------------

/**
 * Drops a pickup: 'xp' (a gem worth `value`), 'chest' (an elite's treasure: a pick and gold),
 * 'coin' (gold) or 'potion' (heals). With the pool full, XP joins a random gem and a chest
 * opens on the spot.
 */
export function dropGem(world, x, y, value, type = 'xp') {
    const g = take(world.pools.gems);
    if (!g) {
        if (type === 'chest') { world.hero.pendingChests++; return; }
        if (type !== 'xp') return;
        const items = world.pools.gems.items;
        items[world.rng.int(items.length)].value += value;
        return;
    }
    g.x = x + (world.rng.next() - 0.5) * 6;
    g.y = y + (world.rng.next() - 0.5) * 6;
    g.value = value;
    g.type = type;
    g.pulled = false;
    return g;
}

/** A gem's tier (0 small, 1 medium, 2 large) by its value. */
export function gemTier(value) {
    let t = 0;
    for (let i = 0; i < GEM_TIERS.length; i++) if (value >= GEM_TIERS[i].min) t = i;
    return t;
}
