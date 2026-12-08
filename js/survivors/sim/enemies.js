// How the horde moves and fights: walking at the hero (or wandering off while confused),
// ranged creatures keeping their distance and shooting, crowd separation, and the boss's
// attack patterns and phases. Enemy shots and ground hazards hurt only the hero.
import { HERO_IFRAMES, BOSS_ENRAGE } from '../data/economy.js';
import { spawnEnemy, tickStatuses, emit, take, release } from './combat.js';

export const HERO_RADIUS = 7;

/** Hurts the hero (armor first), unless it was just hit. Returns whether it landed. */
export function hurtHero(world, dmg, from = null) {
    const h = world.hero;
    if (h.iframes > 0 || world.over) return false;
    const d = Math.max(1, Math.round(dmg - h.armor));
    h.hp -= d;
    h.iframes = HERO_IFRAMES;
    emit(world, { type: 'heroHit', dmg: d, x: h.x, y: h.y, from });
    return true;
}

// ---- Movement ------------------------------------------------------------------------------

/** Moves every enemy one step. `edgeSpot(world)` gives a spawn spot just out of sight. */
export function moveEnemies(world, dt, edgeSpot) {
    const h = world.hero;
    const far = Math.max(world.view.hw, world.view.hh) * 1.7 + 120;
    const kbDecay = Math.exp(-8 * dt);
    for (const e of world.pools.enemies.items) {
        if (!e.alive) continue;
        if (!tickStatuses(world, e, dt)) continue;
        e.px = e.x; e.py = e.y;
        let dx = h.x - e.x, dy = h.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        dx /= d; dy /= d;
        // Left behind: come back in ahead of the hero, at the edge of sight.
        if (d > far && e.rank === 'normal') {
            const at = edgeSpot(world);
            e.x = e.px = at.x; e.y = e.py = at.y;
            continue;
        }
        let sp = e.speed * (e.slowT > 0 ? 0.5 : 1);
        if (e.stunT > 0) sp = 0;
        let mx = dx * sp, my = dy * sp;
        if (e.confuseT > 0) { mx = -mx * 0.6; my = -my * 0.6; }
        else if (e.k.ranged && e.stunT <= 0) {
            // Archers and casters hold back at their range, edging sideways, and shoot.
            const keep = e.k.ranged.range * 0.75;
            if (d < keep) {
                const side = (e.seed & 1) ? 1 : -1;
                mx = (-dx * 0.6 + -dy * side * 0.5) * sp; my = (-dy * 0.6 + dx * side * 0.5) * sp;
            }
            e.shootT -= dt;
            // Only from on screen: nothing should hit the hero from out of sight.
            const seen = Math.abs(e.x - h.x) < world.view.hw && Math.abs(e.y - h.y) < world.view.hh;
            if (e.shootT <= 0 && seen && d <= e.k.ranged.range) {
                e.shootT = e.k.ranged.cd;
                fireShot(world, e.x, e.y - 6, dx, dy, e.k.ranged);
            }
        }
        if (e.rank === 'boss') {
            const r = bossAct(world, e, dx, dy, dt);
            if (r) { mx = r.x; my = r.y; }
            bossPhases(world, e);
        }
        e.x += (mx + e.kbx) * dt;
        e.y += (my + e.kby) * dt;
        e.kbx *= kbDecay; e.kby *= kbDecay;
        e.dist += Math.hypot(mx, my) * dt;
        if (Math.abs(mx) > 1) e.face = mx > 0 ? 1 : -1;
    }
    separate(world);
    rebuildHash(world);
}

const neigh = new Int32Array(16);

// Pushes overlapping enemies apart a little, so the crowd spreads instead of stacking.
function separate(world) {
    rebuildHash(world);
    const items = world.pools.enemies.items;
    for (const e of items) {
        if (!e.alive) continue;
        const n = world.hash.query(e.x, e.y, e.size * 1.6, neigh);
        for (let i = 0; i < n; i++) {
            const o = items[neigh[i]];
            if (o === e || !o.alive) continue;
            const dx = e.x - o.x, dy = e.y - o.y;
            const r = (e.size + o.size) * 0.8;
            const d2 = dx * dx + dy * dy;
            if (d2 >= r * r || d2 === 0) continue;
            const d = Math.sqrt(d2), push = (r - d) * 0.25;
            const we = e.rank === 'boss' ? 0.1 : 1;
            e.x += dx / d * push * we; e.y += dy / d * push * we;
        }
    }
}

export function rebuildHash(world) {
    const hash = world.hash;
    hash.clear();
    for (const e of world.pools.enemies.items) if (e.alive) hash.insert(e.i, e.x, e.y);
}

// ---- Enemy shots ---------------------------------------------------------------------------

/** Fires a shot from (x, y) along (dx, dy), with { dmg, speed, arrow } from a kind's `ranged`. */
export function fireShot(world, x, y, dx, dy, r) {
    const s = take(world.pools.shots);
    if (!s) return null;
    s.x = s.px = x; s.y = s.py = y;
    s.vx = dx * r.speed; s.vy = dy * r.speed;
    s.life = 4;
    s.dmg = r.dmg;
    s.size = r.size ?? 4;
    s.arrow = !!r.arrow;
    return s;
}

