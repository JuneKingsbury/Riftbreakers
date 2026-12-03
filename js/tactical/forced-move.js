// Forced movement: shoves and pulls (an ability's `shove`, or gear's attackShove). The
// target slides one tile at a time along the main axis away from (or toward) the origin:
//
//   open ground, level or lower   it moves. Dropping 2+ levels hurts (FALL_FRAC of max HP per
//                                 level past the first), unless it has noFallDamage.
//   wall, higher ground, a unit,  it stops and takes SLAM_FRAC of the hit's damage again
//   or the map edge               (shoves only: a pull just stops).
//   a pit or a fall hazard        it falls out of the battle (dead, can't be revived). A boss
//   (chasm, void water, lava)     or a shoveImmune unit isn't moved: it loses BOSS_FALL_FRAC of
//                                 its max HP to a pit instead and stays put.
//   water or a bog (splash)       it stays at the edge and loses SPLASH_CT of its gauge.
//
// shoveImmune units (Ironshod Boots, some affixes) are never moved.
import { columnCells, getMaterial, blockAt, standZ, HEADROOM } from './battle-map.js';
import { supportOf, ABILITIES } from './abilities.js';
import { isDead } from './units.js';
import { moveEntity } from '../systems/movement-lerp.js';

export const SLAM_FRAC = 0.25;
export const FALL_FRAC = 0.08;
export const BOSS_FALL_FRAC = 0.25;
export const SPLASH_CT = 20;
const SHOVE_MS = 140;

/** The unit step (dx, dy) from `from` toward `to` along the main axis, or null if they share a tile. */
export function axisStep(from, to) {
    const dx = to.x - from.x, dy = to.y - from.y;
    if (dx === 0 && dy === 0) return null;
    return Math.abs(dx) >= Math.abs(dy) ? { dx: Math.sign(dx), dy: 0 } : { dx: 0, dy: Math.sign(dy) };
}

/**
 * What one step from `pos` by (dx, dy) runs into on `map`, given the `units` standing about:
 *   { kind: 'move', cell, drop }  a cell to land on, `drop` levels lower
 *   { kind: 'slam' }               blocked
 *   { kind: 'fall' }               a pit or a fall hazard
 *   { kind: 'splash' }             water too deep to enter
 */
export function stepOutcome(map, units, pos, dx, dy) {
    const x = pos.x + dx, y = pos.y + dy;
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return { kind: 'slam' };
    // Something solid in the way at body height.
    for (let k = 1; k <= HEADROOM; k++) {
        const b = blockAt(map, x, y, pos.z + k);
        if (b && getMaterial(b).opaque) return { kind: 'slam' };
    }
    const cells = columnCells(map, x, y).filter(c => c.z <= pos.z);
    const land = [...cells].reverse().find(c => c.passable);
    const top = cells[cells.length - 1];
    // The highest surface at or below: if it's a hazard (or there's nothing), down it goes.
    if (!top) return { kind: 'fall' };
    const hazard = getMaterial(top.type).hazard;
    if (top !== land && hazard === 'fall') return { kind: 'fall' };
    if (top !== land && hazard === 'splash') return { kind: 'splash' };
    if (!land) return { kind: 'slam' };
    const taken = units.some(u => !isDead(u) && u.x === x && u.y === y && u.z === land.z);
    if (taken) return { kind: 'slam' };
    return { kind: 'move', cell: land, drop: pos.z - land.z };
}

/** True when standing at `cell` puts a unit one shove from a pit or a long drop. */
export function nearEdge(map, units, cell) {
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const o = stepOutcome(map, units, cell, dx, dy);
        if (o.kind === 'fall' || (o.kind === 'move' && o.drop >= 2)) return true;
    }
    return false;
}

function hurt(battle, target, source, amount, key, label, color = '#f88') {
    const amt = Math.min(target.hp, Math.max(1, Math.round(amount)));
    if (amt <= 0) return 0;
    target.hp -= amt;
    battle.stats?.damage(source, target, amt, key);
    battle._spawnFloat?.(target, `${label} -${amt}`, color);
    if (target.hp <= 0) {
        target.hp = 0;
        battle._knockOut?.(target, source, key);
    }
    return amt;
}

/**
 * Moves `target` up to |dist| tiles: away from `origin` for a positive dist (a shove), toward
 * it for a negative one (a pull). `hitDamage` is the blow that caused it (for a slam).
 * Returns { moved, fell, slammed }.
 */
