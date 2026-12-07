// Shop rolls: a tier by the level's odds, then a unit of that tier weighted by the copies
// left in the shared pool. Pure, seeded by the run's Rng.
import { UNITS, UNIT_BY_ID } from './data/units.js';
import { SHOP_ODDS, POOL_SIZE, MAX_LEVEL } from './data/economy.js';

// A full pool: every unit's copies by cost.
export function freshPool() {
    return Object.fromEntries(UNITS.map(u => [u.id, POOL_SIZE[u.cost]]));
}

function pickTier(rng, level, pool) {
    const odds = SHOP_ODDS[Math.max(1, Math.min(MAX_LEVEL, level))];
    // Tiers with nothing left drop out and the rest share their odds.
    const left = odds.map((p, i) => (UNITS.some(u => u.cost === i + 1 && pool[u.id] > 0) ? p : 0));
    const total = left.reduce((a, b) => a + b, 0);
    if (!total) return null;
    let r = rng.next() * total;
    for (let i = 0; i < left.length; i++) {
        r -= left[i];
        if (r < 0) return i + 1;
    }
    return left.findLastIndex(p => p > 0) + 1;
}

/** One unit id drawn from the pool (and taken out of it), or null when the pool is empty. */
export function drawUnit(rng, level, pool) {
    const tier = pickTier(rng, level, pool);
    if (!tier) return null;
    const options = UNITS.filter(u => u.cost === tier && pool[u.id] > 0);
    const total = options.reduce((s, u) => s + pool[u.id], 0);
    let r = rng.next() * total;
    for (const u of options) {
        r -= pool[u.id];
        if (r < 0) { pool[u.id] -= 1; return u.id; }
    }
    const last = options[options.length - 1];
    pool[last.id] -= 1;
    return last.id;
}

/** Puts copies back into the pool. */
export function returnToPool(pool, unitId, copies = 1) {
    if (!UNIT_BY_ID[unitId]) return;
    pool[unitId] = Math.min(POOL_SIZE[UNIT_BY_ID[unitId].cost], (pool[unitId] ?? 0) + copies);
}

/**
 * Refills a shop: frozen slots stay, everything else goes back to the pool and is rolled
 * again. Returns the new slots ({ unitId, frozen } or null when the pool ran dry).
 */
export function rollShop(rng, level, pool, slots, size) {
    // Return every unfrozen card first, so a reroll can show the same units again.
    for (let i = 0; i < size; i++) {
        const cur = slots?.[i];
        if (cur && !cur.frozen) returnToPool(pool, cur.unitId);
    }
    const out = [];
    for (let i = 0; i < size; i++) {
        const cur = slots?.[i];
        if (cur?.frozen) { out.push(cur); continue; }
        const id = drawUnit(rng, level, pool);
        out.push(id ? { unitId: id, frozen: false } : null);
    }
    return out;
}
