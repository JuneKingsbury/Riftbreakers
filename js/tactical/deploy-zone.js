// Where the party may stand before a battle starts. A map's playerSpawns mark the side the
// party enters from; the deploy zone opens that up so placement is a real choice:
//
//   spawns along one edge   every tile within DEPLOY_DEPTH rows of that edge (deeper if the
//                           spawns themselves sit deeper), the whole length of the edge
//   spawns in a corner,     every tile within DEPLOY_DEPTH of the spawns' bounding box
//   or inland (an island)
//
// Only tiles a unit can stand on, that can walk to one of the map's own spawns (no islands cut
// off from the fight), and that aren't right on top of the enemy's start (ENEMY_GAP).
import { columnCells, posKey, reachableFrom } from './battle-map.js';

export const DEPLOY_DEPTH = 2;
export const ENEMY_GAP = 4;

/** The deploy zone: a Set of cell keys ("x,y,z"), always including the map's own spawns. */
export function deployZone(map, spawns = map.playerSpawns, enemySpawns = map.enemySpawns) {
    if (!spawns?.length) return new Set();
    const W = map.width, H = map.height;
    const xs = spawns.map(s => s.x), ys = spawns.map(s => s.y);
    const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    const gap = { left: box.x0, right: W - 1 - box.x1, top: box.y0, bottom: H - 1 - box.y1 };
    const near = Object.keys(gap).filter(k => gap[k] <= 1);

    let inside;
    if (near.length === 1) {
        // One edge: the full strip along it.
        const edge = near[0];
        const deepest = { top: box.y1, bottom: H - 1 - box.y0, left: box.x1, right: W - 1 - box.x0 }[edge];
        const depth = Math.max(DEPLOY_DEPTH, deepest);
        inside = (x, y) => ({ top: y, bottom: H - 1 - y, left: x, right: W - 1 - x }[edge]) <= depth;
    } else {
        // A corner, or spawns away from every edge: the area around them.
        inside = (x, y) => x >= box.x0 - DEPLOY_DEPTH && x <= box.x1 + DEPLOY_DEPTH
            && y >= box.y0 - DEPLOY_DEPTH && y <= box.y1 + DEPLOY_DEPTH;
    }

    const walkable = new Set();
    for (const s of spawns) for (const k of reachableFrom(map, s)) walkable.add(k);
    const nearEnemy = (x, y) => enemySpawns.some(e => Math.abs(e.x - x) + Math.abs(e.y - y) < ENEMY_GAP);

    const zone = new Set(spawns.map(posKey));
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            if (!inside(x, y) || nearEnemy(x, y)) continue;
            for (const c of columnCells(map, x, y)) {
                const key = posKey(c);
                if (c.passable && walkable.has(key)) zone.add(key);
            }
        }
    }
    return zone;
}
