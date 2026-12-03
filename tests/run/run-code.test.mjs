// Run codes (run/run-code.js): a short code that replays a run's start exactly. Covers reading
// back what was written, forgiving the ways a code gets typed, catching typos, and that a
// replayed code really is the same run: map, realms, party, fights, battlefields and loot.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { RunState } from '../../js/run/run-state.js';
import { newProfile, runOptions } from '../../js/run/profile.js';
import { defaultPressure } from '../../js/run/pressure.js';
import { encodeRunCode, decodeRunCode, optionsFromCode, CODE_JOBS, CODE_PERKS, CODE_ITEMS, CODE_LIST_BITS } from '../../js/run/run-code.js';
import { CHALLENGES } from '../../js/run/profile.js';

const START = {
    seed: 0xDEADBEEF,
    jobs: ['seer', 'warden', 'gravecaller'],
    pressure: { ...defaultPressure(), enemy: 3, elite: 2, boss: 1, prices: 2, lean: 1, recruits: 2, noUpgrades: false, random: true, rules: ['no_rest', 'gauntlet'] },
    challenge: null,
    perks: ['purse_1', 'veterans', 'tacticians_codex'],
    featItems: ['jewelers_loupe'],
};

test('a code reads back exactly the start it was made from', () => {
    const code = encodeRunCode(START);
    assert.match(code, /^RB1(-[0-9A-HJKMNP-TV-Z]{1,4})+$/, 'RB1 and groups of four, no I, L, O or U');
    const { start, sameVersion, error } = decodeRunCode(code);
    assert.equal(error, undefined);
    assert.ok(sameVersion);
    assert.deepEqual(start, START);
});

test('a challenge and a solo start survive the trip too', () => {
    const solo = { ...START, jobs: ['evoker'], challenge: 'lone_wolf', pressure: defaultPressure(), perks: [], featItems: [] };
    assert.deepEqual(decodeRunCode(encodeRunCode(solo)).start, solo);
});

test('codes are forgiving to type: any case, spaces, missing dashes, O for 0 and I or L for 1', () => {
    const code = encodeRunCode(START);
    const sloppy = ` ${code.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o').replace(/1/g, 'l')} `;
    assert.deepEqual(decodeRunCode(sloppy).start, START);
});

test('a typo, a cut-off code or something else entirely is caught with a message', () => {
    const code = encodeRunCode(START);
    const i = code.length - 3;
    const typo = code.slice(0, i) + (code[i] === 'A' ? 'B' : 'A') + code.slice(i + 1);
    assert.match(decodeRunCode(typo).error, /typo/);
    assert.ok(decodeRunCode(code.slice(0, 12)).error, 'cut off');
    assert.ok(decodeRunCode('hello').error);
    assert.ok(decodeRunCode('').error);
    assert.match(decodeRunCode(code.replace('RB1', 'RB7')).error, /different version/);
});

test('every starting class can go in a code', () => {
    for (const job of CODE_JOBS) assert.deepEqual(decodeRunCode(encodeRunCode({ ...START, jobs: [job] })).start.jobs, [job]);
});

test('replaying a run\'s code gives the same run: map, realms, party, fights, battlefields and loot', () => {
    // GIVEN: a run someone started with their own perks and settings
    const profile = newProfile();
    profile.unlocked = ['purse_1', 'fine_wares', 'job_seer'];
    const options = { ...runOptions(profile), pressure: { ...defaultPressure(), enemy: 1, elite: 1, rules: [] } };
    const theirs = RunState.create({ jobs: ['seer', 'evoker'], seed: 4242, options });

    // WHEN: another player, who owns nothing, replays its code
    const { start } = decodeRunCode(theirs.code);
    const mine = RunState.create({ jobs: start.jobs, seed: start.seed, options: optionsFromCode(start) });

    // THEN: everything the seed decides matches, step for step
    assert.deepEqual(mine.realms, theirs.realms);
    assert.deepEqual(mine.map, theirs.map);
    assert.deepEqual(mine.party.map(m => [m.name, m.job]), theirs.party.map(m => [m.name, m.job]));
    assert.equal(mine.gold, theirs.gold, 'the purse they bought comes with the code');
    assert.equal(mine.code, theirs.code, 'and the replay hands on the same code');
    for (const type of ['combat', 'elite', 'shop']) {
        for (const r of [theirs, mine]) {
            const id = r.reachable()[0];
            r.map.nodes[id].type = type;
            r.enterNode(id);
        }
        if (type === 'shop') assert.deepEqual(mine.pending.stock, theirs.pending.stock, 'shop stock');
        else {
            assert.equal(mine.pending.encounter.id, theirs.pending.encounter.id, `${type}: same fight`);
            assert.equal(mine.pending.encounter.mapId, theirs.pending.encounter.mapId, `${type}: same battlefield`);
            assert.deepEqual(mine.completeBattle(true).items, theirs.completeBattle(true).items, `${type}: same loot`);
        }
        mine.pending = null; theirs.pending = null;
    }
    assert.equal(mine.rng.state, theirs.rng.state);
    assert.ok(mine.options.fromCode && !theirs.options.fromCode);
});

test('the battlefield comes from the seed: the same run picks the same maps', () => {
    const pick = (seed) => {
        const r = RunState.create({ jobs: ['warden'], seed });
        const ids = [];
        for (let i = 0; i < 4; i++) {
            const id = r.reachable()[0];
            r.map.nodes[id].type = 'combat';
            r.enterNode(id);
            ids.push(r.pending.encounter.mapId);
            r.pending = null;
        }
        return ids;
    };
    assert.deepEqual(pick(9), pick(9));
    assert.ok(pick(9).every(Boolean));
});

test('a replay plays with exactly the code\'s perks and every class open, whatever the player owns', () => {
    const { start } = decodeRunCode(encodeRunCode({ ...START, perks: ['veterans'] }));
    const o = optionsFromCode(start);
    assert.equal(o.startLevel, 2);
    assert.equal(o.startGold, 100, 'no purse in this code');
    assert.deepEqual(o.jobs, CODE_JOBS);
    assert.ok(o.fromCode);
});

test('every challenge, perk and earned item fits in a code, and every one survives the trip', () => {
    // Each list is a bit field in the code: one more entry than it holds would silently drop it.
    for (const [name, list] of [['challenges', Object.keys(CHALLENGES)], ['perks', CODE_PERKS], ['earned items', CODE_ITEMS]]) {
        assert.ok(list.length <= CODE_LIST_BITS, `${name}: ${list.length} of ${CODE_LIST_BITS}`);
    }
    const all = { ...START, pressure: { ...START.pressure, rules: Object.keys(CHALLENGES) }, perks: [...CODE_PERKS], featItems: [...CODE_ITEMS], challenge: 'three_musketeers' };
    assert.deepEqual(decodeRunCode(encodeRunCode(all)).start, all);
});
