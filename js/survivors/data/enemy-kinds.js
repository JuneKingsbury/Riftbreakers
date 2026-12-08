// Turns a Riftbreak encounter roster entry ({ job, name, sprite, tint, statMods }) into a
// Rift Horde enemy kind: the same creature, with its tactics stats (JOB_STATS) converted to
// real-time ones. Faster jobs run faster, tougher jobs take more hits, harder hitters hurt more.
import { JOB_STATS } from '../../tactical/data-registry.js';
import { ABILITIES } from '../../tactical/abilities.js';

/** Enemies never outrun a hero with no speed bonuses (the slowest hero walks about 80 px/s). */
export const ENEMY_SPEED_CAP = 68;

/**
 * Whether a creature fights from range: its kit (job abilities plus the roster's extras) has
 * a harmful ability reaching 4+ tiles. Returns { range, cd, speed, dmg, arrow } or null.
 */
export function rangedAttack(entry, contact) {
    const j = JOB_STATS[entry.job];
    const keys = [...(j?.abilities ?? []), ...(entry.extraAbilities ?? [])];
    let best = null;
    for (const k of keys) {
        const ab = ABILITIES[k];
        if (!ab || ab.isHeal || ab.isCure || ab.targetType === 'ally' || ab.targetType === 'self' || !((ab.range ?? 1) >= 4)) continue;
        if (!best || ab.range > best.range) best = ab;
    }
    if (!best) return null;
    return {
        range: 70 + best.range * 14,
        cd: 4,
        speed: best.animType === 'shot' ? 105 : 80,
        dmg: contact * 0.7,
        arrow: best.animType === 'shot',
        element: best.element ?? null,
    };
}

/**
 * @param {object} entry  roster entry from content/realms/*.js
 * @param {object} [opts] { mult: realm toughness, rank: 'normal' | 'elite' | 'boss' }
 * @returns {object} { id, name, job, spriteKey, tint, hp, speed, contact, armor, xp, size, scale, rank }
 */
export function enemyKind(entry, { mult = 1, rank = 'normal' } = {}) {
    const j = JOB_STATS[entry.job];
    if (!j) throw new Error(`Rift Horde: unknown enemy job ${entry.job}`);
    const m = entry.statMods ?? {};
    const stat = (k) => (j[k] ?? 0) + (m[k] ?? 0);
    const baseHp = stat('maxHp');
    const kind = {
        id: `${rank}:${entry.name}`,
        name: entry.name,
        job: entry.job,
        spriteKey: entry.sprite ?? j.spriteKey,
        tint: entry.tint ?? null,
        hp: Math.max(3, Math.round(baseHp * 0.3 * mult)),
        speed: Math.min(ENEMY_SPEED_CAP, 20 + stat('spd') * 2.6),
        contact: Math.max(2, Math.max(stat('atk'), stat('mat')) * 0.5 * (0.6 + 0.4 * mult)),
        armor: Math.floor(stat('def') * 0.15),
        xp: Math.max(1, Math.round(baseHp / 30)),
        size: 6,
        scale: 1,
        rank,
        ranged: null,
        patterns: null,
        art: null,
    };
    if (rank !== 'boss') kind.ranged = rangedAttack(entry, kind.contact);
    if (rank === 'elite') {
        kind.hp = Math.round(kind.hp * 12);
        kind.contact *= 1.5;
        kind.speed = Math.min(ENEMY_SPEED_CAP + 6, kind.speed * 1.1);
        kind.xp = 20;
        kind.size = 9;
        kind.scale = 1.5;
    } else if (rank === 'boss') {
        kind.hp = Math.round(baseHp * 45 * mult);
        kind.contact *= 2;
        kind.speed = Math.min(ENEMY_SPEED_CAP, kind.speed);
        kind.xp = 0;
        kind.size = 12;
        kind.scale = 2;
        // Spellcasters favour bursts and marked ground; brutes lead with a charge.
        kind.patterns = stat('mat') > stat('atk') ? ['burst', 'hazards', 'charge'] : ['charge', 'burst', 'hazards'];
    }
    return kind;
}
