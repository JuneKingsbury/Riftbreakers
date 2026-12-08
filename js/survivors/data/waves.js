// A Rift Horde stage's waves, built from Riftbreak's encounters (run/data/encounters.js), and
// the director's pacing curves.
import { ENCOUNTERS } from '../../run/data/encounters.js';
import { REALMS, CHAINS } from '../../run/data/realms.js';
import { enemyKind } from './enemy-kinds.js';
import { realmMult, realmIndex } from './realms.js';
import { BOSS_AT } from './economy.js';

/** The median opening creature's HP on the first stage, and its growth per later stage. */
export const OPENER_HP = 9;
export const OPENER_GROWTH = 0.12;

/** Ranged creatures are drawn this much less often than their fights field them. */
export const RANGED_WEIGHT = 0.35;

/** Elites arrive at these times, seconds. */
export const ELITE_TIMES = [180, 360, 540, 720];
/** A swarm (a ring of one creature closing in) comes this often, seconds. */
export const SWARM_EVERY = 150;

/** How many enemies the director keeps alive at time `t` (seconds), before the cap. */
export function targetAlive(t) {
    const m = t / 60;
    return Math.round(14 + 24 * m + 0.6 * m * m);
}

/** Enemies spawned per second at most at time `t`. */
export function spawnRate(t) {
    return 6 + (t / 60) * 5;
}

/** Enemy HP and contact damage growth over a stage. */
export function hpScale(t) {
    const m = t / 60;
    return 1 + 0.12 * m + 0.012 * m * m;
}
export function damageScale(t) {
    return 1 + 0.07 * (t / 60);
}

/**
 * Bosses with art of their own for each phase (the skin's boss_* sprites): the look at the
 * start, then after each phase threshold. The last entry carries on past the end.
 */
export const BOSS_ART = {
    boss_ancient_treant: ['boss_ancient_treant', 'boss_ancient_treant_enraged', 'boss_ancient_treant_heartwood'],
    boss_crystal_colossus: ['boss_crystal_colossus', 'boss_crystal_colossus_enraged', 'boss_crystal_colossus_shattered'],
    boss_arcane_construct: ['boss_arcane_construct', 'boss_arcane_construct_overcharged', 'boss_arcane_construct_meltdown'],
    boss_void_arbiter: ['boss_void_arbiter', 'boss_void_arbiter_enraged'],
    boss_oblivion_sovereign: ['boss_void_sovereign', 'boss_void_sovereign_unbound', 'boss_void_sovereign_true'],
    boss_high_king: ['boss_high_king', 'boss_high_king_enraged', 'boss_high_king_desperate'],
    boss_unraveler: ['boss_unraveler'],
};

/**
 * A stage's horde (see data/realms.js), from the encounters of every realm in its chain:
 *   pool    every creature of their normal fights, weakest first, each unlocking a little later
 *           (`at`, seconds) and drawn in proportion to how often the fights field it (`weight`)
 *   elites  the leader (first roster entry) of each elite fight, met every few minutes
 *   bosses  the deepest realm's boss fights: the boss, its guard, the adds its phases summon
 */
export function buildRealmWaves(stageId) {
    const chain = CHAINS[stageId];
    if (!chain) throw new Error(`Rift Horde: unknown stage ${stageId}`);
    const realms = chain.realms.map(id => REALMS[id]);
    const head = realms[0], deepest = realms[realms.length - 1];
    const mult = realmMult(realmIndex(stageId));

    const byName = new Map();
    for (const r of realms) {
        for (const fight of ENCOUNTERS[r.id]?.normal ?? []) {
            for (const entry of fight.roster) {
                const seen = byName.get(entry.name);
                if (seen) { seen.weight += 1; continue; }
                byName.set(entry.name, { kind: enemyKind(entry, { mult }), weight: 1, tier: r.tier });
            }
        }
    }
    // Shooters are a seasoning, not the meal: a crowd of archers would pin the hero down.
    for (const p of byName.values()) if (p.kind.ranged) p.weight *= RANGED_WEIGHT;
    const pool = [...byName.values()].sort((a, b) => a.tier - b.tier || a.kind.hp - b.kind.hp || a.kind.name.localeCompare(b.kind.name));
    // The first few creatures are out from the start; the rest arrive over the first 12 minutes.
    const open = Math.min(5, Math.max(1, Math.ceil(pool.length / 3)));
    pool.forEach((p, i) => { p.at = i < open ? 0 : Math.round((i - open + 1) / (pool.length - open + 1) * 720); });

    const elites = realms.flatMap(r => (ENCOUNTERS[r.id]?.elite ?? []).map(f => enemyKind(f.roster[0], { mult, rank: 'elite' })));

    // A hero always starts with one level-1 weapon, so the opening creatures must stay
    // killable on every stage: scale the horde (and its elites) so the median opener has
    // OPENER_HP, growing gently with the stage. Toughness within the stage is unchanged.
    const openers = pool.filter(p => p.at === 0).map(p => p.kind.hp).sort((a, b) => a - b);
    const median = openers[Math.floor(openers.length / 2)] ?? 1;
    const fit = Math.min(1, OPENER_HP * (1 + OPENER_GROWTH * Math.max(0, realmIndex(stageId))) / median);
    for (const k of [...pool.map(p => p.kind), ...elites]) k.hp = Math.max(3, Math.round(k.hp * fit));

    const fights = ENCOUNTERS[deepest.id]?.boss ?? [];
    const named = fights.filter(f => (deepest.bosses ?? []).includes(f.id));
    const bosses = (named.length ? named : fights).map(f => {
        const kind = enemyKind(f.roster[0], { mult, rank: 'boss' });
        kind.id = `boss:${f.id}`;
        kind.art = BOSS_ART[f.id] ?? null;
        return {
            id: f.id,
            name: f.name,
            kind,
            phases: (f.phases ?? []).map(p => ({
                at: p.at, name: p.name, say: p.say,
                // Reserves: sturdier than the horde, not elites.
                summon: (p.summon ?? []).map(s => {
                    const k = enemyKind(s, { mult });
                    k.id = `summon:${s.name}`;
                    k.hp *= 4;
                    return k;
                }),
            })),
            // The boss's own guard, sent in with it.
            guard: f.roster.slice(1).map(e => enemyKind(e, { mult })),
        };
    });

    return { realmId: stageId, name: chain.name, music: head.id, look: head.look, mult, pool, elites, bosses, bossAt: BOSS_AT };
}
