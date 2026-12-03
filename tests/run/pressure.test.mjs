// Rift Pressure (run/pressure.js): the New Run screen's difficulty sliders and checkboxes.
// Covers what each control does to a run, the points and multipliers they're worth, how much a
// profile may pick (it grows with wins), how runs and profiles from the Rift Tier days convert,
// and the challenge rules a won challenge lets any run switch on for fun.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { RunState } from '../../js/run/run-state.js';
import { newProfile, runOptions, recordRun, renownFor, renownMultiplier, sanitizeProfile, CHALLENGES } from '../../js/run/profile.js';
import {
    SLIDERS, MAX_HEAT, HEAT_STEP, defaultPressure, sanitizePressure, pressureHeat, pressureFromTier, heatMultiplier,
} from '../../js/run/pressure.js';
import { itemPrice } from '../../js/tactical/data/equipment.js';
import { realmEncounters } from '../../js/run/data/encounters.js';
import { canSubmit } from '../../js/run/leaderboard.js';

const JOBS = ['warden', 'evoker', 'runebow'];
const at = (p = {}, { seed = 5, jobs = JOBS, ...opts } = {}) =>
    RunState.create({ jobs, seed, options: { ...runOptions(null), pressure: { ...defaultPressure(), ...p }, ...opts } });
function enter(r, type) {
    const id = r.reachable()[0];
    r.map.nodes[id].type = type;
    return r.enterNode(id);
}
const rosterHp = (r) => r.pending.encounter.roster.reduce((s, e) => s + (e.statMods.maxHp || 0), 0);
const won = (r) => { r.status = 'won'; r.stats = { floors: 45, battles: 20, elites: 3, bosses: 4 }; return r; };
const nodesOf = (r, type) => Object.values(r.map.nodes).filter(n => n.type === type).length;
function beatBoss(r) {
    const boss = Object.values(r.map.nodes).find(n => n.type === 'boss');
    r.pending = null;
    r.currentNodeId = boss.id;
    r.leaveNode();
}

// ---- Points and multipliers ----

test('each control is worth its points, they add up, and score and renown grow 10% a point', () => {
    assert.equal(pressureHeat(defaultPressure()), 0);
    assert.equal(pressureHeat({ ...defaultPressure(), enemy: 2, recruits: 3, random: true }), 6 + 3 + 2);
    assert.equal(heatMultiplier(11), 2.1);
    assert.equal(renownMultiplier(10, 1), 2.5, '×2 for 10 points, +50% for a lone hero');
    const maxed = sanitizePressure({ ...Object.fromEntries(Object.keys(SLIDERS).map(k => [k, 9])), noUpgrades: true, random: true });
    assert.equal(pressureHeat(maxed), MAX_HEAT, 'every slider at its top and both boxes ticked');
});

test('settings from a save or a code are cleaned: levels in range, unknown rules dropped', () => {
    const p = sanitizePressure({ enemy: 7, elite: -1, boss: 1.6, prices: 'x', random: 'yes', rules: ['no_rest', 'made_up', 4] }, Object.keys(CHALLENGES));
    assert.deepEqual(p, { ...defaultPressure(), enemy: 3, boss: 1, rules: ['no_rest'] });
    assert.deepEqual(sanitizePressure(null), defaultPressure());
});

// ---- What each control does ----

test('Enemy Strength toughens every fight; Elite and Boss Strength only their own', () => {
    const hp = (p, kind) => { const r = at(p); enter(r, kind); return rosterHp(r); };
    assert.ok(hp({ enemy: 1 }, 'combat') > hp({}, 'combat'));
    assert.ok(hp({ enemy: 3 }, 'combat') > hp({ enemy: 2 }, 'combat'));
    assert.equal(hp({ elite: 1, boss: 1 }, 'combat'), hp({}, 'combat'), 'normal fights untouched');
    assert.ok(hp({ elite: 1 }, 'elite') > hp({}, 'elite'));
    assert.ok(hp({ boss: 1 }, 'boss') > hp({}, 'boss'));
});

test('Elite and Boss Strength II bring one more ally, where the roster has one to bring', () => {
    for (const [key, type, kind] of [['elite', 'elite', 'elite'], ['boss', 'boss', 'boss']]) {
        const size = (lvl) => { const r = at({ [key]: lvl }); enter(r, type); return r.pending.encounter.roster.length; };
        const roomy = realmEncounters(at().realmId, kind).some(e => e.def.roster.length > size(1));
        assert.ok(size(2) >= size(1), key);
        if (roomy) assert.ok(size(2) > size(1), `${key}: one more ally`);
    }
});

