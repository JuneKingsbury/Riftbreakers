// Headless arena fights, for tests and the balance tool: the same units and rules the
// arena's battle screen runs, stepped without rendering.
import { TacticalBattle } from '../tactical/battle.js';
import { runRealtimeBattle } from '../tactical/realtime.js';
import { generateArena } from './arena.js';
import { buildFight } from './build.js';
import { FIGHT_TIME_LIMIT_MS } from './data/economy.js';

export function outcomeOf(battle) {
    return battle.winner === 'player' ? 'win' : battle.winner === 'enemy' ? 'loss' : 'draw';
}

/** A ready-to-run arena battle between two boards (koIsDeath on). */
export function createArenaBattle(playerBoard, enemyBoard, { layout = 'flat', theme = 'kingdom_outskirts' } = {}) {
    const map = generateArena(layout, theme);
    const battle = new TacticalBattle(map, buildFight(playerBoard, enemyBoard));
    battle.koIsDeath = true;
    return battle;
}

/** Fights two boards to the end: { outcome: 'win'|'loss'|'draw', battle, timeMs }. */
export function runAutobattle(playerBoard, enemyBoard, { layout, theme, limitMs = FIGHT_TIME_LIMIT_MS, dtMs = 50 } = {}) {
    const battle = createArenaBattle(playerBoard, enemyBoard, { layout, theme });
    const rt = runRealtimeBattle(battle, { dtMs, maxMs: limitMs });
    if (!rt.over) battle.declareDraw();
    return { outcome: outcomeOf(battle), battle, timeMs: rt.time };
}
