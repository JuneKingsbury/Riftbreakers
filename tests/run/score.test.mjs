// The run score (run/score.js): points per won battle from survivors, speed and starting party
// size, how a battle counts party turns, and how a run adds the points up.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { battleScore, speedMultiplier, partySizeMultiplier, scoreLine } from '../../js/run/score.js';
import { renownMultiplier, runOptions } from '../../js/run/profile.js';
import { heatMultiplier, defaultPressure, MAX_HEAT } from '../../js/run/pressure.js';
import { validateEntry, MAX_ENTRY_HEAT, MAX_POINTS_PER_BATTLE } from '../../js/run/leaderboard-rules.js';
import { RunState } from '../../js/run/run-state.js';
import { gridMap } from '../map-fixtures.mjs';
import { createUnit } from '../../js/tactical/units.js';
import { TacticalBattle } from '../../js/tactical/battle.js';

test('a flawless win at par scores the base for its kind', () => {
    assert.equal(battleScore({ kind: 'normal', survivors: 3, partySize: 3, rounds: 6 }).points, 100);
    assert.equal(battleScore({ kind: 'elite', survivors: 3, partySize: 3, rounds: 12 }).points, 250);
    assert.equal(battleScore({ kind: 'boss', survivors: 4, partySize: 4, rounds: 18 }).points, 500);
});

test('fewer survivors score proportionally less', () => {
    assert.equal(battleScore({ kind: 'normal', survivors: 2, partySize: 4, rounds: 6 }).points, 50);
    assert.equal(battleScore({ kind: 'normal', survivors: 1, partySize: 3, rounds: 6 }).points, 33);
});

test('faster wins score more and slower ones less, within ×0.5 to ×2', () => {
    assert.equal(speedMultiplier('normal', 3), 2);
    assert.equal(speedMultiplier('normal', 1), 2, 'capped');
    assert.equal(speedMultiplier('normal', 12), 0.5);
    assert.equal(speedMultiplier('normal', 40), 0.5, 'floored');
    assert.equal(battleScore({ kind: 'normal', survivors: 3, partySize: 3, rounds: 4 }).points, 150);
});

test('runs started with one or two heroes score ×2 or ×1.5', () => {
    assert.equal(partySizeMultiplier(1), 2);
    assert.equal(partySizeMultiplier(2), 1.5);
    assert.equal(partySizeMultiplier(3), 1);
    assert.equal(battleScore({ kind: 'elite', survivors: 1, partySize: 1, rounds: 12, startPartySize: 1 }).points, 500);
    assert.equal(battleScore({ kind: 'elite', survivors: 2, partySize: 2, rounds: 12, startPartySize: 2 }).points, 375);
});

test('each point of Rift Pressure adds 10% to a battle\'s score', () => {
    assert.deepEqual([0, 1, 5, 10, 20].map(heatMultiplier), [1, 1.1, 1.5, 2, 3]);
    assert.equal(battleScore({ kind: 'elite', survivors: 3, partySize: 3, rounds: 12, heat: 10 }).points, 500);
    assert.equal(battleScore({ kind: 'normal', survivors: 3, partySize: 3, rounds: 6, heat: 5 }).points, 150);
});

test('the pressure and small-party multipliers stack', () => {
    assert.equal(battleScore({ kind: 'normal', survivors: 1, partySize: 1, rounds: 6, startPartySize: 1, heat: 5 }).points, 300);
});

test('missing or out-of-range pressure never breaks the score', () => {
    assert.equal(heatMultiplier(undefined), 1);
    assert.equal(heatMultiplier(-2), 1);
    assert.equal(heatMultiplier(999), 1 + MAX_HEAT / 10, 'clamped to the most a run can have');
});

test('a battle\'s score line names the pressure bonus only when there is one, and reads older saves', () => {
    const at = (heat) => scoreLine({ ...battleScore({ kind: 'normal', survivors: 3, partySize: 3, rounds: 6, heat }), survivors: 3, partySize: 3, rounds: 6 });
    assert.match(at(7), /×1\.7 Rift Pressure/);
    assert.doesNotMatch(at(0), /Rift Pressure/);
    // A battle scored before Rift Pressure stored its Rift Tier multiplier as tierMult.
    assert.match(scoreLine({ survivors: 3, partySize: 3, rounds: 6, speed: 1, partyMult: 1, tierMult: 1.75 }), /×1\.75 Rift Pressure/);
});

test('pressure raises renown by the same steps as score', () => {
    for (const heat of [0, 3, 12, MAX_HEAT]) assert.equal(renownMultiplier(heat), heatMultiplier(heat), `${heat} points`);
});

