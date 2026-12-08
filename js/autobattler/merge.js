// Star merges: three copies of a unit at the same star, on the board or the bench, become
// one copy a star higher. Chains (three 2★ make a 3★). Items pool onto the merged unit.
import { MAX_ITEMS_PER_UNIT } from './data/economy.js';

export const MAX_STAR = 3;

function copiesOf(s, unitId, star) {
    const out = [];
    for (const u of s.board) if (u.unitId === unitId && u.star === star) out.push({ where: 'board', unit: u });
    s.bench.forEach((u, i) => { if (u && u.unitId === unitId && u.star === star) out.push({ where: 'bench', i, unit: u }); });
    return out;
}

/**
 * Merges every set of three it can, repeatedly. The merged unit keeps the first board copy's
 * tile if any copy is on the board, otherwise the first bench slot. Returns the merged units
 * ([{ uid, unitId, star }]), for effects.
 */
export function mergeAll(s) {
    const merged = [];
    for (let again = true; again;) {
        again = false;
        const seen = new Set();
        const all = [...s.board, ...s.bench.filter(Boolean)];
        for (const u of all) {
            const key = `${u.unitId}@${u.star}`;
            if (seen.has(key) || u.star >= MAX_STAR) continue;
            seen.add(key);
            const copies = copiesOf(s, u.unitId, u.star);
            if (copies.length < 3) continue;
            const three = [...copies.filter(c => c.where === 'board'), ...copies.filter(c => c.where === 'bench')].slice(0, 3);
            const keep = three[0];
            // The merged unit keeps every copy's items it has room for; the rest go back to
            // the inventory.
            const items = [...new Set(three.flatMap(c => c.unit.items ?? []))];
            const spare = three.flatMap(c => c.unit.items ?? []);
            for (const c of three.slice(1)) {
                if (c.where === 'board') s.board.splice(s.board.indexOf(c.unit), 1);
                else s.bench[c.i] = null;
            }
            keep.unit.star += 1;
            const kept = items.slice(0, MAX_ITEMS_PER_UNIT);
            if (kept.length) keep.unit.items = kept; else delete keep.unit.items;
            for (const id of kept) spare.splice(spare.indexOf(id), 1);
            if (spare.length) s.items = [...(s.items ?? []), ...spare];
            merged.push(keep.unit);
            again = true;
            break;
        }
    }
    return merged;
}

/** True when adding one more copy of unitId (1★) would complete a merge. */
export function completesMerge(s, unitId) {
    return copiesOf(s, unitId, 1).length >= 2;
}
