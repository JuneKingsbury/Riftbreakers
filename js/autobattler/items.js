// Rift Arena items: when picks come up, what they offer, and how the AI gears its boards.
// Pure and seeded (the caller passes the run's Rng).
import { ITEMS, ITEM_BY_ID } from './data/items.js';
import { UNIT_BY_ID } from './data/units.js';
import {
    ITEM_FIRST_ROUND, ITEM_EVERY, ITEM_CHOICES, ITEM_MAJOR_ROUND, MAX_ITEMS_PER_UNIT,
} from './data/economy.js';

/** True when the start of `round` brings an item pick. */
export function isItemRound(round) {
    return round >= ITEM_FIRST_ROUND && (round - ITEM_FIRST_ROUND) % ITEM_EVERY === 0;
}

/** Item picks made by the end of `round`'s shop (that round's own pick included). */
export function itemPicksBy(round) {
    return round < ITEM_FIRST_ROUND ? 0 : 1 + Math.floor((round - ITEM_FIRST_ROUND) / ITEM_EVERY);
}

export function itemTierFor(round) {
    return round >= ITEM_MAJOR_ROUND ? 2 : 1;
}

/** ITEM_CHOICES different item ids of the round's tier. */
export function rollItemOffer(rng, round) {
    const tier = itemTierFor(round);
    return rng.shuffle(ITEMS.filter(i => i.tier === tier)).slice(0, ITEM_CHOICES).map(i => i.id);
}

/**
 * Gears an AI board (in place) with the items a player would have picked by `round`: each
 * one of that pick's tier, suited to the strongest unit that still has room, preferring
 * units with nothing yet so the items spread out.
 */
export function gearOpponent(rng, board, round) {
    const picks = itemPicksBy(round);
    if (!board.length) return board;
    const strength = u => UNIT_BY_ID[u.unitId].cost * 3 ** (u.star - 1);
    for (let p = 0; p < picks; p++) {
        const pickRound = ITEM_FIRST_ROUND + p * ITEM_EVERY;
        const offer = rollItemOffer(rng, pickRound);
        const ranked = [...board]
            .filter(u => (u.items?.length ?? 0) < MAX_ITEMS_PER_UNIT)
            .sort((a, b) => (a.items?.length ?? 0) - (b.items?.length ?? 0) || strength(b) - strength(a));
        let done = false;
        for (const u of ranked) {
            const role = UNIT_BY_ID[u.unitId].role;
            const fit = offer.find(id => ITEM_BY_ID[id].suits.includes(role) && !u.items?.includes(id));
            if (fit) { (u.items ??= []).push(fit); done = true; break; }
        }
        // Nothing suits anyone with room: the first item someone doesn't have yet.
        for (const u of done ? [] : ranked) {
            const any = offer.find(id => !u.items?.includes(id));
            if (any) { (u.items ??= []).push(any); break; }
        }
    }
    return board;
}

/** Item ids that still exist (old saves may hold retired ones). */
export function knownItems(ids) {
    return (ids ?? []).filter(id => ITEM_BY_ID[id]);
}
