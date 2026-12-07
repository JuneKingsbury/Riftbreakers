// Arena boards: small symmetric maps generated in memory (never added to the main game's
// map files, so they can't turn up in a run). 8 wide by 8 deep; the planning screen adds a
// bench row behind the player's half.
import { createEmptyMap, setBlock, buildCells, standZ } from '../tactical/battle-map.js';
import { realmLook } from '../run/data/realms.js';
import { ARENA_W, ARENA_H, PLAYER_ROWS, ENEMY_ROWS, BENCH_SLOTS } from './data/economy.js';

// The planning map's bench: row BENCH_ROW, with an empty row between it and the board.
export const BENCH_ROW = ARENA_H + 1;

// Each feature is given for one side; the mirror (7-x, 7-y) is added for the other.
const LAYOUT_FEATURES = {
    flat: [],
    pillars: [{ x: 2, y: 3, wall: 2 }, { x: 6, y: 3, wall: 1 }],
    rises: [{ x: 0, y: 6, raise: 1 }, { x: 7, y: 6, raise: 1 }, { x: 3, y: 4, raise: 1 }],
    ford: [0, 1, 2, 5].map(x => ({ x, y: 4, ground: 'shallows' })),
};

function mirrored(features) {
    const out = [];
    for (const f of features) {
        out.push(f, { ...f, x: ARENA_W - 1 - f.x, y: ARENA_H - 1 - f.y });
    }
    return out;
}

/**
 * An arena map. layout: one of LAYOUT_FEATURES; theme: a realm id for the look (blocks,
 * sky). opts.bench adds the planning bench row.
 */
export function generateArena(layout = 'flat', theme = 'kingdom_outskirts', { bench = false } = {}) {
    const h = bench ? BENCH_ROW + 1 : ARENA_H;
    const map = createEmptyMap(ARENA_W, h, 'grass');
    map.id = `arena_${layout}`;
    map.name = 'Rift Arena';
    for (const f of mirrored(LAYOUT_FEATURES[layout] ?? [])) {
        if (f.wall) for (let z = 1; z <= f.wall + 1; z++) setBlock(map, f.x, f.y, z, 'wall');
        if (f.raise) for (let z = 1; z <= f.raise; z++) setBlock(map, f.x, f.y, z, 'grass');
        if (f.ground) setBlock(map, f.x, f.y, 0, f.ground);
    }
    if (bench) {
        for (let x = 0; x < ARENA_W; x++) {
            setBlock(map, x, ARENA_H, 0, null);   // a gap between the board and the bench
            setBlock(map, x, BENCH_ROW, 0, x < BENCH_SLOTS ? 'planks' : null);
        }
    }
    buildCells(map);
    const tile = (x, y) => ({ x, y, z: standZ(map, x, y) });
    map.playerSpawns = PLAYER_ROWS.flatMap(y => [...Array(ARENA_W).keys()].map(x => tile(x, y))).filter(t => t.z != null);
    map.enemySpawns = ENEMY_ROWS.flatMap(y => [...Array(ARENA_W).keys()].map(x => tile(x, y))).filter(t => t.z != null);
    map.look = realmLook(theme);
    map.arenaLayout = layout;
    return map;
}
