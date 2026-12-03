// Support items: the Drum of Rallying is an off-hand anyone can carry, and its Rallying Beat
// buffs a group of allies (never enemies), which the automatic tactics know how to use.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createUnit } from '../../js/tactical/units.js';
import { standZ } from '../../js/tactical/battle-map.js';
import { TacticalBattle } from '../../js/tactical/battle.js';
import { getEffectiveStat, summonCapped } from '../../js/tactical/abilities.js';
import { JOB_DATA } from '../../js/content/jobs.js';
import { JOB_STATS } from '../../js/tactical/data-registry.js';
import { EQUIPMENT } from '../../js/tactical/data/equipment.js';
import { allowedEquipTypes } from '../../js/tactical/data-registry.js';
import { runScript } from '../../js/tactical/ai/script-runtime.js';
import { autoScriptFor } from '../../js/tactical/ai/default-scripts.js';
import { gridMap } from '../map-fixtures.mjs';

const map = gridMap(Array.from({ length: 5 }, () => '.'.repeat(14)));
const mk = (name, job, team, x, y, extraAbilities = []) =>
    createUnit(name, job, team, x, y, { z: standZ(map, x, y), extraAbilities });

test('the Drum of Rallying is a tool every player job can carry', () => {
    const drum = EQUIPMENT.drum_of_rallying;
    assert.equal(drum.slot, 'tool');
    assert.deepEqual(drum.grants, ['rallying_beat']);
    const playerJobs = Object.keys(JOB_DATA).filter(j => JOB_DATA[j].tier);
    for (const job of playerJobs) {
        const types = allowedEquipTypes(job, 'tool');
        assert.ok(types === null || types.has(drum.type), `${job} can carry it`);
    }
});

test('Rallying Beat raises ATK and MAT for allies in the area, and not for enemies standing in it', () => {
    const drummer = mk('Drummer', 'novice', 'player', 3, 2, ['rallying_beat']);
    const near = mk('Near', 'novice', 'player', 5, 2);
    const far = mk('Far', 'novice', 'player', 9, 2);
    const foe = mk('Foe', 'goblin', 'enemy', 5, 3);
    const battle = new TacticalBattle(map, [drummer, near, far, foe]);
    const atk = u => getEffectiveStat(u, 'atk');
    const before = [near, far, foe].map(atk);

    battle.applyEnemyAbility(drummer, 'rallying_beat', near.x, near.y);

    assert.equal(atk(near), before[0] + 2);
    assert.equal(getEffectiveStat(near, 'mat'), near.mat + 2);
    assert.equal(atk(far), before[1], 'out of the area');
    assert.equal(atk(foe), before[2], 'enemies are never rallied');
});

test('automatic tactics beat the drum for the group once enemies are near, and not again while it lasts', () => {
    const drummer = mk('Drummer', 'novice', 'player', 3, 2, ['rallying_beat']);
    const a = mk('A', 'novice', 'player', 4, 1);
    const b = mk('B', 'novice', 'player', 4, 3);
    const c = mk('C', 'novice', 'player', 5, 2);
    const foe = mk('Foe', 'goblin', 'enemy', 8, 2);
    const units = [drummer, a, b, c, foe];
    const script = autoScriptFor('novice', drummer.abilities);

    const first = runScript(script, drummer, units, map);
    assert.equal(first.act.kind, 'ability');
    assert.equal(first.act.ability, 'rallying_beat');
    assert.ok([a, b, c].some(u => u.id === first.act.targetId), 'aimed at the group, never at the enemy');

    for (const u of [a, b, c]) u.buffs.push({ key: 'rallying_beat', stat: 'atk', value: 2, duration: 3 });
    const second = runScript(script, drummer, units, map);
    assert.notEqual(second.act.ability, 'rallying_beat', 'everyone is still rallied');

    foe.x = 13;   // far off: no need yet
    for (const u of [a, b, c]) u.buffs = [];
    assert.notEqual(runScript(script, drummer, units, map).act.ability, 'rallying_beat');
});

// ---- The Stitched Poppet's dummy ----

