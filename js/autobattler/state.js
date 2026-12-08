// Rift Arena run state and every action on it. Pure (no DOM), JSON-serialisable and seeded,
// so tests and the balance tool drive the same code the shop screen does. Actions change the
// state in place and return { ok, reason?, ... }.
import { Rng } from '../run/rng.js';
import { UNIT_BY_ID } from './data/units.js';
import {
    SHOP_SLOTS, BENCH_SLOTS, START_LIVES, TROPHIES_TO_WIN, ROUND_GOLD, INTEREST_STEP, INTEREST_MAX,
    STREAK_BONUS, REROLL_COST, XP_COST, XP_PER_BUY, XP_PER_ROUND, MAX_LEVEL, XP_TO_LEVEL,
    boardCapFor, sellValue, PLAYER_ROWS, ARENA_W,
} from './data/economy.js';
import { freshPool, rollShop, returnToPool } from './shop.js';
import { mergeAll, completesMerge } from './merge.js';
import { generateOpponent } from './opponent.js';
import { isItemRound, rollItemOffer, gearOpponent, knownItems } from './items.js';
import { ITEM_BY_ID } from './data/items.js';
import { MAX_ITEMS_PER_UNIT } from './data/economy.js';

export const STATE_VERSION = 1;

// The run's Rng, rebuilt from its saved state on every call (the state stays plain data).
function withRng(s, fn) {
    const rng = new Rng(0);
    rng.state = s.rng;
    const out = fn(rng);
    s.rng = rng.state;
    return out;
}

export function newRun(seed = Date.now(), { difficulty = 'normal' } = {}) {
    const s = {
        v: STATE_VERSION, seed: seed >>> 0, rng: seed >>> 0,
        round: 0, phase: 'shop', lives: START_LIVES, trophies: 0,
        gold: 0, level: 1, xp: 0, streak: { kind: null, n: 0 }, nextUid: 1,
        shop: Array(SHOP_SLOTS).fill(null), pool: freshPool(),
        board: [], bench: Array(BENCH_SLOTS).fill(null),
        opponent: null, history: [], difficulty, income: null,
        // Items: unequipped ones (ids), and the pick waiting to be made ({ round, choices }).
        items: [], itemOffer: null,
    };
    startRound(s);
    return s;
}

// ---- Economy ----

export function interestOf(gold) {
    return Math.min(INTEREST_MAX, Math.floor(gold / INTEREST_STEP));
}

export function streakBonus(streak) {
    let bonus = 0;
    for (const [n, b] of STREAK_BONUS) if (streak.n >= n) bonus = b;
    return bonus;
}

export function roundGold(round) {
    return ROUND_GOLD[Math.min(ROUND_GOLD.length - 1, round - 1)];
}

export function boardCap(s) {
    return boardCapFor(s.level);
}

export function xpToNext(s) {
    return s.level >= MAX_LEVEL ? null : XP_TO_LEVEL[s.level - 1];
}

function addXp(s, amount) {
    let ups = 0;
    s.xp += amount;
    while (s.level < MAX_LEVEL && s.xp >= XP_TO_LEVEL[s.level - 1]) {
        s.xp -= XP_TO_LEVEL[s.level - 1];
        s.level += 1;
        ups++;
    }
    if (s.level >= MAX_LEVEL) s.xp = 0;
    return ups;
}

/** Next round: income, passive XP, a fresh shop (frozen cards stay), the next opponent. */
export function startRound(s) {
    s.round += 1;
    s.phase = 'shop';
    const base = roundGold(s.round);
    const interest = s.round > 1 ? interestOf(s.gold) : 0;
    const streak = s.round > 1 ? streakBonus(s.streak) : 0;
    s.gold += base + interest + streak;
    s.income = { base, interest, streak };
    if (s.round > 1) addXp(s, XP_PER_ROUND);
    withRng(s, rng => {
        s.shop = rollShop(rng, s.level, s.pool, s.shop, SHOP_SLOTS);
        s.opponent = generateOpponent(rng, s.round, s.difficulty);
        gearOpponent(rng, s.opponent.board, s.round);
        if (isItemRound(s.round)) s.itemOffer = { round: s.round, choices: rollItemOffer(rng, s.round) };
    });
    return { ok: true };
}

export function reroll(s) {
    if (s.phase !== 'shop') return { ok: false, reason: 'Not in the shop.' };
    if (s.gold < REROLL_COST) return { ok: false, reason: 'Not enough gold.' };
    s.gold -= REROLL_COST;
    withRng(s, rng => { s.shop = rollShop(rng, s.level, s.pool, s.shop, SHOP_SLOTS); });
    return { ok: true };
}

// Frozen cards survive rerolls and the next round until bought or thawed.
export function toggleFreeze(s, slot) {
    const card = s.shop[slot];
    if (!card) return { ok: false, reason: 'Empty slot.' };
    card.frozen = !card.frozen;
    return { ok: true, frozen: card.frozen };
}

