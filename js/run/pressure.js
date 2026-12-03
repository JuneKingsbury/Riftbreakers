// Rift Pressure: the run's difficulty settings, chosen on the New Run screen (Hades-style heat).
// Each slider and checkbox adds pressure points, and the run's score and renown grow by 10%
// per point (heatMultiplier). They replace the old fixed Rift Tiers I-VI: every effect a tier
// had is a level of one control here, and an old run's tier converts to the same settings
// (pressureFromTier), so a Tier VI run is still worth x3.
//
// How much a profile may pick grows with its wins (profile.stats.maxHeat, see recordRun):
// none before the first win, then up to HEAT_STEP more than the highest it has won at.
//
// Challenge rules (profile CHALLENGES) a profile has won can be switched on in `rules` for
// fun. They add no points.
//
// Pure data and arithmetic: run-state.js asks these functions what a setting does.

// Each slider: its levels' effects (index 0 is off) and the points each level is worth.
// `points` is cumulative: level 2 of Enemy Strength is worth 6 in all.
export const SLIDERS = {
    enemy: {
        name: 'Enemy Strength',
        levels: ['Off', '+8 HP, +1 to all stats', '+16 HP, +2 ATK and MAT, +1 DEF and MDF', '+24 HP, +3 ATK and MAT, +2 DEF and MDF'],
        points: [0, 3, 6, 9],
        desc: 'Every enemy is tougher.',
    },
    elite: {
        name: 'Elite Strength',
        levels: ['Off', 'Elites: +10 HP, +2 ATK and MAT', '…and they bring one more ally', '…and their leader has one more affix'],
        points: [0, 2, 4, 7],
        desc: 'Elite fights hit harder and bring more help.',
    },
    boss: {
        name: 'Boss Strength',
        levels: ['Off', 'Bosses: +10 HP, +2 ATK and MAT', '…and they bring one more ally'],
        points: [0, 2, 4],
        desc: 'Bosses are tougher and better guarded.',
    },
    prices: {
        name: 'Rift Tax',
        levels: ['Off', 'Shop prices +25%', 'Shop prices +50%'],
        points: [0, 1, 2],
        desc: 'Shops charge more.',
    },
    lean: {
        name: 'Lean Rewards',
        levels: ['Off', 'Battle gold -30%, one fewer item to choose from', 'Battle gold -50%, one fewer item to choose from'],
        points: [0, 2, 3],
        desc: 'Battles pay less.',
    },
    recruits: {
        name: 'Recruits',
        // Shown high to low: 3 is the default and worth nothing.
        levels: ['3 recruit stops', '2 recruit stops', '1 recruit stop', 'No recruits'],
        points: [0, 1, 2, 3],
        desc: 'Fewer chances to grow the party on the road.',
    },
};

export const CHECKBOXES = {
    noUpgrades: { name: 'No Bought Upgrades', points: 3, desc: 'Run perks bought with renown don\'t apply (classes you own still do).' },
    random:     { name: 'Random Mode', points: 2, desc: 'Your starting classes are rolled for you, and each recruit stop offers one rolled recruit you can take or turn away.' },
};

// Most points a profile may pick past the highest it has won at; the first win opens this much.
export const HEAT_STEP = 4;

// Score and renown grow this much per point.
export const HEAT_PER_POINT = 0.1;

export const MAX_HEAT = Object.values(SLIDERS).reduce((s, d) => s + d.points[d.points.length - 1], 0)
    + Object.values(CHECKBOXES).reduce((s, c) => s + c.points, 0);

/** No pressure at all: the run as it plays by default. */
export function defaultPressure() {
    return { enemy: 0, elite: 0, boss: 0, prices: 0, lean: 0, recruits: 0, noUpgrades: false, random: false, rules: [] };
}

/**
 * Settings from anything (a save, a run code, the New Run screen): each slider a whole level
 * in range, the checkboxes true or false, rules only those in `knownRules`. Never throws.
 */
export function sanitizePressure(p, knownRules = null) {
    const out = defaultPressure();
    if (!p || typeof p !== 'object') return out;
    for (const [k, d] of Object.entries(SLIDERS)) {
        const v = Math.floor(Number(p[k]));
        out[k] = Number.isFinite(v) ? Math.max(0, Math.min(d.points.length - 1, v)) : 0;
    }
    for (const k of Object.keys(CHECKBOXES)) out[k] = p[k] === true;
    if (Array.isArray(p.rules)) out.rules = [...new Set(p.rules.filter(r => typeof r === 'string' && (!knownRules || knownRules.includes(r))))];
    return out;
}

