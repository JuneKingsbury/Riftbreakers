// Rift Horde tuning: the numbers a run is built on. Distances are world px (16 to a tile,
// the size of one skin sprite) and times are seconds of game time.

/** Fixed sim step, seconds. The scene steps the sim at this rate whatever the display does. */
export const STEP = 1 / 60;

/** When the realm's boss arrives, seconds. */
export const BOSS_AT = 15 * 60;

/** Most weapons and passives a hero can hold. */
export const MAX_WEAPONS = 6;
export const MAX_PASSIVES = 6;
export const WEAPON_MAX_LEVEL = 8;

/** Pool sizes: the most of each thing alive at once. */
export const CAPS = { enemies: 500, projectiles: 400, shots: 240, gems: 400, zones: 64 };

/** Most enemies the director keeps alive at once (the pool keeps a margin for bursts). */
export const MAX_ALIVE = 450;

/** XP needed to go from `level` to the next. */
export function xpToNext(level) {
    let need = 5 + 10 * (level - 1);
    if (level > 20) need += 6 * (level - 20);
    if (level > 40) need = Math.round(need * 1.5);
    return need;
}

/** The hero's pickup radius before passives, world px. */
export const BASE_MAGNET = 52;
/** Gems inside the pickup radius fly to the hero at this speed, world px/s. */
export const GEM_PULL_SPEED = 260;
/** XP gem tiers by value: the skin sprite each is drawn as, and its sparkle color. */
export const GEM_TIERS = [
    { min: 1, sprite: 'items:chaos_shard', color: '#8ef' },
    { min: 5, sprite: 'buildings:mana_crystal', color: '#e8f' },
    { min: 25, sprite: 'materials:abyss_sliver', color: '#f66' },
];
/** How the other pickups are drawn. */
export const PICKUP_SPRITES = { chest: 'buildings:ancient_chest', coin: 'items:hagglers_coin', potion: 'items:health_potion' };

/** Chance a normal enemy drops a coin or a potion as well as its gem. */
export const DROP_CHANCE = { coin: 0.02, potion: 0.005 };
/** What a potion heals, as a share of max HP. */
export const POTION_HEAL = 0.3;
/** Gold a chest adds to the run's purse, and the share of max HP it heals. */
export const CHEST_GOLD = 10;
export const CHEST_HEAL = 0.2;
/** Every hero slowly heals, HP a second (Recovery adds to it). */
export const BASE_REGEN = 0.15;

/** Seconds the hero can't be hurt again after a hit. */
export const HERO_IFRAMES = 0.45;
/** Chance of a critical hit (x2 damage) before Luck. */
export const BASE_CRIT = 0.05;

/** Gold a run pays out (before Greed). */
export function runGold({ time, kills, elites, cleared, realmIndex = 0 }) {
    return Math.floor(time / 6) + Math.floor(kills / 40) + elites * 15 + (cleared ? 150 + 50 * realmIndex : 0);
}

/** Each boss phase reached multiplies the time between its attacks by this. */
export const BOSS_ENRAGE = 0.82;

/** Second Wind (a shop upgrade): the share of max HP the hero rises with, seconds it can't be
 *  hurt after, and the reach of the blast that clears room around it. */
export const REVIVE_HEAL = 0.5;
export const REVIVE_IFRAMES = 2.5;
export const REVIVE_RADIUS = 110;