export function buyXp(s) {
    if (s.level >= MAX_LEVEL) return { ok: false, reason: 'Already at max level.' };
    if (s.gold < XP_COST) return { ok: false, reason: 'Not enough gold.' };
    s.gold -= XP_COST;
    const ups = addXp(s, XP_PER_BUY);
    return { ok: true, levelUps: ups };
}

/** Buys a shop card onto the first free bench slot, merging if it completes three. */
export function buy(s, slot) {
    if (s.phase !== 'shop') return { ok: false, reason: 'Not in the shop.' };
    const card = s.shop[slot];
    if (!card) return { ok: false, reason: 'Empty slot.' };
    const def = UNIT_BY_ID[card.unitId];
    if (s.gold < def.cost) return { ok: false, reason: 'Not enough gold.' };
    const free = s.bench.indexOf(null);
    const merging = completesMerge(s, card.unitId);
    if (free < 0 && !merging) return { ok: false, reason: 'Your bench is full.' };
    s.gold -= def.cost;
    s.shop[slot] = null;
    const unit = { uid: s.nextUid++, unitId: card.unitId, star: 1 };
    if (free >= 0) s.bench[free] = unit;
    else {
        // A full bench: the new copy only exists long enough to merge into the others.
        s.bench.push(unit);
    }
    const merged = mergeAll(s);
    s.bench = s.bench.filter((u, i) => i < BENCH_SLOTS || u);
    while (s.bench.length > BENCH_SLOTS) s.bench.splice(s.bench.lastIndexOf(null), 1);
    return { ok: true, unit, merged };
}

// ---- Units ----

/** Where a unit (by uid) is: { where: 'board', unit } or { where: 'bench', i, unit }, or null. */
export function findUnit(s, uid) {
    const b = s.board.find(u => u.uid === uid);
    if (b) return { where: 'board', unit: b };
    const i = s.bench.findIndex(u => u?.uid === uid);
    return i >= 0 ? { where: 'bench', i, unit: s.bench[i] } : null;
}

export function sell(s, uid) {
    const at = findUnit(s, uid);
    if (!at) return { ok: false, reason: 'No such unit.' };
    const def = UNIT_BY_ID[at.unit.unitId];
    const gold = sellValue(def.cost, at.unit.star);
    if (at.where === 'board') s.board.splice(s.board.indexOf(at.unit), 1);
    else s.bench[at.i] = null;
    s.gold += gold;
    returnToPool(s.pool, at.unit.unitId, 3 ** (at.unit.star - 1));
    // Its items go back to the inventory.
    const items = at.unit.items ?? [];
    s.items = [...(s.items ?? []), ...items];
    return { ok: true, gold, items };
}

export function isPlayerTile(x, y) {
    return x >= 0 && x < ARENA_W && PLAYER_ROWS.includes(y);
}

/**
 * Moves a unit to a board tile ({ board: true, x, y }) or a bench slot ({ bench: i }),
 * swapping with whatever is there. Enforces the board cap.
 */
export function move(s, uid, target) {
    if (s.phase !== 'shop') return { ok: false, reason: 'Not in the shop.' };
    const at = findUnit(s, uid);
    if (!at) return { ok: false, reason: 'No such unit.' };
    const u = at.unit;
    if (target.board) {
        const { x, y } = target;
        if (!isPlayerTile(x, y)) return { ok: false, reason: 'Units go on your half of the board.' };
        const other = s.board.find(o => o.x === x && o.y === y && o !== u);
        if (at.where === 'board') {
            if (other) { other.x = u.x; other.y = u.y; }
            u.x = x; u.y = y;
            return { ok: true };
        }
        // From the bench.
        if (other) {
            // Swap: the board unit goes to this bench slot.
            s.board.splice(s.board.indexOf(other), 1);
            s.bench[at.i] = benchEntry(other);
        } else {
            if (s.board.length >= boardCap(s)) return { ok: false, reason: `Board is full (${boardCap(s)} units at level ${s.level}).` };
            s.bench[at.i] = null;
        }
        s.board.push({ ...benchEntry(u), x, y });
        return { ok: true };
    }
    if (target.bench != null) {
        const i = target.bench;
        if (i < 0 || i >= BENCH_SLOTS) return { ok: false, reason: 'No such bench slot.' };
        const other = s.bench[i];
        if (at.where === 'bench') {
            s.bench[i] = u;
            s.bench[at.i] = other;
            return { ok: true };
        }
        s.board.splice(s.board.indexOf(u), 1);
        s.bench[i] = benchEntry(u);
        if (other) s.board.push({ ...other, x: u.x, y: u.y });
        return { ok: true };
    }
    return { ok: false, reason: 'Nowhere to go.' };
}

// A unit as it sits on the bench: no tile.
function benchEntry(u) {
    const e = { uid: u.uid, unitId: u.unitId, star: u.star };
    if (u.items?.length) e.items = [...u.items];
    return e;
}

// ---- Items ----

