// Rift Arena tuning: every number the shop, the economy and the fights run on.

export const SHOP_SLOTS  = 5;
export const BENCH_SLOTS = 8;
export const START_LIVES = 5;
export const TROPHIES_TO_WIN = 10;

// Gold at the start of each round (round 1, 2, 3+).
export const ROUND_GOLD = [3, 4, 5];
// Interest: 1 gold per INTEREST_STEP banked, up to INTEREST_MAX.
export const INTEREST_STEP = 10;
export const INTEREST_MAX  = 3;
// Streak bonus (wins or losses in a row): [needed, bonus], highest that applies.
export const STREAK_BONUS = [[2, 1], [4, 2]];

export const REROLL_COST = 1;
export const XP_COST     = 4;    // Buy XP: gold
export const XP_PER_BUY  = 4;
export const XP_PER_ROUND = 2;
export const MAX_LEVEL   = 8;
// XP to go from level i+1 to i+2.
export const XP_TO_LEVEL = [2, 4, 8, 12, 20, 32, 48];
// Units allowed on the board at a level.
export function boardCapFor(level) {
    return Math.min(9, level + 2);
}

// Shop odds per level (percent for cost 1..5).
export const SHOP_ODDS = {
    1: [100, 0, 0, 0, 0],
    2: [75, 25, 0, 0, 0],
    3: [55, 30, 15, 0, 0],
    4: [45, 33, 20, 2, 0],
    5: [30, 40, 25, 5, 0],
    6: [20, 30, 33, 15, 2],
    7: [15, 20, 35, 25, 5],
    8: [10, 15, 30, 30, 15],
};
// Copies of each unit in the shared pool, by cost.
export const POOL_SIZE = { 1: 18, 2: 15, 3: 12, 4: 10, 5: 8 };

// Selling gives back what the copies cost, less 1 for merged units above cost 1.
export function sellValue(cost, star) {
    const copies = 3 ** (star - 1);
    return Math.max(1, cost * copies - (star > 1 && cost > 1 ? 1 : 0));
}

// ---- Unit strength ----
// HP is raised across the board so fights last long enough for traits to matter.
export const ARENA_HP_MULT = 1.6;
// By cost: [HP, ATK/MAT] multipliers.
export const COST_POWER = {
    1: [1.0, 1.0],
    2: [1.15, 1.06],
    3: [1.35, 1.13],
    4: [1.6, 1.22],
    5: [2.0, 1.32],
};
// By star: [HP, ATK/MAT] multipliers and flat DEF/MDF and SPD.
export const STAR_POWER = {
    1: { hp: 1.0, atk: 1.0, def: 0, spd: 0 },
    2: { hp: 2.3, atk: 1.7, def: 3, spd: 1 },
    3: { hp: 4.2, atk: 2.6, def: 6, spd: 2 },
};
// Class heroes learn skills by level (scaledLoadout): one level per star.
export const HERO_LEVEL = { 1: 3, 2: 8, 3: 15 };

// ---- Fights ----
// Battle time before a fight is called a draw.
export const FIGHT_TIME_LIMIT_MS = 75000;
export const DEFAULT_FIGHT_SPEED = 2;

// ---- Opponents ----
// Board value (sum of cost × 3^(star-1)) of the AI board each round, from round 1.
export const OPPONENT_BUDGET = [2, 3, 5, 6, 8, 10, 12, 14, 16, 18, 20, 23, 26, 29, 32];
// Units on the AI board each round.
export const OPPONENT_UNITS = [2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9];
// The level whose shop odds the AI board draws from, each round.
export const OPPONENT_LEVEL = [1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8];

export function atRound(table, round) {
    return table[Math.min(table.length - 1, Math.max(0, round - 1))];
}

// ---- Board ----
export const ARENA_W = 8;
export const ARENA_H = 8;
// Rows (y) each side deploys on in the fight arena. The player is at the bottom.
export const PLAYER_ROWS = [5, 6, 7];
export const ENEMY_ROWS  = [0, 1, 2];

// ---- Items (data/items.js) ----
// An item pick every ITEM_EVERY rounds from ITEM_FIRST_ROUND (rounds 2, 5, 8, ...): a pop-up
// of ITEM_CHOICES items. From ITEM_MAJOR_ROUND the picks are tier 2 items.
export const ITEM_FIRST_ROUND = 2;
export const ITEM_EVERY       = 3;
export const ITEM_CHOICES     = 3;
export const ITEM_MAJOR_ROUND = 8;
export const MAX_ITEMS_PER_UNIT = 3;

// ---- Mana (ai/mana-turn.js) ----
// A unit's skill hits this much harder than the main game's version of it (data/abilities.js
// registerSkill): a full mana bar should pay off.
export const ARENA_SKILL_POWER = 1.5;
// MP a unit gains per basic attack, and per damaging hit it takes. A unit casts its skill
// as soon as MP reaches its mana (data/units.js). Items and traits add MP each turn
// (mpRegen), MP at the start (mana) and MP on triggers.
export const MANA_PER_ATTACK = 15;
export const MANA_PER_HIT    = 5;