export function updateShots(world, dt) {
    const h = world.hero, pool = world.pools.shots;
    for (const s of pool.items) {
        if (!s.alive) continue;
        s.px = s.x; s.py = s.y;
        s.x += s.vx * dt; s.y += s.vy * dt;
        s.life -= dt;
        const r = HERO_RADIUS + s.size;
        if ((s.x - h.x) ** 2 + (s.y - 6 - h.y + 6) ** 2 <= r * r) {
            if (hurtHero(world, s.dmg)) { release(pool, s); continue; }
        }
        if (s.life <= 0) release(pool, s);
    }
}

// ---- Hazards: the boss's marked ground -----------------------------------------------------

const MAX_HAZARDS = 24;

/** Marks a circle that bursts after `fuse` seconds, hurting the hero if it stands inside. */
export function addHazard(world, x, y, r, fuse, dmg) {
    if (world.hazards.length >= MAX_HAZARDS) return;
    world.hazards.push({ x, y, r, fuse, total: fuse, dmg });
}

export function updateHazards(world, dt) {
    const h = world.hero;
    for (let i = world.hazards.length - 1; i >= 0; i--) {
        const z = world.hazards[i];
        z.fuse -= dt;
        if (z.fuse > 0) continue;
        if ((h.x - z.x) ** 2 + (h.y - z.y) ** 2 <= (z.r + HERO_RADIUS) ** 2) hurtHero(world, z.dmg);
        emit(world, { type: 'hazard', x: z.x, y: z.y, r: z.r });
        world.hazards.splice(i, 1);
    }
}

// ---- The boss ------------------------------------------------------------------------------

const WIND_UP = 0.65;

/**
 * The boss's turn: walk at the hero between attacks, and every few seconds wind up (stand
 * still, marked) and use the next attack in its pattern list:
 *   charge   rushes along a line at the hero
 *   burst    a ring of shots in every direction
 *   hazards  marks the ground around the hero, which bursts a moment later
 * Each phase it reaches attacks a little more often. Returns a move override, or null.
 */
function bossAct(world, e, dx, dy, dt) {
    if (e.dashT > 0) {
        e.dashT -= dt;
        return { x: e.dashX * e.speed * 3.4, y: e.dashY * e.speed * 3.4 };
    }
    if (e.windT > 0) {
        e.windT -= dt;
        if (e.windT <= 0) bossAttack(world, e, e.windKind, dx, dy);
        return { x: 0, y: 0 };
    }
    if (e.stunT > 0) return null;
    e.attackCd -= dt;
    if (e.attackCd <= 0) {
        const patterns = e.k.patterns ?? ['charge'];
        e.windKind = patterns[e.attackN++ % patterns.length];
        e.windT = WIND_UP;
        e.attackCd = 5 * Math.pow(BOSS_ENRAGE, e.phase);
        emit(world, { type: 'bossWind', e, kind: e.windKind });
        return { x: 0, y: 0 };
    }
    return null;
}

function bossAttack(world, e, kind, dx, dy) {
    const h = world.hero;
    const dmg = e.contact * 0.8;
    if (kind === 'charge') {
        e.dashT = 0.75; e.dashX = dx; e.dashY = dy;
    } else if (kind === 'burst') {
        const n = 12 + 4 * e.phase;
        const a0 = world.rng.next() * Math.PI * 2;
        for (let i = 0; i < n; i++) {
            const a = a0 + i / n * Math.PI * 2;
            fireShot(world, e.x, e.y - 10, Math.cos(a), Math.sin(a), { dmg, speed: 70, size: 5 });
        }
    } else if (kind === 'hazards') {
        const n = 3 + e.phase;
        addHazard(world, h.x, h.y, 26, 1.1, dmg * 1.5);
        for (let i = 1; i < n; i++) {
            const a = world.rng.next() * Math.PI * 2, r = 40 + world.rng.next() * 50;
            addHazard(world, h.x + Math.cos(a) * r, h.y + Math.sin(a) * r, 26, 1.1 + i * 0.15, dmg * 1.5);
        }
    }
    emit(world, { type: 'bossAttack', e, kind });
}

// At each phase threshold: call the reserves, change look (phase art), attack more often.
function bossPhases(world, e) {
    const phases = world.boss?.phases ?? [];
    while (e.phase < phases.length && e.hp / e.maxHp <= phases[e.phase].at) {
        const p = phases[e.phase++];
        for (const kind of p.summon) {
            for (let i = 0; i < 6; i++) {
                const a = i / 6 * Math.PI * 2;
                spawnEnemy(world, kind, e.x + Math.cos(a) * 40, e.y + Math.sin(a) * 40);
            }
        }
        e.attackCd = Math.min(e.attackCd, 1.2);
        emit(world, { type: 'bossPhase', name: p.name, say: p.say, e, phase: e.phase });
    }
}
