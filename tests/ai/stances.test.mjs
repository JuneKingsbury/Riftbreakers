// Stances (default-scripts.js applyStance): one setting that reshapes a member's automatic
// behavior. Each must change what the unit does in a clear way and still be a valid script.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { autoScriptFor, STANCES, STANCE_KEYS } from '../../js/tactical/ai/default-scripts.js';
import { validateScript, hasErrors } from '../../js/tactical/ai/script-validate.js';
import { JOB_DATA } from '../../js/content/jobs.js';

const kit = (job) => Object.keys(JOB_DATA[job].learnable);
const positions = (script) => script.rules.filter(r => r.then.do === 'ability').map(r => r.then.position ?? 'auto');
const healAt = (script) => script.rules.find(r => r.then.ability === 'best_heal' && r.when.test === 'ally_hp_below')?.when.params.value;

test('every stance gives every class a valid script, and Balanced is the plain automatic behavior', () => {
    // GIVEN: every class with its whole kit learned
    for (const job of Object.keys(JOB_DATA).filter(j => JOB_DATA[j].learnable)) {
        for (const stance of STANCE_KEYS) {
            // WHEN: its behavior is built for the stance
            const script = autoScriptFor(job, kit(job), stance);
            // THEN: the script validates
            assert.ok(!hasErrors(validateScript(script)), `${job} ${stance}`);
        }
        assert.deepEqual(autoScriptFor(job, kit(job), 'auto'), autoScriptFor(job, kit(job)));
    }
    assert.ok(STANCE_KEYS.every(k => STANCES[k].name && STANCES[k].desc));
});

test('Aggressive never braces or backs off and charges in; Guardian braces early and stays with the group', () => {
    // GIVEN: a ranged mage and a fighter
    const aggro = autoScriptFor('runebow', kit('runebow'), 'aggressive');
    const guard = autoScriptFor('warlord', kit('warlord'), 'guardian');

    // THEN: each shapes the rules as described
    assert.ok(!aggro.rules.some(r => r.then.do === 'defend' || r.then.do === 'move'));
    assert.ok(positions(aggro).every(p => p === 'bold'));
    const braceRule = guard.rules.find(r => r.then.do === 'defend');
    assert.equal(braceRule.when.args[0].params.value, 40);
    assert.ok(positions(guard).every(p => p === 'group'));
    assert.ok(guard.rules.findIndex(r => r.then.do === 'defend') < guard.rules.length - 1, 'brace before the final attack');
});

test('Support heals sooner and puts help first; Skirmisher hunts the weakest and keeps its distance', () => {
    // GIVEN: a healer's automatic behavior
    const base = autoScriptFor('lifeseer', kit('lifeseer'));
    const support = autoScriptFor('lifeseer', kit('lifeseer'), 'support');
    const skirm = autoScriptFor('evoker', kit('evoker'), 'skirmisher');

    // THEN
    assert.ok(healAt(support) >= 70 && healAt(support) >= healAt(base));
    assert.equal(support.rules[0].label, 'Revive a fallen ally', 'revive stays first');
    const last = skirm.rules[skirm.rules.length - 1];
    assert.equal(last.then.target.pick, 'lowest_hp_pct');
    assert.ok(skirm.rules.some(r => r.then.mode === 'keep_range'));
});

test('a member\'s stance reaches their automatic behavior, and setStance only takes known stances', async () => {
    const { defaultBehaviorFor } = await import('../../js/tactical/ai/script-store.js');
    const { RunState } = await import('../../js/run/run-state.js');
    // GIVEN: a run with one member
    const run = RunState.create({ jobs: ['stoneshaper'], seed: 3 });
    const m = run.party[0];

    // WHEN: the stance is set, then an unknown one is tried
    assert.ok(run.setStance(m.name, 'aggressive'));
    assert.ok(!run.setStance(m.name, 'berserker'));

    // THEN: the behavior follows the stance; Balanced clears it
    assert.ok(positions(defaultBehaviorFor(m)).every(p => p === 'bold'));
    run.setStance(m.name, 'auto');
    assert.equal(m.stance, undefined);
});
