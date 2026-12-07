// The arena's run state: shop odds and the shared pool, freezing, the economy, levels and
// the board cap, buying, selling, moving, merging, outcomes and saving.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    newRun, startRound, reroll, toggleFreeze, buy, sell, buyXp, move, boardCap, applyOutcome,
    serialize, deserialize, interestOf, findUnit, fillBoard, canFight,
} from '../../js/autobattler/state.js';
import { drawUnit, freshPool } from '../../js/autobattler/shop.js';
import { mergeAll } from '../../js/autobattler/merge.js';
import { UNIT_BY_ID, UNITS } from '../../js/autobattler/data/units.js';
import { POOL_SIZE, SHOP_ODDS, BENCH_SLOTS, START_LIVES, TROPHIES_TO_WIN, sellValue } from '../../js/autobattler/data/economy.js';
import { Rng } from '../../js/run/rng.js';

const cheapId = UNITS.find(u => u.cost === 1).id;
const rich = (s) => { s.gold = 999; return s; };
function giveShop(s, unitId) {
    s.shop = s.shop.map(() => ({ unitId, frozen: false }));
}

test('a new run starts at round 1 with gold, a full shop and an opponent', () => {
    const s = newRun(1);
    assert.equal(s.round, 1);
    assert.equal(s.lives, START_LIVES);
    assert.equal(s.gold, 3);
    assert.ok(s.shop.every(Boolean));
    assert.ok(s.opponent.board.length > 0);
    // Level 1 only sells cost-1 units.
    assert.ok(s.shop.every(c => UNIT_BY_ID[c.unitId].cost === 1));
});

test('shop tiers follow the level odds', () => {
    const rng = new Rng(5);
    const counts = [0, 0, 0, 0, 0];
    for (let i = 0; i < 6000; i++) {
        const pool = freshPool();
        counts[UNIT_BY_ID[drawUnit(rng, 5, pool)].cost - 1]++;
    }
    SHOP_ODDS[5].forEach((p, i) => assert.ok(Math.abs(counts[i] / 60 - p) < 3, `tier ${i + 1}: ${counts[i] / 60}% vs ${p}%`));
});

test('the pool runs dry and refills when units are sold', () => {
    const s = rich(newRun(2));
    s.pool[cheapId] = 1;
    giveShop(s, cheapId);
    assert.ok(buy(s, 0).ok);
    const uid = s.bench.find(Boolean).uid;
    sell(s, uid);
    assert.equal(s.pool[cheapId], 2);
    assert.ok(s.pool[cheapId] <= POOL_SIZE[1]);
});

test('frozen cards survive a reroll and the next round', () => {
    const s = rich(newRun(3));
    const kept = s.shop[2].unitId;
    toggleFreeze(s, 2);
    reroll(s);
    assert.equal(s.shop[2].unitId, kept);
    startRound(s);
    assert.equal(s.shop[2].unitId, kept);
    toggleFreeze(s, 2);
    assert.equal(s.shop[2].frozen, false);
});

test('rerolling costs gold and fails when broke', () => {
    const s = newRun(4);
    s.gold = 1;
    assert.ok(reroll(s).ok);
    assert.equal(s.gold, 0);
    assert.equal(reroll(s).ok, false);
});

test('interest is 1 per 10 banked, at most 3', () => {
    assert.equal(interestOf(9), 0);
    assert.equal(interestOf(25), 2);
    assert.equal(interestOf(99), 3);
    const s = newRun(5);
    s.gold = 20;
    startRound(s);
    assert.equal(s.income.interest, 2);
    assert.equal(s.gold, 20 + 4 + 2);
});

test('buying XP levels up and raises the board cap', () => {
    const s = rich(newRun(6));
    assert.equal(boardCap(s), 3);
    buyXp(s);
    assert.equal(s.level, 2);
    assert.equal(boardCap(s), 4);
});

test('the board cap stops more units going on the board', () => {
    const s = rich(newRun(7));
    for (let i = 0; i < 5; i++) {
        s.shop = [{ unitId: UNITS[i * 3].id, frozen: false }, null, null, null, null];
        buy(s, 0);
    }
    assert.equal(fillBoard(s), 3);
    const left = s.bench.find(Boolean);
    const r = move(s, left.uid, { board: true, x: 0, y: 7 });
    assert.equal(r.ok, false);
});

test('units only go on the player half', () => {
    const s = rich(newRun(8));
    giveShop(s, cheapId);
    buy(s, 0);
    const u = s.bench.find(Boolean);
    assert.equal(move(s, u.uid, { board: true, x: 2, y: 2 }).ok, false);
    assert.ok(move(s, u.uid, { board: true, x: 2, y: 6 }).ok);
    assert.equal(findUnit(s, u.uid).where, 'board');
    assert.ok(move(s, u.uid, { bench: 4 }).ok);
    assert.equal(findUnit(s, u.uid).i, 4);
});

