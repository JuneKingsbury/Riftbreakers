// AI boards for each round: a budget of board value, spent on a faction-leaning lineup and
// then on star upgrades, placed by role. Pure and seeded.
import { UNITS, UNIT_BY_ID } from './data/units.js';
import { FACTIONS } from './data/traits.js';
import { SHOP_ODDS, OPPONENT_BUDGET, OPPONENT_UNITS, OPPONENT_LEVEL, atRound, ARENA_W, PLAYER_ROWS } from './data/economy.js';

export const LAYOUTS = ['flat', 'pillars', 'rises', 'ford'];
export const DIFFICULTY = { easy: 0.8, normal: 1, hard: 1.2 };

const BAND_NAMES = {
    kingdom:  ['Patrol', 'Vanguard', 'Royal Guard', 'Crusade'],
    raiders:  ['Warband', 'Gang', 'Raiding Party', 'Cutthroats'],
    wildwood: ['Pack', 'Grove', 'Wild Hunt', 'Thicket'],
    crystal:  ['Geode', 'Shard Host', 'Choir', 'Lattice'],
    void:     ['Brood', 'Swarm', 'Deep Host', 'Tide'],
    undead:   ['Procession', 'Crypt Host', 'Wake', 'Legion'],
    rift:     ['Echoes', 'Fracture', 'Mirage', 'Anomaly'],
};

export function boardValue(board) {
    return board.reduce((s, u) => s + UNIT_BY_ID[u.unitId].cost * 3 ** (u.star - 1), 0);
}

function tierFor(rng, level) {
    const odds = SHOP_ODDS[level];
    let r = rng.next() * 100;
    for (let i = 0; i < odds.length; i++) { r -= odds[i]; if (r < 0) return i + 1; }
    return 1;
}

// Front to back: who stands where.
const ROW_OF_ROLE = { guardian: 0, brawler: 0, skirmisher: 1, marksman: 2, arcanist: 2, mystic: 2 };
// Columns from the middle outward.
const COLS = [3, 4, 2, 5, 1, 6, 0, 7].filter(x => x < ARENA_W);

/**
 * Places units on the player-side rows (PLAYER_ROWS, the first is the front) by role:
 * Guardians and Brawlers in front, Skirmishers in the middle, the rest at the back,
 * spilling into the next row when one is full. Sets x, y on each and returns them.
 */
export function autoPlace(units) {
    const taken = new Set();
    const rows = PLAYER_ROWS;
    const order = [...units].sort((a, b) => ROW_OF_ROLE[UNIT_BY_ID[a.unitId].role] - ROW_OF_ROLE[UNIT_BY_ID[b.unitId].role]);
    for (const u of order) {
        const want = ROW_OF_ROLE[UNIT_BY_ID[u.unitId].role];
        const tryRows = [want, ...[0, 1, 2].filter(r => r !== want).sort((a, b) => Math.abs(a - want) - Math.abs(b - want))];
        let placed = false;
        for (const r of tryRows) {
            for (const x of COLS) {
                const key = `${x},${rows[r]}`;
                if (taken.has(key)) continue;
                taken.add(key);
                u.x = x; u.y = rows[r];
                placed = true;
                break;
            }
            if (placed) break;
        }
    }
    return units;
}

/**
 * The opponent for a round: { name, faction, theme, layout, board: [{ unitId, star, x, y }] },
 * the board on player-side rows like the player's (build.js mirrors it into the enemy half).
 */
export function generateOpponent(rng, round, difficulty = 'normal') {
    const budget = Math.round(atRound(OPPONENT_BUDGET, round) * (DIFFICULTY[difficulty] ?? 1));
    const count = atRound(OPPONENT_UNITS, round);
    const level = atRound(OPPONENT_LEVEL, round);
    const factions = Object.keys(FACTIONS);
    const main = rng.pick(factions);
    const second = rng.pick(factions.filter(f => f !== main));

    const board = [];
    const used = new Set();
    for (let i = 0; i < count; i++) {
        const spent = boardValue(board);
        const left = budget - spent;
        // Leave at least 1 per unit still to come.
        const cap = Math.max(1, left - (count - i - 1));
        let tier = Math.min(tierFor(rng, level), cap);
        const roll = rng.next();
        const want = roll < 0.6 ? main : roll < 0.9 ? second : null;
        let pick = null;
        for (let t = tier; t >= 1 && !pick; t--) {
            const ofTier = UNITS.filter(u => u.cost === t);
            const pref = ofTier.filter(u => (!want || u.faction === want));
            const fresh = pref.filter(u => !used.has(u.id));
            const list = fresh.length ? fresh : pref.length ? pref : ofTier;
            if (list.length) pick = rng.pick(list);
        }
        if (!pick) break;
        used.add(pick.id);
        board.push({ unitId: pick.id, star: 1 });
    }
    // Spend what's left on stars: cheapest upgrades first, with a little shuffle.
    for (let guard = 0; guard < 40; guard++) {
        const left = budget - boardValue(board);
        const options = rng.shuffle(board)
            .filter(u => u.star < 3)
            .map(u => ({ u, cost: UNIT_BY_ID[u.unitId].cost * 2 * 3 ** (u.star - 1) }))
            .filter(o => o.cost <= left)
            .sort((a, b) => a.cost - b.cost);
        if (!options.length) break;
        options[0].u.star += 1;
    }
    autoPlace(board);
    const name = `${FACTIONS[main].name} ${rng.pick(BAND_NAMES[main])}`;
    return { name, faction: main, theme: FACTIONS[main].theme, layout: rng.pick(LAYOUTS), board };
}