test('Rift Tax raises shop prices 25% then 50%; Lean Rewards cuts gold and an item choice', () => {
    const price = (lvl) => { const r = at({ prices: lvl }); enter(r, 'shop'); const e = r.pending.stock[0]; return [e.price, itemPrice(e.key)]; };
    const [p1, base] = price(1);
    assert.equal(p1, Math.round(base * 1.25));
    assert.equal(price(2)[0], Math.round(price(2)[1] * 1.5));

    const reward = (lvl) => { const r = at({ lean: lvl }); enter(r, 'combat'); return r.completeBattle(true); };
    const plain = reward(0), lean = reward(1), leaner = reward(2);
    assert.equal(lean.items.length, plain.items.length - 1);
    assert.equal(lean.gold, Math.round(plain.gold * 0.7));
    assert.equal(leaner.gold, Math.round(plain.gold * 0.5));
});

test('Recruits takes away the later recruit stops first, down to none', () => {
    for (const [lvl, stops] of [[0, 3], [1, 2], [2, 1], [3, 0]]) {
        const r = at({ recruits: lvl });
        const acts = [];
        for (let act = 1; act <= 4; act++) {
            if (nodesOf(r, 'recruit') > 0) acts.push(act);
            beatBoss(r);
        }
        assert.deepEqual(acts, [1, 2, 3].slice(0, stops), `level ${lvl}`);
    }
});

test('Random Mode rolls distinct starting classes from the seed, and recruit stops offer one recruit', () => {
    const pool = ['warden', 'evoker', 'runebow', 'seer', 'gravecaller'];
    const a = RunState.randomJobs(77, pool, 3);
    assert.deepEqual(a, RunState.randomJobs(77, pool, 3), 'the same seed rolls the same party');
    assert.equal(new Set(a).size, 3);
    assert.ok(a.every(j => pool.includes(j)));
    assert.equal(pool.length, 5, 'the pool itself is left alone');

    const r = at({ random: true });
    enter(r, 'recruit');
    assert.equal(r.pending.candidates.length, 1);
    assert.ok(r.declineRecruit(), 'and it can be turned away');
});

test('No Bought Upgrades keeps the classes owned and the items earned, but no perks', () => {
    const profile = newProfile();
    profile.unlocked = ['purse_1', 'veterans', 'recruiter', 'job_seer'];
    profile.rewards = ['collect_66'];
    const full = runOptions(profile), bare = runOptions(profile, { noUpgrades: true });
    assert.equal(full.startGold, 150);
    assert.deepEqual([bare.startGold, bare.startLevel, bare.recruitChoices], [100, 1, 3]);
    assert.ok(bare.jobs.includes('seer'));
    assert.deepEqual(bare.featItems, ['jewelers_loupe']);
    assert.deepEqual(bare.perks, []);
});

// ---- How much a profile may pick ----

test('Rift Pressure opens with the first win and grows with wins at higher pressure', () => {
    const profile = newProfile();
    assert.equal(profile.stats.maxHeat, 0, 'none before a win');
    const lost = at({}); lost.status = 'lost'; recordRun(profile, lost);
    assert.equal(profile.stats.maxHeat, 0, 'a loss opens nothing');
    recordRun(profile, won(at({})));
    assert.equal(profile.stats.maxHeat, HEAT_STEP);
    recordRun(profile, won(at({ enemy: 1, boss: 1 })));   // 5 points
    assert.equal(profile.stats.maxHeat, 5 + HEAT_STEP, 'a win opens up to HEAT_STEP past what it was won at');
    recordRun(profile, won(at({ enemy: 1 })));   // 3 points
    assert.equal(profile.stats.maxHeat, 5 + HEAT_STEP, 'a win at less opens nothing new');
    for (let i = 0; i < 20; i++) recordRun(profile, won(at(sanitizePressure({ enemy: 9, elite: 9, boss: 9, prices: 9, lean: 9, recruits: 9, noUpgrades: true, random: true }))));
    assert.equal(profile.stats.maxHeat, MAX_HEAT, 'never past the most there is');
});