/** Total pressure points of a setting. Rules add none. */
export function pressureHeat(p) {
    let heat = 0;
    for (const [k, d] of Object.entries(SLIDERS)) heat += d.points[p?.[k] ?? 0] ?? 0;
    for (const [k, c] of Object.entries(CHECKBOXES)) if (p?.[k]) heat += c.points;
    return heat;
}

/** Score and renown multiplier for `heat` points: 1 + 10% per point. */
export function heatMultiplier(heat = 0) {
    const h = Math.max(0, Math.min(MAX_HEAT, Math.floor(heat) || 0));
    return Math.round((1 + h * HEAT_PER_POINT) * 100) / 100;
}

/**
 * The settings an old Rift Tier (0-6) stood for: each tier kept the ones below it and added a
 * twist (I tougher elites and bosses, II shop tax, III lean rewards, IV every enemy tougher and
 * an extra boss ally, V every enemy tougher again and an extra elite ally, VI an extra affix).
 */
export function pressureFromTier(tier = 0) {
    const t = Math.max(0, Math.min(6, Math.floor(tier) || 0));
    const p = defaultPressure();
    if (t >= 1) { p.elite = 1; p.boss = 1; }
    if (t >= 2) p.prices = 1;
    if (t >= 3) p.lean = 1;
    if (t >= 4) { p.enemy = 1; p.boss = 2; }
    if (t >= 5) { p.enemy = 2; p.elite = 2; }
    if (t >= 6) p.elite = 3;
    return p;
}

/** The most points a profile may pick, for one whose highest old Rift Tier was `tier`. */
export function heatCapFromTier(tier = 0) {
    return tier > 0 ? Math.max(HEAT_STEP, pressureHeat(pressureFromTier(tier))) : 0;
}

/** The new cap after winning at `heat` points, from `cap`. */
export function heatCapAfterWin(cap = 0, heat = 0) {
    return Math.min(MAX_HEAT, Math.max(cap, heat + HEAT_STEP));
}

// ---- What the settings do (asked by run-state.js) ----

const ENEMY_STEPS = [
    null,
    { maxHp: 8, atk: 1, def: 1, mat: 1, mdf: 1 },
    { maxHp: 8, atk: 1, mat: 1 },
    { maxHp: 8, atk: 1, def: 1, mat: 1, mdf: 1 },
];
const TOUGH = { maxHp: 10, atk: 2, mat: 2 };

function addMods(into, mods) {
    for (const [k, v] of Object.entries(mods || {})) into[k] = (into[k] || 0) + v;
}

/** Extra enemy stats for a fight of `kind` ('normal' | 'elite' | 'boss'), or null. */
export function enemyMods(p, kind) {
    const out = {};
    for (let l = 1; l <= (p?.enemy ?? 0); l++) addMods(out, ENEMY_STEPS[l]);
    if (kind === 'elite' && (p?.elite ?? 0) >= 1) addMods(out, TOUGH);
    if (kind === 'boss' && (p?.boss ?? 0) >= 1) addMods(out, TOUGH);
    return Object.keys(out).length ? out : null;
}

/** Whether a fight of `kind` brings one more ally. */
export function extraAlly(p, kind) {
    return (kind === 'elite' && (p?.elite ?? 0) >= 2) || (kind === 'boss' && (p?.boss ?? 0) >= 2);
}

/** Extra affixes on an elite leader. */
export function extraAffixes(p) {
    return (p?.elite ?? 0) >= 3 ? 1 : 0;
}

/** Shop price increase, as a fraction. */
export function shopTax(p) {
    return [0, 0.25, 0.5][p?.prices ?? 0] ?? 0;
}

/** Battle gold multiplier. */
export function goldMult(p) {
    return [1, 0.7, 0.5][p?.lean ?? 0] ?? 1;
}

/** Item choices taken off each battle reward. */
export function rewardChoicePenalty(p) {
    return (p?.lean ?? 0) >= 1 ? 1 : 0;
}

/** How many acts have a recruit stop (from the first): 3 by default. */
export function recruitStops(p) {
    return 3 - (p?.recruits ?? 0);
}

/** Short lines naming every active setting, for the run screen and Feats. */
export function pressureLines(p) {
    const lines = [];
    for (const [k, d] of Object.entries(SLIDERS)) if (p?.[k]) lines.push(`${d.name}: ${d.levels[p[k]]}`);
    for (const [k, c] of Object.entries(CHECKBOXES)) if (p?.[k]) lines.push(c.name);
    return lines;
}
