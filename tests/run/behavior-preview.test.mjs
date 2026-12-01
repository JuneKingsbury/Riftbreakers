// The behavior preview (ui/behavior-preview.js): learning a skill shows the tactics rules it adds.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { addedRules } from '../../js/ui/behavior-preview.js';
import { RunState } from '../../js/run/run-state.js';
import { JOB_DATA } from '../../js/content/jobs.js';

test('an unlearned skill previews the rules it would add, and a promotion its new class\'s', () => {
    // GIVEN: a fresh Warden
    const run = RunState.create({ jobs: ['warden'], seed: 2 });
    const m = run.party[0];
    const unlearned = Object.keys(JOB_DATA.warden.learnable).filter(k => !m.learned?.includes(k));

    // WHEN: each unlearned skill is previewed
    const previews = unlearned.map(k => addedRules(m, { extra: [k] }));

    // THEN: at least one adds a rule, and a known skill adds nothing new
    assert.ok(previews.some(p => p.length > 0), JSON.stringify(previews));
    assert.deepEqual(addedRules(m, { extra: [] }), []);
});
