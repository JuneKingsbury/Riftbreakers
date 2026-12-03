// Meta progression between runs: renown earned at the end of each run buys
// permanent unlocks. Stored in localStorage, separate from the run save. A saved profile is
// cleaned up on load (sanitizeProfile), so damaged or hand-edited data can't break the game.
// Settings can export it, with the run in progress, to a file or code (save-transfer.js).

import { EQUIPMENT, EQUIP_FIELDS, baseItemKey, enchantLevel } from '../tactical/data/equipment.js';
import { JOB_DATA } from '../content/jobs.js';
import { REALMS } from './data/realms.js';
import { BACKDROPS } from './data/backdrops.js';
import { notifySaved } from './save-events.js';
import { isDailyDate, TIER_HEAT } from './leaderboard-rules.js';
import { MAX_HEAT, HEAT_STEP, heatMultiplier, heatCapFromTier, heatCapAfterWin } from './pressure.js';

export const PROFILE_KEY = 'riftbreak.profile.v1';

// Feats: how many finished runs the profile remembers, won or lost: the best by score
// (score.js), highest first. These are the player's high scores.
export const BEST_RUNS = 10;

// Every boss fight in the game (each realm fields two), for the bestiary.
export const BOSS_IDS = [...new Set(Object.values(REALMS).flatMap(r => r.bosses || []))];

// Starting classes come from each class's `unlock` (js/content/classes/): 'base' classes are
// open from the start, in `order` (a run with no picks starts with them); 'renown' classes are
// bought in Unlocks, listed in `order`.
const classesUnlockedBy = (type) => Object.keys(JOB_DATA).filter(j => JOB_DATA[j].unlock?.type === type)
    .sort((a, b) => JOB_DATA[a].unlock.order - JOB_DATA[b].unlock.order);
const className = (job) => job.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

export const BASE_JOBS = classesUnlockedBy('base');

// Starting classes all cost the same, and each one bought makes the next dearer: the price
// is CLASS_COSTS[classes already owned]. Any order works; the last class is a long-term goal.
export const CLASS_COSTS = [40, 65, 95, 130, 170, 215, 265];

// cost: renown, for everything but the classes (CLASS_COSTS). Perks are priced by how much
// they change a run, and don't depend on what else is owned.
// requires: another unlock that must be bought first.
export const UNLOCKS = {
    ...Object.fromEntries(classesUnlockedBy('renown').map(job => [`job_${job}`,
        { name: className(job), job, desc: `Unlocks the ${className(job)} as a starting class.` }])),
    purse_1:         { name: 'Coin Purse', cost: 40, desc: 'Start each run with 50 more gold.' },
    purse_2:         { name: 'Heavy Purse', cost: 100, requires: 'purse_1', desc: 'Start each run with another 50 gold.' },
    veterans:        { name: 'Veterans', cost: 120, desc: 'Your starting party begins at level 2, with one more skill point to spend.' },
    heirloom:        { name: 'Heirloom', cost: 130, desc: 'Start each run by choosing one of three common relics.' },
    drillmaster:     { name: 'Master Trainer', cost: 80, desc: 'Training gives 50% more XP, and transmuting also gives everyone 25 XP.' },
    recruiter:       { name: 'Recruiter', cost: 70, desc: 'Recruit nodes offer four candidates instead of three.' },
    fine_wares:      { name: 'Fine Wares', cost: 90, desc: 'Shops stock one more item and carry uncommon gear more often.' },
    relic_lore:      { name: 'Relic Lore', cost: 140, desc: 'Elites can drop rare relics.' },
    second_wind:     { name: 'Second Wind', cost: 120, desc: 'Everyone in the party gains 50 XP when a new act begins.' },
    travelers_pack:  { name: "Traveler's Pack", cost: 60, desc: 'Start each run with a common pair of boots and a common trinket in the bag.' },
    masterwork:      { name: 'Masterwork', cost: 100, desc: 'Items you find come already enchanted twice as often.' },
    haggler:         { name: 'Haggler', cost: 80, desc: 'Each shop restocks its wares once for free.' },
    relic_codex:     { name: 'Relic Codex', cost: 160, requires: 'heirloom', desc: 'Your starting relic choice also offers an uncommon relic.' },
    scouts_report:   { name: "Scout's Report", cost: 35, desc: 'Each act opens with word of the boss waiting at its end.' },
    tacticians_codex: { name: "Tactician's Codex", cost: 50, desc: 'Tactics hold 8 more rules, and you can save a template to load onto any character.' },
    // Title screen backdrops (data/backdrops.js). The free ones need no unlock.
    ...Object.fromEntries(Object.entries(BACKDROPS).filter(([, b]) => b.cost > 0)
        .map(([id, b]) => [`backdrop_${id}`, { name: `Backdrop: ${b.name}`, cost: b.cost, backdrop: id, desc: 'A new tile for the title screen. Pick it in Settings > Graphics.' }])),
};

