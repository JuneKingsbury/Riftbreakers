// The relic cull (Nov 2026): plain stat-bump relics are retired (never found, still working in
// runs that hold them), and the new ones change how a party plays.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { RELICS } from '../../js/run/data/relics.js';
import { RunState } from '../../js/run/run-state.js';
import { buildUnits } from '../../js/tactical/build-units.js';
import { TacticalBattle } from '../../js/tactical/battle.js';
import { downTimer, DOWN_TURNS } from '../../js/tactical/abilities.js';
import { onUnitDown } from '../../js/tactical/triggers.js';
import { gridMap } from '../map-fixtures.mjs';

const field = () => gridMap(Array.from({ length: 6 }, () => '.'.repeat(10)));
const spawns = (n, y) => Array.from({ length: n }, (_, i) => ({ x: i, y }));

test('retired relics are never rolled, but still work for a run that has one', () => {
    // GIVEN: a run
    const run = RunState.create({ jobs: ['warden'], seed: 9 });
    // WHEN: every relic it could find is rolled
    const all = run._rollRelics(['common', 'uncommon', 'rare'], Object.keys(RELICS).length);
    // THEN: none is retired, and a retired one still adds its stats
    assert.ok(all.length > 10 && all.every(k => !RELICS[k].retired));
    const before = run.maxHp(run.party[0]);
    run.addRelic('stone_heart');
    assert.equal(run.maxHp(run.party[0]), before + 10);
    assert.ok(Object.keys(RELICS).filter(k => RELICS[k].rarity === 'common' && !RELICS[k].retired).length >= 3, 'enough commons for Heirloom');
});

test('Mirror Shard veils, Smelling Salts lengthens the knockout timer, Bounty Ledger speeds a killer', () => {
    // GIVEN: a party with all three relics
    const run = RunState.create({ jobs: ['warden', 'evoker'], seed: 4 });
    const units = buildUnits({ party: run.party, encounter: { roster: [{ job: 'goblin', name: 'Goblin' }], enemyLevel: 1 },
        relics: ['mirror_shard', 'smelling_salts', 'bounty_ledger'] }, spawns(2, 0), spawns(1, 5));
    const battle = new TacticalBattle(field(), units);
    const [a] = units.filter(u => u.team === 'player');
    const foe = units.find(u => u.team === 'enemy');

    // THEN: veiled at the start, and 2 more turns to be revived
    assert.ok(a.status.includes('slipped'));
    assert.equal(downTimer(a), DOWN_TURNS + 2);

    // WHEN: the member knocks the enemy out
    a.ct = 10;
    foe.hp = 0;
    foe.status.push('unconscious');
    onUnitDown(battle, foe, a);

    // THEN: their gauge jumps
    assert.equal(a.ct, 40);
});
