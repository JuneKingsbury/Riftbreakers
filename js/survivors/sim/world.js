// A Rift Horde stage, as pure data stepped at a fixed rate. No DOM, no clock, no Math.random:
// the same seed, hero, realm and input give the same run, so it runs headless in tests and in
// the balance tool, and the scene only draws it.
//
//   const world = createWorld({ seed, classKey, realmId, meta, view });
//   step(world, { x, y });        // input: a move vector, length 0..1
//   world.choices                 // a level-up pick waiting (the world doesn't step until it's taken)
//   world.over / world.result     // the stage has ended: { cleared, time, kills, level, gold, ... }
import { Rng } from '../../run/rng.js';
import { STEP, MAX_ALIVE, GEM_PULL_SPEED, POTION_HEAL, CHEST_GOLD, CHEST_HEAL, REVIVE_HEAL, REVIVE_IFRAMES, REVIVE_RADIUS, xpToNext, runGold } from '../data/economy.js';
import { buildRealmWaves, targetAlive, spawnRate, ELITE_TIMES, SWARM_EVERY } from '../data/waves.js';
import { realmIndex } from '../data/realms.js';
import { HEROES } from '../data/heroes.js';
import { SpatialHash } from './spatial-hash.js';
import { makePools, spawnEnemy, emit, release, gemTier, dropGem } from './combat.js';
import { moveEnemies, rebuildHash, updateShots, updateHazards, hurtHero, HERO_RADIUS } from './enemies.js';
import { tickWeapons, newWeaponSlot } from './weapons.js';
import { refreshHero } from './hero.js';
import { evolveWeapon } from './progression.js';
import { hitEnemy } from './combat.js';
import { addXp, openPick } from './progression.js';
import { CAPS } from '../data/economy.js';

/**
 * @param {object} o
 *   seed     run seed                     classKey  a HEROES key       realmId  a SURVIVOR_REALMS id
 *   meta     shop ranks { id: rank }      view      { hw, hh } half the visible world, px
 *   events   false: keep no view events (headless runs)
 */
export function createWorld({ seed = 1, classKey = 'warden', realmId = 'wild_frontiers', meta = {}, view = { hw: 200, hh: 150 }, events = true } = {}) {
    if (!HEROES[classKey]) throw new Error(`Rift Horde: unknown hero ${classKey}`);
    const rng = new Rng(seed);
    const waves = buildRealmWaves(realmId);
    const world = {
        seed, classKey, realmId, meta, rng, waves,
        realmIndex: Math.max(0, realmIndex(realmId)),
        boss: waves.bosses[rng.int(waves.bosses.length)] ?? null,
        view: { ...view },
        t: 0, tick: 0, uid: 0,
        pools: makePools(),
        hash: new SpatialHash(CAPS.enemies, 32),
        events: events ? [] : null,
        hero: {
            x: 0, y: 0, px: 0, py: 0, faceX: 1, faceY: 0, moving: false, dist: 0,
            hp: null, maxHp: null, speed: 0, armor: 0, magnet: 0, mods: null,
            iframes: 0, level: 1, xp: 0, xpNext: xpToNext(1), pendingChests: 0,
            weapons: [newWeaponSlot(HEROES[classKey].signature)], passives: [],
        },
        kills: 0, elitesKilled: 0, bossKilled: false, bossSpawned: false, bossEnemy: null,
        pendingChoices: 0, choices: null, choicesFrom: null, chestQueue: 0, picks: [],
        rerolls: meta.reroll ?? 0, banishes: meta.banish ?? 0, banished: new Set(),
        revives: meta.revive ?? 0, evolved: [],
        bonusGold: 0, damage: {}, hazards: [],
        director: { acc: 0, nextElite: 0, nextSwarm: SWARM_EVERY },
        over: false, result: null,
    };
    refreshHero(world);
    return world;
}

/** Tells the sim how much of the world the screen shows (spawns stay just out of sight). */
export function setView(world, hw, hh) {
    world.view.hw = hw;
    world.view.hh = hh;
}

/** Advances the stage by one fixed step. Does nothing while a pick is open or after the end. */
export function step(world, input = { x: 0, y: 0 }) {
    if (world.over || world.choices) return;
    const dt = STEP;
    world.t += dt;
    world.tick++;
    moveHero(world, input, dt);
    direct(world, dt);
    moveEnemies(world, dt, edgeSpot);
    tickWeapons(world, dt);
    updateShots(world, dt);
    updateHazards(world, dt);
    touchHero(world, dt);
    collectGems(world, dt);
    if (world.hero.hp <= 0 && !secondWind(world)) endStage(world, false);
    else if (world.bossKilled) endStage(world, true);
}

// ---- Hero ----------------------------------------------------------------------------------