export function defaultStorage() {
    try { return globalThis.localStorage ?? null; } catch { return null; }
}

export function newProfile() {
    // stats.maxHeat: the most Rift Pressure points the profile may pick (pressure.js).
    return {
        renown: 0, unlocked: [], stats: { runs: 0, wins: 0, bestAct: 0, bestFloor: 0, maxHeat: 0, bestDepth: 0 },
        items: [],        // every item ever obtained, by base key (an enchanted find counts as its item)
        bestRuns: [],     // summaries of the best finished runs, won or lost, highest score first (see runSummary)
        bossKills: {},    // boss fight id → times defeated, across all runs
        rewards: [],      // collection rewards earned (COLLECTION_REWARDS ids)
        challenges: {},   // challenge id → { wins, first: the first winning run (see runSummary) }
    };
}

// A whole number at least 0, or the fallback.
const count = (v, fallback = 0) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : fallback);

/**
 * A valid profile from anything (parsed save data, possibly damaged or edited): known
 * unlocks only, each once; renown and stats as whole numbers at least 0. Unknown fields are
 * dropped. Never throws.
 */
export function sanitizeProfile(data) {
    const p = newProfile();
    if (!data || typeof data !== 'object') return p;
    p.renown = count(data.renown);
    if (Array.isArray(data.unlocked)) {
        p.unlocked = [...new Set(data.unlocked.filter(k => typeof k === 'string' && Object.hasOwn(UNLOCKS, k)))];
    }
    const stats = data.stats && typeof data.stats === 'object' ? data.stats : {};
    for (const key of Object.keys(p.stats)) p.stats[key] = count(stats[key]);
    p.stats.wins = Math.min(p.stats.wins, p.stats.runs);
    // Profiles from before Rift Pressure kept the highest Rift Tier they could pick instead: they
    // may pick as many points as it stood for. Any past win opens the first step.
    p.stats.maxHeat = Math.min(MAX_HEAT, Math.max(p.stats.maxHeat, heatCapFromTier(count(stats.riftTier)),
        p.stats.wins > 0 ? HEAT_STEP : 0));
    if (Array.isArray(data.rewards)) p.rewards = [...new Set(data.rewards.filter(r => Object.hasOwn(COLLECTION_REWARDS, r)))];
    if (Array.isArray(data.items)) p.items = [...new Set(data.items.filter(isBaseItem))];
    // Profiles from before high scores kept only their wins (bestWins), and profiles from before
    // scoring their latest wins (recentWins, which count with score 0). Both come in as wins.
    const asWins = (list) => list.map(w => (w && typeof w === 'object' ? { ...w, won: true } : w));
    const runs = Array.isArray(data.bestRuns) ? data.bestRuns
        : Array.isArray(data.bestWins) ? asWins(data.bestWins)
            : Array.isArray(data.recentWins) ? asWins(data.recentWins) : [];
    p.bestRuns = rankRuns(runs.map(sanitizeRun).filter(Boolean));
    if (data.challenges && typeof data.challenges === 'object') {
        for (const id of Object.keys(CHALLENGES)) {
            const c = data.challenges[id];
            const first = c && typeof c === 'object' ? sanitizeRun(c.first) : null;
            if (first) p.challenges[id] = { wins: Math.max(1, count(c.wins)), first: { ...first, won: true, challenge: id } };
        }
    }
    if (data.bossKills && typeof data.bossKills === 'object') {
        for (const id of BOSS_IDS) if (Object.hasOwn(data.bossKills, id) && count(data.bossKills[id]) > 0) p.bossKills[id] = count(data.bossKills[id]);
    }
    return p;
}

