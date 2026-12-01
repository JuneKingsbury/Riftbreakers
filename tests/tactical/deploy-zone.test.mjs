// The deploy zone (deploy-zone.js): where the party may stand before a fight.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { gridMap } from '../map-fixtures.mjs';
import { deployZone, DEPLOY_DEPTH } from '../../js/tactical/deploy-zone.js';
import { loadMapData, posKey, parseKey, getCell } from '../../js/tactical/battle-map.js';
import { MAP_DATA } from '../../js/tactical/data/maps/index.js';

const open = (w, h) => gridMap(Array.from({ length: h }, () => '.'.repeat(w)));
const at = (map, x, y) => ({ x, y, z: getCell(map, x, y).z });

test('spawns along one edge open the whole strip within two rows of it', () => {
    // GIVEN: a 10x12 field with spawns in the middle of the top edge, enemies at the bottom
    const map = open(10, 12);
    const zone = deployZone(map, [at(map, 4, 0), at(map, 5, 0), at(map, 4, 1)], [at(map, 5, 11)]);

    // THEN: every tile in rows 0-2, edge to edge, and nothing deeper
    const rows = [...zone].map(parseKey);
    assert.equal(zone.size, 10 * (DEPLOY_DEPTH + 1));
    assert.ok(rows.every(c => c.y <= DEPLOY_DEPTH));
    assert.ok(zone.has(posKey(at(map, 0, 2))) && zone.has(posKey(at(map, 9, 0))));
});

test('spawns in a corner open the area within two tiles of them', () => {
    // GIVEN: spawns tucked into the top-left corner
    const map = open(12, 12);
    const zone = deployZone(map, [at(map, 0, 0), at(map, 1, 0), at(map, 0, 1)], [at(map, 11, 11)]);

    // THEN: a box out to two tiles past them, not the whole top edge
    assert.ok(zone.has(posKey(at(map, 3, 3))));
    assert.ok(!zone.has(posKey(at(map, 4, 0))));
    assert.ok(!zone.has(posKey(at(map, 0, 4))));
});

test('the zone skips walls and ground that can\'t be walked to', () => {
    // GIVEN: corner spawns, a wall in the zone, and a tile sealed in by walls
    const map = gridMap(['..#.......', '...#......', '..#.#.....', '...#......', '..........']);
    const zone = deployZone(map, [at(map, 0, 0), at(map, 1, 0)], [at(map, 9, 4)]);

    // THEN
    assert.ok(![...zone].some(k => k.startsWith('2,0,')), 'no walls');
    assert.ok(zone.has(posKey(at(map, 1, 2))), 'open ground is in');
    assert.ok(!zone.has(posKey(at(map, 3, 2))), 'nothing sealed off');
});

test('the strip stops short of the enemy\'s start', () => {
    // GIVEN: spawns along the left edge and enemies near the bottom of that same edge
    const map = open(8, 12);
    const zone = deployZone(map, [at(map, 0, 2), at(map, 0, 3), at(map, 1, 4)], [at(map, 1, 11)]);

    // THEN: the strip runs down the edge, but not within reach of the enemy spawn
    assert.ok(zone.has(posKey(at(map, 0, 7))));
    assert.ok(!zone.has(posKey(at(map, 1, 9))));
});

test('every map gives the party room to choose: more tiles than its six spawns', () => {
    for (const def of MAP_DATA) {
        const map = loadMapData(def);
        const zone = deployZone(map);
        assert.ok(zone.size >= 18, `${def.id}: ${zone.size}`);
        for (const s of map.playerSpawns) assert.ok(zone.has(posKey(s)), `${def.id} keeps its spawns`);
    }
});