export function shove(battle, source, target, dist, origin = source, hitDamage = 0, key = null) {
    const out = { moved: 0, fell: false, slammed: false };
    if (!dist || !target || target.hp <= 0 || isDead(target)) return out;
    const tSup = supportOf(target);
    if (tSup?.shoveImmune) return out;
    const pull = dist < 0;
    const step = pull ? axisStep(target, origin) : axisStep(origin, target) ?? axisStep(source, target);
    if (!step) return out;
    const startZ = target.z;
    for (let i = 0; i < Math.abs(dist); i++) {
        // A pull stops beside whoever pulls.
        if (pull && Math.abs(target.x - origin.x) + Math.abs(target.y - origin.y) <= 1) break;
        const o = stepOutcome(battle.map, battle.livingUnits ?? battle.units, target, step.dx, step.dy);
        if (o.kind === 'move') {
            moveEntity(target, o.cell.x, o.cell.y, SHOVE_MS, o.cell.z);
            out.moved += 1;
            continue;
        }
        if (o.kind === 'fall') {
            if (target.isBoss) {
                hurt(battle, target, source, target.maxHp * BOSS_FALL_FRAC, key, 'Teeters!');
                battle.logMsg?.(`${target.name} teeters on the edge and is hurt!`);
                break;
            }
            moveEntity(target, target.x + step.dx, target.y + step.dy, SHOVE_MS, target.z);
            const by = source;
            battle.stats?.damage(by, target, target.hp, key);
            battle.stats?.knockout(by, target, key);
            battle.stats?.fell(target, by);
            target.hp = 0;
            target.status = target.status.filter(s => s !== 'unconscious');
            if (!target.status.includes('dead')) target.status.push('dead');
            battle._spawnFloat?.(target, 'Falls!', '#c8f');
            battle.logMsg?.(`${target.name} falls into the depths!`);
            battle._afterFall?.(target, by);
            out.fell = true;
            break;
        }
        if (o.kind === 'splash') {
            target.ct = Math.max(0, (target.ct ?? 0) - SPLASH_CT);
            battle._spawnFloat?.(target, 'Splash!', '#8cf');
            break;
        }
        // Blocked: a shove slams it into whatever is there.
        if (!pull && hitDamage > 0) {
            hurt(battle, target, source, hitDamage * SLAM_FRAC, key, 'Slam!');
            out.slammed = true;
        }
        break;
    }
    if (out.moved && !out.fell) {
        const drop = startZ - target.z;
        if (drop >= 2 && !tSup?.noFallDamage) {
            hurt(battle, target, source, target.maxHp * FALL_FRAC * (drop - 1), key, 'Fall!');
        }
        battle.logMsg?.(`${target.name} is ${pull ? 'pulled' : 'shoved'} ${out.moved} tile${out.moved > 1 ? 's' : ''}.`);
        battle.onForcedMove?.(target, out.moved * SHOVE_MS);
    }
    return out;
}

/**
 * The shove or pull a hit with ability `ab` by `unit` carries: { dist, chance }, or null.
 * The ability's own `shove` always goes off. Otherwise gear's attackShove may, with
 * attackShoveChance, on a single-target physical hit: melee only, unless attackShoveRanged.
 */
export function hitShove(unit, ab) {
    if (!ab) return null;
    if (ab.shove) return { dist: ab.shove, chance: 1 };
    const sup = supportOf(unit);
    if (!sup?.attackShove || ab.type !== 'physical' || ab.aoe > 0 || ab.aoePattern) return null;
    if ((ab.range ?? 1) > 1 && !sup.attackShoveRanged) return null;
    return { dist: sup.attackShove, chance: sup.attackShoveChance ?? 1 };
}

/**
 * Puts `unit` back on solid footing after the ground under it changed (terrain sinking or
 * crumbling): it drops to the nearest surface below and takes the usual fall damage for a
 * long drop. Does nothing if it's still standing on something.
 */
export function settleUnit(battle, source, unit, key = null) {
    if (isDead(unit)) return;
    const cells = columnCells(battle.map, unit.x, unit.y);
    if (cells.some(c => c.z === unit.z && c.passable)) return;
    const below = cells.filter(c => c.passable && c.z <= unit.z);
    const z = below.length ? below[below.length - 1].z : standZ(battle.map, unit.x, unit.y, unit.z);
    const drop = unit.z - z;
    moveEntity(unit, unit.x, unit.y, SHOVE_MS, z);
    if (drop >= 2 && !supportOf(unit)?.noFallDamage) {
        hurt(battle, unit, source, unit.maxHp * FALL_FRAC * (drop - 1), key, 'Fall!');
    }
}

// ---- For the AI ----

/** Can `unit` shove or pull at all (a skill with `shove`, or attackShove from a support)? */
export function canShove(unit) {
    return (unit.abilities ?? []).some(k => ABILITIES[k]?.shove) || !!supportOf(unit)?.attackShove;
}

/**
 * What shoving `target` `dist` tiles from `origin` would do, without moving anyone:
 * { fell, drop, slam }. A boss or shoveImmune target never falls.
 */
export function predictShove(map, units, target, dist, origin) {
    const out = { fell: false, drop: 0, slam: false };
    if (!dist || supportOf(target)?.shoveImmune) return out;
    const pull = dist < 0;
    const step = pull ? axisStep(target, origin) : axisStep(origin, target);
    if (!step) return out;
    let pos = { x: target.x, y: target.y, z: target.z };
    const others = units.filter(u => u !== target);
    for (let i = 0; i < Math.abs(dist); i++) {
        if (pull && Math.abs(pos.x - origin.x) + Math.abs(pos.y - origin.y) <= 1) break;
        const o = stepOutcome(map, others, pos, step.dx, step.dy);
        if (o.kind === 'move') { pos = { x: o.cell.x, y: o.cell.y, z: o.cell.z }; continue; }
        if (o.kind === 'fall') out.fell = !target.isBoss;
        if (o.kind === 'slam') out.slam = !pull;
        break;
    }
    out.drop = out.fell ? 0 : target.z - pos.z;
    return out;
}

/**
 * How risky standing at `cell` is for `unit`: 1 when an opponent who can shove is about and
 * one shove from here would drop it into a pit or off a long ledge, else 0.
 */
export function edgeRisk(map, units, unit, cell) {
    if (supportOf(unit)?.shoveImmune) return 0;
    const shovers = units.some(u => u.team !== unit.team && !isDead(u) && u.hp > 0 && canShove(u));
    return shovers && nearEdge(map, units.filter(u => u !== unit), cell) ? 1 : 0;
}

/** Whether a map has any pit or long drop a shove could send a unit over. */
export function hasEdges(map) {
    return map.cells.some(c => c.passable && nearEdge(map, [], c));
}