/**
 * Counts the bosses the run has beaten since it was last noted (run.bossesDefeated, with
 * run.bossesNoted marking how many are already counted). Returns true if any were new.
 */
export function noteBosses(profile, run) {
    const list = Array.isArray(run.bossesDefeated) ? run.bossesDefeated : [];
    const from = Math.min(run.bossesNoted ?? 0, list.length);
    for (const id of list.slice(from)) if (BOSS_IDS.includes(id)) profile.bossKills[id] = (profile.bossKills[id] || 0) + 1;
    run.bossesNoted = list.length;
    return list.length > from;
}

const isBaseItem = (k) => typeof k === 'string' && Object.hasOwn(EQUIPMENT, k) && enchantLevel(k) === 0;
const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const isJob = (j) => typeof j === 'string' && Object.hasOwn(JOB_DATA, j);

// One remembered member: enough to show their name, class and portrait.
function sanitizeRunMember(m) {
    if (!m || typeof m !== 'object' || !isJob(m.job)) return null;
    const a = m.appearance && typeof m.appearance === 'object' ? m.appearance : {};
    const appearance = {};
    for (const k of ['race', 'nameColor']) if (typeof a[k] === 'string') appearance[k] = text(a[k], 20);
    for (const k of ['bodyVariant', 'hairVariant', 'shirtVariant']) if (Number.isInteger(a[k])) appearance[k] = a[k];
    for (const f of EQUIP_FIELDS) appearance[f] = typeof a[f] === 'string' && EQUIPMENT[a[f]] ? a[f] : null;
    return { name: text(m.name, 24) || 'Unknown', job: m.job, origin: isJob(m.origin) ? m.origin : null, level: count(m.level, 1) || 1, appearance };
}

// The most realms a remembered run lists (one per act; leaderboard entries allow 5 too).
const MAX_RUN_REALMS = 5;

function sanitizeRun(w) {
    if (!w || typeof w !== 'object') return null;
    const party = (Array.isArray(w.party) ? w.party : []).map(sanitizeRunMember).filter(Boolean).slice(0, 6);
    if (!party.length) return null;
    const realms = (Array.isArray(w.realms) ? w.realms : []).filter(r => typeof r === 'string' && Object.hasOwn(REALMS, r)).slice(0, MAX_RUN_REALMS);
    return {
        date: text(w.date, 40),
        party,
        // The realms the run reached, in act order.
        realms,
        won: w.won === true,
        // The act the run ended in (for a win, its last act).
        act: Math.min(MAX_RUN_REALMS, count(w.act)) || Math.max(1, realms.length),
        floors: count(w.floors), battles: count(w.battles), elites: count(w.elites), bosses: count(w.bosses),
        relics: count(w.relics), renown: count(w.renown),
        score: count(w.score),
        startPartySize: Math.min(3, count(w.startPartySize, 3)) || 3,
        // Rift Pressure points (runs from before it kept their Rift Tier).
        heat: Math.min(MAX_HEAT, w.heat != null ? count(w.heat) : TIER_HEAT[Math.min(6, count(w.tier))]),
        challenge: isChallenge(w.challenge) ? w.challenge : null,
        // The run code that replays it (run-code.js), and whether it was started from one.
        code: typeof w.code === 'string' && /^[A-Z0-9-]{1,120}$/.test(w.code) ? w.code : '',
        fromCode: w.fromCode === true,
        // The Eastern Time date of a daily run (daily.js), or null.
        daily: isDailyDate(w.daily) ? w.daily : null,
        // A per-run id, so the leaderboard takes each run once (see leaderboard.js).
        id: typeof w.id === 'string' && /^[a-z0-9-]{1,40}$/i.test(w.id) ? w.id : '',
        submitted: w.submitted === true,
    };
}

