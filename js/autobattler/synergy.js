// Trait counting: which faction and role bonuses a board has on.
import { TRAITS } from './data/traits.js';
import { UNIT_BY_ID } from './data/units.js';

/**
 * Traits on a board: [{ id, trait, count, tier, next }], where count is distinct units of
 * the trait, tier the index of the highest breakpoint reached (-1 for none) and next the
 * count needed for the next one (null at the top). Active traits first.
 */
export function activeTraits(board) {
    const counts = {};
    const seen = new Set();
    for (const b of board) {
        if (seen.has(b.unitId)) continue;
        seen.add(b.unitId);
        const def = UNIT_BY_ID[b.unitId];
        if (!def) continue;
        for (const t of [def.faction, def.role]) counts[t] = (counts[t] ?? 0) + 1;
    }
    const out = Object.entries(counts).map(([id, count]) => {
        const trait = TRAITS[id];
        const tier = trait.breakpoints.findLastIndex(bp => count >= bp.count);
        const next = trait.breakpoints[tier + 1]?.count ?? null;
        return { id, trait, count, tier, next };
    });
    return out.sort((a, b) => (b.tier >= 0) - (a.tier >= 0) || b.tier - a.tier || b.count - a.count || a.id.localeCompare(b.id));
}

/**
 * The trait effect blocks that apply to one unit: its own traits' `own` blocks and every
 * active trait's `team` block. Returns [{ traitId, fx }].
 */
export function traitEffectsFor(def, traits) {
    const out = [];
    for (const t of traits) {
        if (t.tier < 0) continue;
        const bp = t.trait.breakpoints[t.tier];
        if (bp.own && (def.faction === t.id || def.role === t.id)) out.push({ traitId: t.id, fx: bp.own });
        if (bp.team) out.push({ traitId: t.id, fx: bp.team });
    }
    return out;
}
