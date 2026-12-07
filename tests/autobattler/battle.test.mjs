// Headless arena fights: they always end, a stalemate is a draw, a mirror match is fair,
// and stars matter.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { runAutobattle } from '../../js/autobattler/sim.js';
import { generateOpponent } from '../../js/autobattler/opponent.js';
import { Rng } from '../../js/run/rng.js';

function seeded(seed, fn) {
    const orig = Math.random;
    const rng = new Rng(seed);
    Math.random = () => rng.next();
    try { return fn(); } finally { Math.random = orig; }
}

test('arena fights always end', () => {
    const rng = new Rng(3);
    for (const round of [1, 4, 8, 12]) {
        const a = generateOpponent(rng, round).board, b = generateOpponent(rng, round).board;
        const r = seeded(round, () => runAutobattle(a, b));
        assert.ok(['win', 'loss', 'draw'].includes(r.outcome));
    }
});

test('a fight that runs out of time is a draw', () => {
    const a = [{ unitId: 'crystal_colossus', star: 3, x: 3, y: 7 }];
    const b = [{ unitId: 'crystal_colossus', star: 3, x: 3, y: 7 }];
    const r = seeded(1, () => runAutobattle(a, b, { limitMs: 2000 }));
    assert.equal(r.outcome, 'draw');
    assert.equal(r.battle.winner, 'draw');
});

test('a mirror match is close to even', () => {
    const board = [
        { unitId: 'kingdom_guard', star: 1, x: 3, y: 5 }, { unitId: 'raider', star: 1, x: 4, y: 5 },
        { unitId: 'bandit_archer', star: 1, x: 3, y: 7 }, { unitId: 'court_mage', star: 1, x: 4, y: 7 },
    ];
    let wins = 0, n = 30;
    for (let i = 0; i < n; i++) if (seeded(100 + i, () => runAutobattle(board, board)).outcome === 'win') wins++;
    assert.ok(wins >= 6 && wins <= 24, `${wins}/${n}`);
});

test('a 2-star beats the same unit at 1 star', () => {
    let wins = 0, n = 10;
    for (let i = 0; i < n; i++) {
        const r = seeded(200 + i, () => runAutobattle(
            [{ unitId: 'raider', star: 2, x: 3, y: 5 }], [{ unitId: 'raider', star: 1, x: 3, y: 5 }]));
        if (r.outcome === 'win') wins++;
    }
    assert.ok(wins >= 8, `${wins}/${n}`);
});