/** Runs ordered best first: highest score, then newest. At most BEST_RUNS. */
export function rankRuns(runs) {
    return [...runs].sort((a, b) => (b.score - a.score) || String(b.date).localeCompare(String(a.date))).slice(0, BEST_RUNS);
}

/** What a finished run, won or lost, is remembered by in Feats. */
export function runSummary(run, renown, now = new Date()) {
    return sanitizeRun({
        date: now.toISOString(),
        party: run.party.map(m => ({ name: m.name, job: m.job, origin: m.origin, level: m.level, appearance: m.appearance })),
        // Only the acts it reached: a lost run doesn't name the realms it never saw.
        realms: run.realms.slice(0, run.act),
        // An endless run sealed the final rift before going deeper, so it is a win however it ends.
        won: runWon(run),
        act: run.act,
        ...run.stats,
        relics: run.relics.length,
        renown,
        score: run.score || 0,
        startPartySize: run.startPartySize ?? 3,
        heat: run.heat ?? 0,
        challenge: run.options?.challenge ?? null,
        code: run.code ?? '',
        fromCode: run.options?.fromCode === true,
        daily: run.options?.daily ?? null,
        id: `${(run.seed >>> 0).toString(36)}-${now.getTime().toString(36)}`,
    });
}

/**
 * Adds every item the run's party has (in the bag or worn) to the profile's found items.
 * Returns true if anything was new.
 */
export function noteItems(profile, run) {
    const seen = new Set(profile.items);
    const before = seen.size;
    for (const k of Object.keys(run.inventory || {})) if (run.inventory[k] > 0) seen.add(baseItemKey(k));
    for (const m of run.party || []) for (const f of EQUIP_FIELDS) if (m.appearance?.[f]) seen.add(baseItemKey(m.appearance[f]));
    profile.items = [...seen].filter(isBaseItem);
    return profile.items.length > before;
}

export function loadProfile(storage = defaultStorage()) {
    try {
        const raw = storage?.getItem(PROFILE_KEY);
        return raw ? sanitizeProfile(JSON.parse(raw)) : newProfile();
    } catch {
        return newProfile();
    }
}

export function saveProfile(profile, storage = defaultStorage()) {
    try {
        storage?.setItem(PROFILE_KEY, JSON.stringify(sanitizeProfile(profile)));
        if (storage) notifySaved();
        return !!storage;
    } catch { return false; }
}

export function hasUnlock(profile, key) {
    return !!profile?.unlocked?.includes(key);
}

/**
 * What an unlock costs this profile now, in renown: a class by how many classes it already
 * owns (CLASS_COSTS, the last price holding if more classes are ever added), anything else
 * its own cost. Null for an unknown key.
 */
export function unlockCost(profile, key) {
    const u = UNLOCKS[key];
    if (!u) return null;
    if (!u.job) return u.cost;
    const owned = (profile?.unlocked || []).filter(k => UNLOCKS[k]?.job).length;
    return CLASS_COSTS[Math.min(owned, CLASS_COSTS.length - 1)];
}

export function canBuyUnlock(profile, key) {
    const u = UNLOCKS[key];
    if (!u || hasUnlock(profile, key)) return false;
    if (u.requires && !hasUnlock(profile, u.requires)) return false;
    return profile.renown >= unlockCost(profile, key);
}

export function buyUnlock(profile, key) {
    if (!canBuyUnlock(profile, key)) return false;
    profile.renown -= unlockCost(profile, key);
    profile.unlocked.push(key);
    return true;
}

// Starting roles the profile has unlocked. (Recruits met during a run can be any role.)
export function unlockedJobs(profile) {
    const jobs = [...BASE_JOBS];
    for (const key of profile?.unlocked || []) if (UNLOCKS[key]?.job) jobs.push(UNLOCKS[key].job);
    return jobs;
}

// Challenge runs: starting with fewer than three members earns extra renown.
export const SMALL_PARTY_RENOWN = { 1: 0.5, 2: 0.25 };

/** The renown multiplier for a run: its Rift Pressure (pressure.js) and its starting party size. */
export function renownMultiplier(heat = 0, startPartySize = 3) {
    return Math.round((heatMultiplier(heat) + (SMALL_PARTY_RENOWN[startPartySize] ?? 0)) * 100) / 100;
}

