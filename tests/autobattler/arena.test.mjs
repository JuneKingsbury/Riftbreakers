// Arena maps: valid, symmetric, free of hazards on the fighting rows, and both halves can
// reach each other.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { generateArena, BENCH_ROW } from '../../js/autobattler/arena.js';
import { LAYOUTS } from '../../js/autobattler/opponent.js';
import { validateMap, columnCells, getMaterial, reachableFrom, posKey } from '../../js/tactical/battle-map.js';
import { ARENA_W, ARENA_H } from '../../js/autobattler/data/economy.js';

for (const layout of LAYOUTS) {
    test(`the ${layout} arena is playable, fair and safe`, () => {
        const map = generateArena(layout);
        assert.deepEqual(validateMap(map).errors, []);
        assert.equal(map.playerSpawns.length, 24);
        assert.equal(map.enemySpawns.length, 24);
        for (let y = 0; y < ARENA_H; y++) for (let x = 0; x < ARENA_W; x++) {
            const a = columnCells(map, x, y).map(c => `${c.z}:${c.type}`).join();
            const b = columnCells(map, ARENA_W - 1 - x, ARENA_H - 1 - y).map(c => `${c.z}:${c.type}`).join();
            assert.equal(a, b, `(${x},${y}) mirrors`);
            for (const c of columnCells(map, x, y)) {
                const m = getMaterial(c.type);
                assert.ok(!m.liquid && !m.depths && !m.fall, `(${x},${y}) ${c.type}`);
            }
        }
        const reach = reachableFrom(map, map.playerSpawns[0]);
        assert.ok(map.enemySpawns.some(s => reach.has(posKey(s))));
    });
}

test('the planning arena has a bench row behind the board', () => {
    const map = generateArena('flat', 'crystal_caves', { bench: true });
    assert.equal(map.height, BENCH_ROW + 1);
    assert.equal(columnCells(map, 0, ARENA_H).length, 0);
    assert.equal(columnCells(map, 0, BENCH_ROW).length, 1);
    assert.ok(map.look);
});