function moveHero(world, input, dt) {
    const h = world.hero;
    h.px = h.x; h.py = h.y;
    let ix = input.x || 0, iy = input.y || 0;
    const len = Math.hypot(ix, iy);
    if (len > 1) { ix /= len; iy /= len; }
    h.moving = len > 0.05;
    if (h.moving) {
        const l = Math.hypot(ix, iy);
        h.faceX = ix / l; h.faceY = iy / l;
        h.x += ix * h.speed * dt;
        h.y += iy * h.speed * dt;
        h.dist += Math.hypot(ix, iy) * h.speed * dt;
    }
    if (h.iframes > 0) h.iframes -= dt;
    if (h.mods.regen > 0) h.hp = Math.min(h.maxHp, h.hp + h.mods.regen * dt);
}

const touching = new Int32Array(256);

function touchHero(world, dt) {
    const h = world.hero;
    if (h.iframes > 0) return;
    const n = world.hash.query(h.x, h.y, HERO_RADIUS + 16, touching);
    const items = world.pools.enemies.items;
    let worst = 0, from = null;
    for (let i = 0; i < n; i++) {
        const e = items[touching[i]];
        if (!e.alive) continue;
        const r = HERO_RADIUS + e.size;
        if ((e.x - h.x) ** 2 + (e.y - h.y) ** 2 <= r * r && e.contact > worst) { worst = e.contact; from = e; }
    }
    if (from) hurtHero(world, worst, from);
}

// ---- Gems ----------------------------------------------------------------------------------

// Every few seconds, gems left far behind (or a crowded floor) are gathered into one big gem
// near the edge of sight, so XP isn't lost to running away or to the gem cap.
const SWEEP_EVERY = 3;

function sweepGems(world) {
    const h = world.hero, pool = world.pools.gems;
    const far = Math.max(world.view.hw, world.view.hh) * 1.6 + 60;
    const crowded = pool.alive > pool.items.length * 0.85;
    let value = 0;
    for (const g of pool.items) {
        if (!g.alive || g.type !== 'xp' || g.pulled) continue;
        const d = Math.hypot(g.x - h.x, g.y - h.y);
        if (d > far || (crowded && d > far * 0.5)) { value += g.value; release(pool, g); }
    }
    if (value <= 0) return;
    const a = world.rng.next() * Math.PI * 2, r = Math.min(world.view.hw, world.view.hh) * 0.7;
    dropGem(world, h.x + Math.cos(a) * r, h.y + Math.sin(a) * r, value, 'xp');
}

function collectGems(world, dt) {
    const h = world.hero;
    const pool = world.pools.gems;
    if (world.tick % Math.round(SWEEP_EVERY / dt) === 0) sweepGems(world);
    const m2 = h.magnet * h.magnet;
    for (const g of pool.items) {
        if (!g.alive) continue;
        const dx = h.x - g.x, dy = h.y - g.y;
        const d2 = dx * dx + dy * dy;
        // Potions wait for the hero to walk over them, so one isn't wasted at full health.
        if (!g.pulled && d2 <= (g.type === 'potion' ? 14 * 14 : m2)) g.pulled = true;
        if (!g.pulled) continue;
        const d = Math.sqrt(d2);
        if (d < HERO_RADIUS + 3) {
            pickUp(world, g);
            release(pool, g);
            continue;
        }
        const sp = Math.min(d, (GEM_PULL_SPEED + h.speed) * dt);
        g.x += dx / d * sp; g.y += dy / d * sp;
    }
    if (h.pendingChests > 0) {
        h.pendingChests--;
        if (!evolveWeapon(world)) { world.pendingChoices++; world.chestQueue++; openPick(world); }
    }
}

function pickUp(world, g) {
    const h = world.hero;
    switch (g.type) {
        case 'chest':
            world.bonusGold += CHEST_GOLD;
            h.hp = Math.min(h.maxHp, h.hp + h.maxHp * CHEST_HEAL);
            emit(world, { type: 'chest', x: g.x, y: g.y });
            // A weapon ready to evolve takes the chest; otherwise it holds a pick.
            if (!evolveWeapon(world)) {
                world.pendingChoices++;
                world.chestQueue++;
                openPick(world);
            }
            break;
        case 'coin':
            world.bonusGold += g.value;
            emit(world, { type: 'coin', x: g.x, y: g.y, value: g.value });
            break;
        case 'potion':
            h.hp = Math.min(h.maxHp, h.hp + h.maxHp * POTION_HEAL);
            emit(world, { type: 'potion', x: g.x, y: g.y });
            break;
        default:
            emit(world, { type: 'gem', x: g.x, y: g.y, value: g.value, tier: gemTier(g.value) });
            addXp(world, g.value * (h.mods.growth ?? 1));
    }
}

// ---- Director: who arrives, and when -------------------------------------------------------

/** A spot just outside the visible area around the hero (rect edge + margin). */
function edgeSpot(world, margin = 28) {
    const h = world.hero, v = world.view, rng = world.rng;
    const hw = v.hw + margin, hh = v.hh + margin;
    const perim = 4 * (hw + hh);
    let p = rng.next() * perim;
    // Walk the rectangle's perimeter: top, right, bottom, left.
    if (p < 2 * hw) return { x: h.x - hw + p, y: h.y - hh };
    p -= 2 * hw;
    if (p < 2 * hh) return { x: h.x + hw, y: h.y - hh + p };
    p -= 2 * hh;
    if (p < 2 * hw) return { x: h.x + hw - p, y: h.y + hh };
    p -= 2 * hw;
    return { x: h.x - hw, y: h.y + hh - p };
}