test('the leaderboard accepts the best possible battle at full pressure, and the rules agree on the most', () => {
    // A solo boss win at ×2 speed at every point of pressure: 500 × 2 × 2 × 4.3.
    assert.equal(MAX_ENTRY_HEAT, MAX_HEAT);
    const best = battleScore({ kind: 'boss', survivors: 1, partySize: 1, rounds: 1, startPartySize: 1, heat: MAX_HEAT }).points;
    assert.equal(best, MAX_POINTS_PER_BATTLE);
    const entry = { id: 'run-1', name: 'Tester', score: best, date: new Date().toISOString(), startPartySize: 1, heat: MAX_HEAT,
        battles: 1, floors: 1, elites: 0, bosses: 1, realms: ['wild_frontiers'], party: [{ job: 'warden', origin: 'human', level: 1 }] };
    assert.ok(!validateEntry(entry).error, validateEntry(entry).error);
    assert.ok(validateEntry({ ...entry, score: best + 1 }).error, 'one point over is refused');
    // A game from before Rift Pressure still sends its Rift Tier: Tier VI is 20 points.
    const { heat, ...old } = entry;
    assert.equal(validateEntry({ ...old, tier: 6, score: 6000 }).entry.heat, 20);
});

test('nonsense input never gives a negative or runaway score', () => {
    const { points } = battleScore({ kind: 'mystery', survivors: 9, partySize: 0, rounds: -3 });
    assert.ok(points >= 0 && points <= 200, `${points}`);
});

// ---- Counting in battle -----------------------------------------------------------------

const map = gridMap(Array.from({ length: 5 }, () => '.'.repeat(10)));

test('a battle counts party turns per member, and summons are neither turns nor members', () => {
    const a = createUnit('A', 'warden', 'player', 1, 1);
    const b = createUnit('B', 'evoker', 'player', 1, 2);
    const foe = createUnit('E', 'goblin', 'enemy', 8, 2);
    const battle = new TacticalBattle(map, [a, b, foe]);
    const wolf = Object.assign(createUnit('Wolf', 'wolf', 'player', 2, 2), { summonerId: a.id });
    battle.units.push(wolf);
    for (const u of [a, b, a, foe, wolf, wolf]) battle.startTurn(u);
    assert.equal(battle.partyTurns, 3);
    b.hp = 0;
    b.status.push('unconscious');
    const { ruleFires, ...score } = battle.partyResult();
    assert.deepEqual(score, { partySize: 2, survivors: 1, rounds: 2 });
});

test('a won battle on a run under pressure scores with its multiplier', () => {
    // GIVEN: Lean Rewards I (2), Boss Strength I (2) and Rift Tax I (1): 5 points, ×1.5
    const pressure = { ...defaultPressure(), lean: 1, boss: 1, prices: 1 };
    const run = RunState.create({ jobs: ['warden', 'evoker', 'runebow'], seed: 5, options: { ...runOptions(null), pressure } });
    const id = run.reachable()[0];
    run.map.nodes[id].type = 'combat';
    run.enterNode(id);
    const reward = run.completeBattle(true, { partySize: 3, survivors: 3, rounds: 6 });
    assert.equal(reward.score.points, 150);
    assert.equal(run.score, 150);
});

test('each won battle adds its points to the run score, and the reward shows them', () => {
    const run = RunState.create({ jobs: ['warden', 'evoker', 'runebow'], seed: 5 });
    assert.equal(run.score, 0);
    const fight = () => {
        const ids = run.reachable();
        const id = ids[0];
        run.map.nodes[id].type = 'combat';
        run.enterNode(id);
    };
    fight();
    const reward = run.completeBattle(true, { partySize: 3, survivors: 3, rounds: 6 });
    assert.equal(reward.score.points, 100);
    assert.equal(reward.score.survivors, 3);
    assert.equal(run.score, 100);
    run.leaveNode?.();
    fight();
    run.completeBattle(true, { partySize: 3, survivors: 2, rounds: 3 });
    assert.equal(run.score, 100 + 133);
    // The score survives a save and load.
    assert.equal(RunState.deserialize(run.serialize()).score, 233);
});

test('a battle settled without a result (an older caller) adds no points', () => {
    const run = RunState.create({ jobs: ['warden'], seed: 6 });
    const id = run.reachable()[0];
    run.map.nodes[id].type = 'combat';
    run.enterNode(id);
    const reward = run.completeBattle(true);
    assert.equal(reward.score, null);
    assert.equal(run.score, 0);
});

test('rule fires are tallied per label over the run, and rules no longer used are dropped', async () => {
    // GIVEN: a run state with no tallies
    const { RunState } = await import('../../js/run/run-state.js');
    const run = new RunState();

    // WHEN: two battles end, the second after the 'Heal' rule was removed
    run._noteRuleFires({ Ana: { rules: ['Heal', 'Attack'], fired: { Attack: 4 } } });
    run._noteRuleFires({ Ana: { rules: ['Attack', 'Brace'], fired: { Attack: 3, Brace: 1 } } });

    // THEN: each rule keeps the battles it was in and its fires
    assert.deepEqual(run.ruleStats.Ana, {
        Attack: { battles: 2, fired: 7 },
        Brace: { battles: 1, fired: 1 },
    });
});