test('moving onto an occupied board tile swaps', () => {
    const s = rich(newRun(9));
    s.shop = [{ unitId: UNITS[0].id }, { unitId: UNITS[8].id }, null, null, null];
    buy(s, 0); buy(s, 1);
    const [a, b] = s.bench.filter(Boolean);
    move(s, a.uid, { board: true, x: 1, y: 5 });
    move(s, b.uid, { board: true, x: 2, y: 5 });
    move(s, a.uid, { board: true, x: 2, y: 5 });
    assert.deepEqual([findUnit(s, a.uid).unit.x, findUnit(s, b.uid).unit.x], [2, 1]);
    // A bench unit onto a board unit trades places with it.
    s.shop = [{ unitId: UNITS[16].id }, null, null, null, null];
    buy(s, 0);
    const c = s.bench.find(Boolean);
    move(s, c.uid, { board: true, x: 2, y: 5 });
    assert.equal(findUnit(s, c.uid).where, 'board');
    assert.equal(findUnit(s, a.uid).where, 'bench');
});

test('three copies merge into a 2-star, three 2-stars into a 3-star', () => {
    const s = rich(newRun(10));
    for (let i = 0; i < 9; i++) { giveShop(s, cheapId); buy(s, 0); }
    const all = [...s.board, ...s.bench.filter(Boolean)];
    assert.equal(all.length, 1);
    assert.equal(all[0].star, 3);
});

test('a merge keeps the board copy\'s tile', () => {
    const s = rich(newRun(11));
    giveShop(s, cheapId);
    buy(s, 0);
    const first = s.bench.find(Boolean);
    move(s, first.uid, { board: true, x: 4, y: 6 });
    buy(s, 1); buy(s, 2);
    assert.equal(s.board.length, 1);
    assert.equal(s.board[0].star, 2);
    assert.deepEqual([s.board[0].x, s.board[0].y], [4, 6]);
    assert.ok(s.bench.every(b => b === null));
});

test('a full bench can still buy the copy that completes a merge', () => {
    const s = rich(newRun(12));
    const others = UNITS.filter(u => u.id !== cheapId);
    for (let i = 0; i < BENCH_SLOTS - 2; i++) s.bench[i] = { uid: 100 + i, unitId: others[i].id, star: 1 };
    s.bench[6] = { uid: 200, unitId: cheapId, star: 1 };
    s.bench[7] = { uid: 201, unitId: cheapId, star: 1 };
    giveShop(s, others[20].id);
    assert.equal(buy(s, 0).ok, false);
    giveShop(s, cheapId);
    const r = buy(s, 0);
    assert.ok(r.ok);
    assert.equal(r.merged.length, 1);
    assert.equal(s.bench.length, BENCH_SLOTS);
});

test('selling pays back the copies', () => {
    assert.equal(sellValue(1, 1), 1);
    assert.equal(sellValue(1, 2), 3);
    assert.equal(sellValue(3, 2), 8);
    const s = newRun(13);
    s.bench[0] = { uid: 50, unitId: cheapId, star: 2 };
    const gold = s.gold;
    assert.equal(sell(s, 50).gold, 3);
    assert.equal(s.gold, gold + 3);
});

test('wins give trophies, losses cost lives, draws change nothing; the run ends either way', () => {
    const s = newRun(14);
    applyOutcome(s, 'draw');
    assert.deepEqual([s.trophies, s.lives], [0, START_LIVES]);
    applyOutcome(s, 'loss');
    applyOutcome(s, 'loss');
    assert.deepEqual(s.streak, { kind: 'loss', n: 2 });
    startRound(s);
    assert.equal(s.income.streak, 1);
    for (let i = 0; i < TROPHIES_TO_WIN - 1; i++) assert.equal(applyOutcome(s, 'win').over, false);
    const end = applyOutcome(s, 'win');
    assert.ok(end.over && end.victory);
    const t = newRun(15);
    let r;
    for (let i = 0; i < START_LIVES; i++) r = applyOutcome(t, 'loss');
    assert.ok(r.over && !r.victory);
    assert.equal(t.phase, 'over');
});

test('a fight needs a unit on the board', () => {
    const s = newRun(16);
    assert.equal(canFight(s).ok, false);
});

test('a saved run loads back the same and keeps rolling the same', () => {
    const s = rich(newRun(17));
    buy(s, 0);
    const copy = deserialize(serialize(s));
    assert.deepEqual(copy, s);
    reroll(s); reroll(copy);
    assert.deepEqual(copy.shop, s.shop);
    assert.equal(deserialize('{"v":0}'), null);
    assert.equal(deserialize('not json'), null);
});

test('mergeAll does nothing without three copies', () => {
    const s = newRun(18);
    s.bench[0] = { uid: 1, unitId: cheapId, star: 1 };
    s.bench[1] = { uid: 2, unitId: cheapId, star: 1 };
    assert.equal(mergeAll(s).length, 0);
});