// ---- Challenge runs (Feats > Challenges) ----
// A challenge run plays by one fixed rule, with no Rift Pressure (Random Mode aside: it adds
// no strength). It earns renown as usual but can't go on the online leaderboard (its entries
// don't say which challenge a run took). Winning one checks it off in Feats with the winning
// team, adds its reward item to the loot pool for every run after, and lets its rule be
// switched on for fun in any run (pressure.js `rules`, worth no points).
//
// partySize: exactly how many heroes start. noRecruits: the run meets no recruits.
// reward: a featOnly item. Switched on for fun, a rule keeps both (start.js, RunState).
// Append new challenges at the end.
export const CHALLENGES = {
    no_gold:       { name: 'Empty Purse', reward: 'paupers_band', desc: 'No gold all run: you start with none, nothing pays any, and there are no shops.' },
    no_promotions: { name: 'Humble Origins', reward: 'apprentice_token', desc: 'No class promotions: everyone stays in their Tier 1 class.' },
    one_choice:    { name: 'Take It or Leave It', reward: 'gamblers_die', desc: 'Every battle reward offers one item, and bosses offer one relic, instead of a choice.' },
    lone_wolf:     { name: 'Lone Wolf', reward: 'lone_wolf_fang', partySize: 1, noRecruits: true, desc: 'One hero, start to finish: you set out alone and meet no recruits on the road.' },
    no_rest:       { name: 'No Rest for the Weary', reward: 'tireless_treads', desc: 'No rest sites: the floor before each boss is one more fight instead.' },
    gauntlet:      { name: 'The Gauntlet', reward: 'champions_sigil', desc: 'Elite fights come up three times as often.' },
    three_musketeers: { name: 'The Three Musketeers', reward: 'musketeers_sash', partySize: 3, noRecruits: true, desc: 'All for one: you set out with exactly three heroes, and no one else joins on the road.' },
};

/** Challenges the profile has won: their rules may be switched on in any run. */
export function wonChallenges(profile) {
    return Object.keys(CHALLENGES).filter(id => profile?.challenges?.[id]);
}

const isChallenge = (c) => typeof c === 'string' && Object.hasOwn(CHALLENGES, c);

// ---- Collection rewards (Feats) ----
// Finding a share of every item earns a reward, once: renown at 33%, and at 66% the Collector's
// Loupe, a trinket that can only be found once it is earned.
export const COLLECTION_REWARDS = {
    collect_33: { at: 33, renown: 50, label: '+50 renown' },
    collect_66: { at: 66, item: 'jewelers_loupe', label: "Collector's Loupe" },
};

/** The share of all items found, as a whole percent (rounded down). */
export function collectionPercent(profile) {
    const total = Object.keys(EQUIPMENT).length;
    return total ? Math.floor((profile.items.length / total) * 100) : 0;
}

/**
 * Grants any collection reward the profile has newly reached. Returns those rewards
 * ([{ id, label }]) so the game can announce them.
 */
export function claimCollectionRewards(profile) {
    const pct = collectionPercent(profile);
    const out = [];
    for (const [id, r] of Object.entries(COLLECTION_REWARDS)) {
        if (pct < r.at || profile.rewards.includes(id)) continue;
        profile.rewards.push(id);
        if (r.renown) profile.renown += r.renown;
        out.push({ id, label: r.label });
    }
    return out;
}

