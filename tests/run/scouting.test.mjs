// Scouting (scouting.js): what kind of fight is coming, from an encounter's roster or a realm's.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { rosterThreats, realmThreats, threatLine, THREATS } from '../../js/run/scouting.js';
import { REALMS } from '../../js/run/data/realms.js';

test('a roster\'s threats: shovers, archers, casters, healers, summoners', () => {
    // GIVEN: a boar pack, a ranged band and a mixed one
    const boars = [{ job: 'boar' }, { job: 'wolf' }];
    const archers = [{ job: 'raider_archer' }, { job: 'raider_archer' }, { job: 'raider' }];
    // THEN
    assert.deepEqual(rosterThreats(boars), ['shove']);
    assert.ok(rosterThreats(archers).includes('ranged'));
    assert.deepEqual(rosterThreats([{ job: 'raider' }]), []);
    assert.ok(Object.values(THREATS).every(t => t.label && t.advice));
});

test('every realm\'s fights can be scouted, and the hover line names what to expect', () => {
    for (const realm of Object.keys(REALMS)) {
        for (const kind of ['normal', 'elite', 'boss']) {
            const t = realmThreats(realm, kind);
            assert.ok(t.every(k => THREATS[k]), `${realm} ${kind}`);
        }
    }
    assert.equal(threatLine(['ranged', 'caster']), 'Expect: archers, casters');
    assert.equal(threatLine([]), '');
});