/** Takes one of the waiting item pick's choices into the inventory. */
export function chooseItem(s, index) {
    const offer = s.itemOffer;
    if (!offer) return { ok: false, reason: 'No item to pick.' };
    const id = offer.choices[index];
    if (!ITEM_BY_ID[id]) return { ok: false, reason: 'No such choice.' };
    (s.items ??= []).push(id);
    s.itemOffer = null;
    return { ok: true, item: id };
}

/** Equips inventory item `index` on unit `uid` (board or bench). */
export function equipItem(s, index, uid) {
    if (s.phase !== 'shop') return { ok: false, reason: 'Not in the shop.' };
    const id = s.items?.[index];
    if (!id) return { ok: false, reason: 'No such item.' };
    const at = findUnit(s, uid);
    if (!at) return { ok: false, reason: 'No such unit.' };
    const items = (at.unit.items ??= []);
    if (items.length >= MAX_ITEMS_PER_UNIT) return { ok: false, reason: `A unit holds at most ${MAX_ITEMS_PER_UNIT} items.` };
    if (items.includes(id)) return { ok: false, reason: 'It already has one of those.' };
    items.push(id);
    s.items.splice(index, 1);
    return { ok: true, item: id };
}

/** Takes item `slot` off unit `uid`, back into the inventory. */
export function unequipItem(s, uid, slot) {
    if (s.phase !== 'shop') return { ok: false, reason: 'Not in the shop.' };
    const at = findUnit(s, uid);
    const id = at?.unit.items?.[slot];
    if (!id) return { ok: false, reason: 'No such item.' };
    at.unit.items.splice(slot, 1);
    if (!at.unit.items.length) delete at.unit.items;
    (s.items ??= []).push(id);
    return { ok: true, item: id };
}

/** Units on the bench that would fit on the board, placed on free tiles (front rows first). */
export function fillBoard(s) {
    let moved = 0;
    for (let i = 0; i < s.bench.length && s.board.length < boardCap(s); i++) {
        const u = s.bench[i];
        if (!u) continue;
        const tile = freeTile(s, UNIT_BY_ID[u.unitId].role);
        if (!tile) break;
        move(s, u.uid, { board: true, ...tile });
        moved++;
    }
    return moved;
}

function freeTile(s, role) {
    const front = ['guardian', 'brawler'].includes(role);
    const rows = front ? PLAYER_ROWS : [...PLAYER_ROWS].reverse();
    for (const y of rows) for (const x of [3, 4, 2, 5, 1, 6, 0, 7]) {
        if (!s.board.some(o => o.x === x && o.y === y)) return { x, y };
    }
    return null;
}

// ---- Fights ----

export function canFight(s) {
    if (s.phase !== 'shop') return { ok: false, reason: 'Not in the shop.' };
    if (!s.board.length) return { ok: false, reason: 'Put at least one unit on the board.' };
    if (s.itemOffer) return { ok: false, reason: 'Pick an item first.' };
    return { ok: true };
}

/**
 * Settles a fight: 'win' (a trophy), 'loss' (a life) or 'draw' (nothing). Ends the run at
 * TROPHIES_TO_WIN trophies or 0 lives. Returns what changed.
 */
export function applyOutcome(s, outcome) {
    const trophy = outcome === 'win';
    const lifeLost = outcome === 'loss';
    if (trophy) s.trophies += 1;
    if (lifeLost) s.lives -= 1;
    if (outcome === 'draw') s.streak = { kind: null, n: 0 };
    else if (s.streak.kind === outcome) s.streak.n += 1;
    else s.streak = { kind: outcome, n: 1 };
    s.history.push({ round: s.round, outcome, opponent: s.opponent?.name ?? null });
    const victory = s.trophies >= TROPHIES_TO_WIN;
    const over = victory || s.lives <= 0;
    s.phase = over ? 'over' : 'shop';
    return { trophy, lifeLost, over, victory, streak: { ...s.streak } };
}

// ---- Saving ----

export function serialize(s) {
    return JSON.stringify(s);
}

export function deserialize(text) {
    try {
        const s = JSON.parse(text);
        if (s?.v !== STATE_VERSION) return null;
        // Drop anything the roster no longer has.
        s.board = s.board.filter(u => UNIT_BY_ID[u.unitId]);
        s.bench = s.bench.map(u => (u && UNIT_BY_ID[u.unitId] ? u : null));
        s.shop = s.shop.map(c => (c && UNIT_BY_ID[c.unitId] ? c : null));
        // Items came later: older saves have none; drop any the game no longer has.
        s.items = knownItems(s.items);
        s.itemOffer ??= null;
        if (s.itemOffer) s.itemOffer.choices = knownItems(s.itemOffer.choices);
        if (s.itemOffer && !s.itemOffer.choices.length) s.itemOffer = null;
        for (const u of [...s.board, ...s.bench.filter(Boolean), ...(s.opponent?.board ?? [])]) {
            if (u.items) u.items = knownItems(u.items);
        }
        if (s.opponent) s.opponent.board = s.opponent.board.filter(u => UNIT_BY_ID[u.unitId]);
        return s;
    } catch {
        return null;
    }
}