function pickNormal(world) {
    const t = world.t;
    const weights = {};
    world.waves.pool.forEach((p, i) => {
        if (p.at > t) return;
        // Newer arrivals come thick; the first creatures thin out but never vanish.
        weights[i] = p.weight * (0.3 + 0.7 * Math.exp(-(t - p.at) / 300));
    });
    const i = world.rng.weighted(weights);
    return world.waves.pool[Number(i ?? 0)].kind;
}

function direct(world, dt) {
    const d = world.director, t = world.t, pools = world.pools;
    let target = Math.min(MAX_ALIVE, targetAlive(t));
    if (world.bossSpawned) target = Math.round(target * 0.5);
    d.acc = Math.min(d.acc + spawnRate(t) * dt, 30);
    while (d.acc >= 1 && pools.enemies.alive < target) {
        d.acc -= 1;
        const at = edgeSpot(world);
        spawnEnemy(world, pickNormal(world), at.x, at.y);
    }

    if (t >= SWARM_EVERY && t >= d.nextSwarm && !world.bossSpawned) {
        d.nextSwarm += SWARM_EVERY;
        const kind = pickNormal(world);
        const n = 18 + Math.round(2 * t / 60);
        const r = Math.hypot(world.view.hw, world.view.hh) + 20;
        const a0 = world.rng.next() * Math.PI * 2;
        for (let i = 0; i < n; i++) {
            const a = a0 + i / n * Math.PI * 2;
            spawnEnemy(world, kind, world.hero.x + Math.cos(a) * r, world.hero.y + Math.sin(a) * r);
        }
        emit(world, { type: 'swarm', name: kind.name });
    }

    if (d.nextElite < ELITE_TIMES.length && t >= ELITE_TIMES[d.nextElite] && world.waves.elites.length) {
        d.nextElite++;
        const kind = world.rng.pick(world.waves.elites);
        const at = edgeSpot(world, 20);
        spawnEnemy(world, kind, at.x, at.y);
    }

    if (!world.bossSpawned && world.boss && t >= world.waves.bossAt) {
        world.bossSpawned = true;
        const at = edgeSpot(world, 10);
        world.bossEnemy = spawnEnemy(world, world.boss.kind, at.x, at.y);
        for (const g of world.boss.guard) {
            spawnEnemy(world, g, at.x + (world.rng.next() - 0.5) * 60, at.y + (world.rng.next() - 0.5) * 60);
        }
        emit(world, { type: 'boss', name: world.boss.name, e: world.bossEnemy });
    }
}

// ---- Second Wind --------------------------------------------------------------------------

/** Rises again (a shop upgrade): half health, a moment untouchable, and a blast clearing room. */
function secondWind(world) {
    if (world.revives <= 0) return false;
    world.revives--;
    const h = world.hero;
    h.hp = Math.round(h.maxHp * REVIVE_HEAL);
    h.iframes = REVIVE_IFRAMES;
    for (const e of world.pools.enemies.items) {
        if (!e.alive) continue;
        const dx = e.x - h.x, dy = e.y - h.y, d = Math.hypot(dx, dy) || 1;
        if (d > REVIVE_RADIUS) continue;
        hitEnemy(world, e, e.rank === 'normal' ? e.maxHp : e.maxHp * 0.05, -1, null, dx / d, dy / d, 400);
    }
    emit(world, { type: 'revive', x: h.x, y: h.y, r: REVIVE_RADIUS });
    return true;
}

// ---- End -----------------------------------------------------------------------------------

/** Ends the stage now (a clear, a fall, or giving up) and works out its result. */
export function endStage(world, cleared) {
    if (world.over) return;
    world.over = true;
    world.choices = null;
    const base = runGold({ time: world.t, kills: world.kills, elites: world.elitesKilled, cleared, realmIndex: world.realmIndex });
    const gold = Math.round((base + world.bonusGold) * world.hero.mods.greed);
    world.result = {
        cleared, time: world.t, kills: world.kills, level: world.hero.level, elites: world.elitesKilled,
        gold, classKey: world.classKey, realmId: world.realmId,
        weapons: world.hero.weapons.map(w => ({ id: w.id, level: w.level, damage: Math.round(world.damage[world.hero.weapons.indexOf(w)] ?? 0) })),
        evolved: [...world.evolved],
    };
    emit(world, { type: 'over', result: world.result });
}

/** A short hash of the world's state, for determinism tests. */
export function snapshotHash(world) {
    let h = 2166136261 >>> 0;
    const mix = (v) => { h = Math.imul(h ^ (Math.round(v * 100) | 0), 16777619) >>> 0; };
    mix(world.t); mix(world.hero.x); mix(world.hero.y); mix(world.hero.hp); mix(world.hero.level); mix(world.kills);
    for (const e of world.pools.enemies.items) if (e.alive) { mix(e.x); mix(e.y); mix(e.hp); }
    return h.toString(16);
}