// Run options implied by a profile's unlocks (see RunState). With noUpgrades (Rift Pressure),
// only the classes owned and the items earned from Feats carry over: no bought run perks.
export function runOptions(profile, { noUpgrades = false } = {}) {
    if (noUpgrades) {
        const own = runOptions(profile);
        return { ...runOptions(null), jobs: own.jobs, featItems: own.featItems };
    }
    const has = (k) => hasUnlock(profile, k);
    return {
        jobs:          unlockedJobs(profile),
        startGold:     100 + (has('purse_1') ? 50 : 0) + (has('purse_2') ? 50 : 0),
        startLevel:    has('veterans') ? 2 : 1,
        heirloom:      has('heirloom'),
        enchantXp:     has('drillmaster') ? 25 : 0,
        drillXp:       has('drillmaster') ? 60 : 40,   // Train at rest sites (saved runs keep this name)
        recruitChoices: has('recruiter') ? 4 : 3,
        fineWares:     has('fine_wares'),
        relicLore:     has('relic_lore'),
        secondWind:    has('second_wind'),
        travelersPack: has('travelers_pack'),
        masterwork:    has('masterwork'),
        haggler:       has('haggler'),
        relicCodex:    has('relic_codex'),
        scoutsReport:  has('scouts_report'),
        tacticsCodex:  has('tacticians_codex'),
        // Items that can only be found once earned: by a collection reward or a won challenge.
        featItems:     [
            ...Object.entries(COLLECTION_REWARDS).filter(([id, r]) => r.item && profile?.rewards?.includes(id)).map(([, r]) => r.item),
            ...wonChallenges(profile).map(id => CHALLENGES[id].reward),
        ],
        // The bought perks above, for the run code (run-code.js).
        perks:         Object.keys(UNLOCKS).filter(k => has(k) && !UNLOCKS[k].job && !UNLOCKS[k].backdrop),
        pressure:      null,   // set on the New Run screen (pressure.js); null is none
        challenge:     null,   // set when started from Feats > Challenges (CHALLENGES)
    };
}

// Renown a finished run earns: floors climbed, elites and bosses beaten, and a victory bonus.
export function renownFor(stats, won) {
    return (stats.floors || 0) + 3 * (stats.elites || 0) + 10 * (stats.bosses || 0) + (won ? 25 : 0);
}

/** Whether a run counts as won: it sealed the final rift (an endless run did, then went on). */
export function runWon(run) {
    return run.status === 'won' || run.sealedRift === true;
}

/**
 * An endless run has ended. It was recorded (recordRun) when it sealed the final rift, so its
 * score, renown and high score stay what they were then: endless play is just for fun. Only
 * the depth it reached is kept, as profile.stats.bestDepth.
 */
export function noteEndlessDepth(profile, run) {
    if (run.endless) profile.stats.bestDepth = Math.max(profile.stats.bestDepth, run.endless.depth);
}

// Records a finished run in the profile. Returns the renown earned. A run started from someone's
// run code (run-code.js) is just for fun: it may use classes and perks the profile doesn't own,
// so it counts for nothing (no renown, stats, high score or unlocks).
export function recordRun(profile, run, now = new Date()) {
    if (run.options?.fromCode) return 0;
    const won = runWon(run);
    const heat = run.heat ?? 0;
    const earned = Math.round(renownFor(run.stats, won) * renownMultiplier(heat, run.startPartySize ?? 3));
    profile.renown += earned;
    profile.stats.runs += 1;
    if (won) profile.stats.wins += 1;
    // A win opens more Rift Pressure: up to HEAT_STEP past what it was won at. (Challenge runs
    // play without it, so they open only the first step.)
    if (won) profile.stats.maxHeat = heatCapAfterWin(profile.stats.maxHeat ?? 0, run.options?.challenge ? 0 : heat);
    profile.stats.bestAct = Math.max(profile.stats.bestAct, run.act);
    profile.stats.bestFloor = Math.max(profile.stats.bestFloor, run.stats.floors || 0);
    noteItems(profile, run);
    noteBosses(profile, run);
    // Every run that won a battle is a candidate high score, whether it was won, lost or abandoned.
    // (Abandoning can't raise a score: points only come from winning battles.)
    const summary = runSummary(run, earned, now);
    if ((run.stats.battles || 0) > 0 && summary) {
        profile.bestRuns = rankRuns([summary, ...(profile.bestRuns || [])]);
    }
    // A won challenge is checked off, remembering the first team to win it.
    const challenge = run.options?.challenge;
    if (won && isChallenge(challenge) && summary) {
        profile.challenges ??= {};
        const c = profile.challenges[challenge];
        profile.challenges[challenge] = c ? { ...c, wins: c.wins + 1 } : { wins: 1, first: summary };
    }
    return earned;
}
