// Rift Arena saves: its own localStorage keys, apart from the main game's run and settings.
import { serialize, deserialize } from './state.js';
import { DEFAULT_FIGHT_SPEED } from './data/economy.js';

const RUN_KEY   = 'riftbreakers_autobattler_run';
const STATS_KEY = 'riftbreakers_autobattler_stats';
const SPEED_KEY = 'riftbreakers_autobattler_speed';

const store = () => globalThis.localStorage ?? null;

export function saveRun(state) {
    try { store()?.setItem(RUN_KEY, serialize(state)); } catch { /* storage full or blocked */ }
}

export function loadRun() {
    try {
        const text = store()?.getItem(RUN_KEY);
        const s = text ? deserialize(text) : null;
        return s && s.phase !== 'over' ? s : null;
    } catch { return null; }
}

export function clearRun() {
    try { store()?.removeItem(RUN_KEY); } catch { /* ignore */ }
}

export function loadStats() {
    try { return { runs: 0, wins: 0, bestTrophies: 0, ...JSON.parse(store()?.getItem(STATS_KEY) ?? '{}') }; }
    catch { return { runs: 0, wins: 0, bestTrophies: 0 }; }
}

/** Records a finished run; returns the updated stats. */
export function recordRun(state) {
    const st = loadStats();
    st.runs += 1;
    if (state.trophies >= 10) st.wins += 1;
    st.bestTrophies = Math.max(st.bestTrophies, state.trophies);
    try { store()?.setItem(STATS_KEY, JSON.stringify(st)); } catch { /* ignore */ }
    return st;
}

export function loadSpeed() {
    const v = Number(store()?.getItem(SPEED_KEY));
    return [1, 2, 4].includes(v) ? v : DEFAULT_FIGHT_SPEED;
}

export function saveSpeed(v) {
    try { store()?.setItem(SPEED_KEY, String(v)); } catch { /* ignore */ }
}