test('the Stitched Poppet grants Stitch Dummy: a do-nothing target enemies would rather hit, one at a time', () => {
    // GIVEN: a hero wearing the Poppet (any class can wear a trinket)
    assert.deepEqual(EQUIPMENT.stitched_poppet.grants, ['stitch_dummy']);
    assert.ok(!EQUIPMENT.stitched_poppet.grantsPassive, 'just the dummy: Reflex Tonic moved to the Verdant Talisman');
    assert.deepEqual(EQUIPMENT.verdant_talisman.grantsPassive, ['reflex_tonic']);
    const hero = Object.assign(mk('Hero', 'warden', 'player', 3, 2, EQUIPMENT.stitched_poppet.grants), { mp: 99, maxMp: 99 });
    const foe = mk('Foe', 'goblin', 'enemy', 8, 2);
    const battle = new TacticalBattle(map, [hero, foe]);

    // WHEN: it stitches a dummy two tiles away
    battle.applyEnemyAbility(hero, 'stitch_dummy', 5, 2);

    // THEN: a dummy of the hero's side stands there; it doesn't act, and enemies are drawn to it
    const dummy = battle.units.find(u => u.job === 'stitched_dummy');
    assert.ok(dummy, 'a dummy appears');
    assert.deepEqual([dummy.x, dummy.y, dummy.team, dummy.summonerId], [5, 2, 'player', hero.id]);
    assert.ok(JOB_STATS.stitched_dummy.inert && JOB_STATS.stitched_dummy.lure > 1);
    // ...and a second can't be stitched while it stands
    assert.ok(summonCapped(hero, 'stitch_dummy'));
    dummy.hp = 0;
    dummy.status.push('dead');
    assert.ok(!summonCapped(hero, 'stitch_dummy'), 'another once it is gone');
});

test('an Illusionist with the Poppet keeps a dummy and a Mirror Image apart: neither blocks the other', () => {
    const ill = Object.assign(mk('Ill', 'illusionist', 'player', 3, 2, ['mirror_image', 'stitch_dummy']), { mp: 99, maxMp: 99 });
    const battle = new TacticalBattle(map, [ill, mk('Foe', 'goblin', 'enemy', 12, 2)]);
    battle.applyEnemyAbility(ill, 'stitch_dummy', 4, 2);
    assert.ok(summonCapped(ill, 'stitch_dummy'));
    assert.ok(!summonCapped(ill, 'mirror_image'), 'the dummy does not count against Mirror Image');
});

test('automatic tactics stitch a dummy once enemies close in, and not a second while it stands', () => {
    const hero = Object.assign(mk('Hero', 'novice', 'player', 3, 2, ['stitch_dummy']), { mp: 99, maxMp: 99 });
    const foe = mk('Foe', 'goblin', 'enemy', 6, 2);
    const battle = new TacticalBattle(map, [hero, foe]);
    const script = autoScriptFor('novice', hero.abilities);
    const first = runScript(script, hero, battle.livingUnits, map);
    assert.equal(first.act.ability, 'stitch_dummy');
    battle.applyEnemyAbility(hero, 'stitch_dummy', first.act.x ?? 4, first.act.y ?? 2);
    assert.notEqual(runScript(script, hero, battle.livingUnits, map).act.ability, 'stitch_dummy');
});

test('a destroyed dummy falls apart, while a Mirror Image still shatters', () => {
    const ill = Object.assign(mk('Ill', 'illusionist', 'player', 3, 2, ['mirror_image', 'stitch_dummy']), { mp: 99, maxMp: 99 });
    const foe = mk('Foe', 'goblin', 'enemy', 12, 2);
    const battle = new TacticalBattle(map, [ill, foe]);
    battle.applyEnemyAbility(ill, 'stitch_dummy', 4, 2);
    battle.applyEnemyAbility(ill, 'mirror_image', 3, 3);
    for (const job of ['stitched_dummy', 'decoy']) {
        const u = battle.units.find(x => x.job === job);
        u.hp = 0;
        battle._knockOut(u, foe, 'attack');
        assert.ok(u.status.includes('dead'), `${job}: gone for good`);
    }
    const log = battle.log.map(l => (typeof l === 'string' ? l : l.text ?? String(l))).join('\n');
    assert.match(log, /Stitched Dummy falls apart!/);
    assert.match(log, /Mirror Image shatters!/);
});
