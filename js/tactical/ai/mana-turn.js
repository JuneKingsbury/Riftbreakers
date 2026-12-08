// Mana turns, for side modes that fight like an auto-battler (the Rift Arena). A unit with
// `unit.mana` has two actions: a basic attack, and one skill it casts as soon as its MP is
// full. Basic attacks and hits taken fill MP (see afterManaAction and
// TacticalBattle._recordResult); casting the skill empties it.
//
//   unit.mana = { basic, skill, perAttack, perHit }
//     basic      ability key of the basic attack (no MP cost)
//     skill      ability key of the skill (its rank follows the unit's stars)
//     perAttack  MP gained per basic attack
//     perHit     MP gained per damaging hit taken
//   unit.maxMp   MP needed to cast; unit.mp starts at the unit's starting mana
//
// Offensive, healing, curing, self and summon skills are planned by the scoring AI
// (enemy-ai.js) restricted to that one ability. Skills aimed at allies that aren't heals or
// cures (statuses, buffs, MP gifts, gauge boosts) are planned here, since the scoring AI
// only aims those at foes. A skill with nothing worth doing waits, keeping its MP, and the
// unit attacks instead.
import { ABILITIES, computeMoveRange } from '../abilities.js';
import { baseKey } from '../data-registry.js';
import { isConscious } from '../units.js';
import { parseKey, posKey } from '../battle-map.js';
import { planEnemyTurn } from '../enemy-ai.js';
import * as Q from './queries.js';
import { JOB_STATS } from '../data-registry.js';

export function manaFull(unit) {
    return unit.maxMp > 0 && unit.mp >= unit.maxMp;
}

/** The turn of a mana unit: its skill when MP is full and it has a use, else a basic attack. */
export function planManaTurn(unit, battle) {
    const { basic, skill } = unit.mana;
    if (skill && manaFull(unit) && Q.canUse(unit, skill) && !unit.status.includes('charm')) {
        const ab = ABILITIES[skill];
        const intent = isAllySupport(ab) ? planAllySupport(unit, battle, skill) : planEnemyTurn(unit, battle, { abilities: [skill] });
        if (intent?.act?.kind === 'ability') return intent;
    }
    return planEnemyTurn(unit, battle, { abilities: [basic] });
}

/** After a mana unit acts: a basic attack adds MP, its skill empties it. */
export function afterManaAction(unit, abilityKey) {
    const m = unit.mana;
    if (baseKey(abilityKey) === baseKey(m.skill)) unit.mp = 0;
    else if (abilityKey === m.basic) unit.mp = Math.min(unit.maxMp, unit.mp + (m.perAttack ?? 0));
}

export function isAllySupport(ab) {
    return ab?.targetType === 'ally' && !ab.isHeal && !ab.isCure;
}

// How much an ally-aimed skill is worth on one ally (0: nothing to gain).
function supportValue(ab, abilityKey, caster, ally, foes) {
    let v = 0;
    if (ab.applyStatus && !ally.status.includes(ab.applyStatus)) v += 30;
    if (ab.buffs?.length && !(ally.buffs ?? []).some(b => baseKey(b.key ?? '') === baseKey(abilityKey))) v += 25;
    if (ab.mpGain && ally !== caster && ally.mana && ally.maxMp > 0) v += 40 * (1 - ally.mp / ally.maxMp);
    if (ab.ctGain && ally !== caster) v += 20;
    if (!v) return 0;
    // Allies in the thick of it gain the most.
    const near = foes.filter(f => Math.abs(f.x - ally.x) + Math.abs(f.y - ally.y) <= 2).length;
    return v * (1 + 0.25 * near) * (0.6 + 0.4 * (1 - ally.hp / ally.maxHp));
}

/**
 * The best ally to aim a support skill at, and the tile to cast from (staying put when it
 * can, else the reachable tile farthest from foes). Returns an intent, or null when no ally
 * gains anything.
 */
export function planAllySupport(unit, battle, abilityKey) {
    const ab = ABILITIES[abilityKey];
    const living = battle.livingUnits;
    const allies = living.filter(u => u.team === unit.team && isConscious(u) && !JOB_STATS[u.job]?.inert);
    const foes = living.filter(u => u.team !== unit.team && isConscious(u));
    const radius = ab.aoe ?? 0;
    let best = null;
    for (const target of allies) {
        if (ab.range === 0 && target !== unit) continue;
        const caught = radius > 0 ? allies.filter(a => Math.abs(a.x - target.x) + Math.abs(a.y - target.y) <= radius) : [target];
        const score = caught.reduce((s, a) => s + supportValue(ab, abilityKey, unit, a, foes), 0);
        if (score > 0 && (!best || score > best.score)) best = { target, score };
    }
    if (!best) return null;
    const t = best.target;
    const inReach = (p) => Math.abs(p.x - t.x) + Math.abs(p.y - t.y) <= (ab.range ?? 0);
    let from = null;
    if (inReach(unit)) from = null;
    else {
        let bestFar = -Infinity;
        for (const key of computeMoveRange(unit, battle.map, living)) {
            const m = parseKey(key);
            if (!inReach(m)) continue;
            const far = Math.min(...foes.map(f => Math.abs(f.x - m.x) + Math.abs(f.y - m.y)), 99);
            if (far > bestFar) { bestFar = far; from = m; }
        }
        if (!from) return null;
    }
    const move = from && posKey(from) !== posKey(unit) ? { x: from.x, y: from.y, z: from.z } : null;
    return {
        move,
        act: { kind: 'ability', ability: abilityKey, x: t.x, y: t.y, z: t.z, targetId: t.id },
        trace: [],
    };
}