test('a run under pressure earns more renown', () => {
    const profile = newProfile();
    const r = won(at({ enemy: 2, elite: 2 }, { jobs: ['evoker'] }));   // 10 points, a lone hero
    assert.equal(recordRun(profile, r), Math.round(renownFor(r.stats, true) * 2.5));
});

// ---- Runs and profiles from the Rift Tier days ----

test('an old Rift Tier stands for the same settings, and Tier VI is still worth ×3', () => {
    assert.deepEqual(pressureFromTier(0), defaultPressure());
    assert.deepEqual(pressureFromTier(1), { ...defaultPressure(), elite: 1, boss: 1 });
    assert.deepEqual(pressureFromTier(4), { ...defaultPressure(), elite: 1, boss: 2, prices: 1, lean: 1, enemy: 1 });
    assert.equal(heatMultiplier(pressureHeat(pressureFromTier(6))), 3);
});

test('a run saved with a Rift Tier keeps playing at that tier', () => {
    const r = RunState.create({ jobs: JOBS, seed: 5, options: { ...runOptions(null), tier: 4 } });
    const back = RunState.deserialize(r.serialize());
    assert.deepEqual(back.pressure, pressureFromTier(4));
    enter(back, 'combat');
    const plain = at();
    enter(plain, 'combat');
    assert.ok(rosterHp(back) > rosterHp(plain), 'Tier IV: every enemy tougher');
});

test('a profile from the Rift Tier days may pick as many points as its highest tier stood for', () => {
    const p = sanitizeProfile({ stats: { runs: 9, wins: 4, riftTier: 6 } });
    assert.equal(p.stats.maxHeat, 20);
    assert.ok(!('riftTier' in p.stats));
});

// ---- Challenge rules for fun, and their rewards ----

test('a won challenge adds its reward to the loot pool; an unwon one doesn\'t', () => {
    const profile = newProfile();
    assert.ok(!runOptions(profile).featItems.includes(CHALLENGES.no_rest.reward));
    const r = at({}, { challenge: 'no_rest', pressure: null });
    recordRun(profile, won(r));
    assert.ok(runOptions(profile).featItems.includes(CHALLENGES.no_rest.reward));
    assert.equal(profile.stats.maxHeat, HEAT_STEP, 'a challenge win opens only the first step of pressure');
});

test('challenge rules switched on in a normal run play as on the challenge, for no points', () => {
    const rules = (list) => at({ rules: list });
    assert.equal(pressureHeat(rules(['no_rest', 'gauntlet']).pressure), 0);
    assert.equal(nodesOf(rules(['no_rest']), 'rest'), 0, 'No Rest: no rest sites');
    assert.ok(nodesOf(at(), 'rest') > 0);
    assert.equal(nodesOf(rules(['lone_wolf']), 'recruit'), 0, 'Lone Wolf: no recruits');
    assert.equal(nodesOf(rules(['three_musketeers']), 'recruit'), 0, 'the Three Musketeers: no recruits');
    assert.equal(rules(['no_gold']).gold, 0, 'Empty Purse: no gold');
    let gauntlet = 0, plain = 0;
    for (let seed = 1; seed <= 6; seed++) { gauntlet += nodesOf(at({ rules: ['gauntlet'] }, { seed }), 'elite'); plain += nodesOf(at({}, { seed }), 'elite'); }
    assert.ok(gauntlet > plain, `the Gauntlet: more elites (${gauntlet} vs ${plain})`);
});

// ---- Run codes count for nothing ----

test('a run replayed from a code earns nothing and can\'t go on the leaderboard', () => {
    const profile = newProfile();
    const r = won(at({ enemy: 3 }, { fromCode: true }));
    assert.equal(recordRun(profile, r), 0);
    assert.deepEqual([profile.renown, profile.stats.runs, profile.stats.maxHeat, profile.bestRuns.length], [0, 0, 0, 0]);
    assert.ok(!canSubmit({ id: 'x', score: 100, fromCode: true }));
});

test('the Three Musketeers run sets out with three heroes and meets no recruits in any act', () => {
    const r = at({}, { challenge: 'three_musketeers', pressure: null });
    assert.equal(r.party.length, 3);
    assert.equal(CHALLENGES.three_musketeers.partySize, 3);
    for (let act = 1; act <= 4; act++) {
        assert.equal(nodesOf(r, 'recruit'), 0, `act ${act}`);
        beatBoss(r);
    }
});
