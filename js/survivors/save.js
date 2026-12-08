// Rift Horde saves: its own localStorage keys, apart from the main game's run and profile.
// There is no save in the middle of a stage; leaving one ends it.
import { META_UPGRADES, upgradeCost } from './data/meta.js';
import { HEROES } from './data/heroes.js';
import { SURVIVOR_REALMS } from './data/realms.js';

const META_KEY = 'riftbreakers_survivors_meta';
const STATS_KEY = 'riftbreakers_survivors_stats';
const OPTIONS_KEY = 'riftbreakers_survivors_options';

const store = () => globalThis.localStorage ?? null;

function defaultMeta() {
    return {
        gold: 0, spent: 0, upgrades: {},
        heroes: Object.keys(HEROES).filter(k => HEROES[k].free),
        realms: [SURVIVOR_REALMS[0]],
        cleared: {},          // realmId -> [classKey]
        best: {},             // realmId -> longest time survived, seconds
        discovered: [],       // evolution ids seen in any run (the collection)
    };
}

export function loadMeta() {
    try {
        const m = { ...defaultMeta(), ...JSON.parse(store()?.getItem(META_KEY) ?? '{}') };
        // New free heroes and the first realm are always open.
        for (const k of defaultMeta().heroes) if (!m.heroes.includes(k)) m.heroes.push(k);
        if (!m.realms.includes(SURVIVOR_REALMS[0])) m.realms.unshift(SURVIVOR_REALMS[0]);
        return m;
    } catch { return defaultMeta(); }
}

export function saveMeta(m) {
    try { store()?.setItem(META_KEY, JSON.stringify(m)); } catch { /* storage full or blocked */ }
}

export function loadStats() {
    const base = { runs: 0, clears: 0, kills: 0, bestLevel: 0, goldEarned: 0 };
    try { return { ...base, ...JSON.parse(store()?.getItem(STATS_KEY) ?? '{}') }; }
    catch { return base; }
}

/**
 * Banks a finished stage (world.result): its gold, a clear (which opens the next realm), the
 * best time, newly seen evolutions and lifetime stats. Returns { meta, stats, unlocked (a stage
 * id or null), firstClear (this hero's first clear of this stage), discovered (new evolution ids) }.
 */
export function recordRun(result) {
    const m = loadMeta();
    m.gold += result.gold;
    m.best[result.realmId] = Math.max(m.best[result.realmId] ?? 0, Math.floor(result.time));
    const discovered = (result.evolved ?? []).filter(id => !m.discovered.includes(id));
    m.discovered.push(...discovered);
    let unlocked = null, firstClear = false;
    if (result.cleared) {
        const list = m.cleared[result.realmId] ?? (m.cleared[result.realmId] = []);
        if (!list.includes(result.classKey)) { list.push(result.classKey); firstClear = true; }
        const next = SURVIVOR_REALMS[SURVIVOR_REALMS.indexOf(result.realmId) + 1];
        if (next && !m.realms.includes(next)) { m.realms.push(next); unlocked = next; }
    }
    saveMeta(m);
    const st = loadStats();
    st.runs += 1;
    if (result.cleared) st.clears += 1;
    st.kills += result.kills;
    st.bestLevel = Math.max(st.bestLevel, result.level);
    st.goldEarned += result.gold;
    try { store()?.setItem(STATS_KEY, JSON.stringify(st)); } catch { /* ignore */ }
    return { meta: m, stats: st, unlocked, firstClear, discovered };
}

/** Buys the next rank of a shop upgrade. Returns the new meta, or null if it can't. */
export function buyUpgrade(id) {
    const m = loadMeta();
    const def = META_UPGRADES[id];
    if (!def || (m.upgrades[id] ?? 0) >= def.max) return null;
    const cost = upgradeCost(id, m.upgrades);
    if (m.gold < cost) return null;
    m.gold -= cost;
    m.spent += cost;
    m.upgrades[id] = (m.upgrades[id] ?? 0) + 1;
    saveMeta(m);
    return m;
}

/** Buys a hero (data/heroes.js `cost`). Returns the new meta, or null if it can't. */
export function buyHero(id) {
    const m = loadMeta();
    const h = HEROES[id];
    if (!h || m.heroes.includes(id) || !(h.cost > 0) || m.gold < h.cost) return null;
    m.gold -= h.cost;
    m.heroes.push(id);
    saveMeta(m);
    return m;
}

/** Sells back every upgrade for all the gold spent on them (heroes stay bought). */
export function refundUpgrades() {
    const m = loadMeta();
    m.gold += m.spent;
    m.spent = 0;
    m.upgrades = {};
    saveMeta(m);
    return m;
}

// ---- Options --------------------------------------------------------------------------------

/** Player options: { stickFollow (the touch joystick trails the finger; off by default),
 *  speed (game speed, 1 or 2) }. */
export function loadOptions() {
    const base = { stickFollow: false, speed: 1 };
    try { return { ...base, ...JSON.parse(store()?.getItem(OPTIONS_KEY) ?? '{}') }; }
    catch { return base; }
}

export function saveOption(key, value) {
    const o = loadOptions();
    o[key] = value;
    try { store()?.setItem(OPTIONS_KEY, JSON.stringify(o)); } catch { /* ignore */ }
    return o;
}
