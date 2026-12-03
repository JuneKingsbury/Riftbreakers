// The class balance sim (tools/class-balance.mjs) on a small sample: it plays real fights,
// gives the same numbers for the same seed, and no starting class runs away from the others.
// The full tables (npm run balance) are what tuning goes by; this only catches a big slip.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { simClass, simScenario, SCENARIOS, TIER1, TIER2 } from '../../tools/class-balance.mjs';

test('the balance sim covers every class and plays the same fights for the same seed', () => {
    assert.equal(TIER1.length, 10);
    assert.equal(TIER2.length, 20);
    const a = simClass('warden', SCENARIOS.a1elite, { battles: 6, seed: 3 });
    const b = simClass('warden', SCENARIOS.a1elite, { battles: 6, seed: 3 });
    assert.deepEqual(a, b);
    assert.equal(a.battles, 6);
});

test('no starting class is far ahead of or behind the others on the Act 1 boss', () => {
    const rows = simScenario(SCENARIOS.a1boss, { battles: 30, seed: 2 });
    const rates = rows.map(r => r.rate);
    const spread = Math.max(...rates) - Math.min(...rates);
    // About 25 points with the current classes at this sample size; the full sim keeps
    // them within ~10 of the median.
    assert.ok(spread <= 0.35, `Act 1 boss win rates spread ${Math.round(spread * 100)} points: ${rows.map(r => `${r.job} ${Math.round(r.rate * 100)}%`).join(', ')}`);
    assert.ok(rates.every(r => r >= 0.5), 'every starting class wins most Act 1 boss fights');
});

test('the sim\'s elites carry affixes as a run\'s do, the same for every class; bosses and normal fights none', async () => {
    const { simEncounter } = await import('../../tools/class-balance.mjs');
    const { realmEncounters } = await import('../../js/run/data/encounters.js');
    const { ACT_REALMS } = await import('../../js/run/data/realms.js');
    const fightOf = (act, kind) => { const realm = ACT_REALMS[act][0]; return { ...realmEncounters(realm, kind)[0], realm }; };
    for (const [name, count] of [['a2elite', 1], ['a4elite', 2]]) {
        const sc = SCENARIOS[name];
        const e = simEncounter(fightOf(sc.act, 'elite'), sc, sc.size, 1, 4);
        assert.equal(e.roster[0].affixes?.length, count, `${name}: ${count} affix(es) on the leader`);
        assert.deepEqual(simEncounter(fightOf(sc.act, 'elite'), sc, sc.size, 1, 4).roster[0].affixes, e.roster[0].affixes, 'the same battle, the same leader');
        assert.ok(e.roster.slice(1).every(r => !r.affixes), 'only the leader');
    }
    const boss = simEncounter(fightOf(4, 'boss'), SCENARIOS.a4boss, 6, 1, 4);
    assert.ok(!boss.roster[0].affixes, 'no affixes on bosses');
});
