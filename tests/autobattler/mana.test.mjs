// Arena mana: every unit has a basic attack and one skill. Basic attacks and hits taken
// fill its mana, a full bar casts the skill, and the cast empties it. Items, traits and
// Mana Hymn add mana. Units outside the arena don't have mana and plan as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { gridMap } from '../map-fixtures.mjs';
import { TacticalBattle } from '../../js/tactical/battle.js';
import { createUnit } from '../../js/tactical/units.js';
import { planTurn, finishIntent } from '../../js/tactical/ai/executor.js';
import { planAllySupport } from '../../js/tactical/ai/mana-turn.js';
import { makeUnit, boardToUnits } from '../../js/autobattler/build.js';
import { UNIT_BY_ID } from '../../js/autobattler/data/units.js';
import { ABILITIES } from '../../js/tactical/data-registry.js';
import { MANA_PER_ATTACK, MANA_PER_HIT } from '../../js/autobattler/data/economy.js';
import { resolveAbility } from '../../js/tactical/abilities.js';

const field = () => gridMap(Array.from({ length: 6 }, () => '.'.repeat(6)));

// Two arena units side by side, facing off.
function duel(mineId = 'raider', theirsId = 'raider') {
    const a = makeUnit({ unitId: mineId, star: 1 }, 'player', 2, 2);
    const b = makeUnit({ unitId: theirsId, star: 1 }, 'enemy', 2, 3);
    for (const u of [a, b]) { u.eva = 0; u.hp = u.maxHp = 9999; }
    const battle = new TacticalBattle(field(), [a, b]);
    battle.koIsDeath = true;
    return { battle, a, b };
}

function act(battle, unit) {
    battle.activeUnit = unit;
    const intent = planTurn(unit, battle);
    finishIntent(unit, intent, battle);
    return intent;
}

test('an arena unit has a basic attack, its one skill, and starts with its starting mana', () => {
    const def = UNIT_BY_ID.royal_cleric;
    const u = makeUnit({ unitId: 'royal_cleric', star: 1 }, 'player', 0, 0);
    assert.deepEqual(u.abilities, [def.basic, def.skillKey]);
    assert.equal(u.maxMp, def.mana);
    assert.equal(u.mp, def.startMana);
    assert.equal(u.mpRegen, 0);
    assert.deepEqual(u.bonusPassives, def.passives);
});

test('the skill grows a rank with each star', () => {
    const power = [1, 2, 3].map(star => ABILITIES[makeUnit({ unitId: 'court_mage', star }, 'player', 0, 0).mana.skill].basePower);
    assert.ok(power[0] < power[1] && power[1] < power[2], power.join());
    // Stronger than the main game's Fire, which is left alone.
    assert.ok(power[0] > ABILITIES.fire.basePower);
});

test('a skill deals the damage its unit is built for', () => {
    // The Crusader (a Paladin: high ATK, low MAT) smites physically; the main game's Smite stays magic.
    const smite = ABILITIES[makeUnit({ unitId: 'crusader', star: 1 }, 'player', 0, 0).mana.skill];
    assert.equal(smite.type, 'physical');
    assert.equal(ABILITIES.smite.type, 'magic');
});

test('below full mana a unit makes basic attacks, each adding mana, and hits taken add mana too', () => {
    const { battle, a, b } = duel();
    const intent = act(battle, a);
    assert.equal(intent.act.ability, 'attack');
    assert.equal(a.mp, MANA_PER_ATTACK);
    assert.equal(b.mp, MANA_PER_HIT);
});

test('at full mana the unit casts its skill, and the cast empties its mana', () => {
    const { battle, a } = duel();
    a.mp = a.maxMp;
    const intent = act(battle, a);
    assert.equal(intent.act.ability, UNIT_BY_ID.raider.skillKey);
    assert.equal(a.mp, 0);
});

test('mana never goes over the bar', () => {
    const { battle, a } = duel();
    a.mp = a.maxMp - 1;
    // Silenced can't stop a physical skill, so take the skill away to force a basic attack.
    a.mana = { ...a.mana, skill: null };
    act(battle, a);
    assert.equal(a.mp, a.maxMp);
});

test('Mana Hymn fills the mana of the ally who needs it most, and the planner aims it at allies', () => {
    const singer = makeUnit({ unitId: 'illusionist', star: 1 }, 'player', 2, 4);
    const caster = makeUnit({ unitId: 'court_mage', star: 1 }, 'player', 4, 4);   // out of reach of a hymn aimed at the singer
    const full = makeUnit({ unitId: 'raider', star: 1 }, 'player', 0, 0);
    const foe = makeUnit({ unitId: 'raider', star: 1 }, 'enemy', 5, 0);
    full.mp = full.maxMp;
    const battle = new TacticalBattle(field(), [singer, caster, full, foe]);
    const intent = planAllySupport(singer, battle, 'arena_mana_hymn');
    assert.equal(intent.act.targetId, caster.id);
    resolveAbility(singer, caster, 'arena_mana_hymn', battle.map);
    assert.equal(caster.mp, ABILITIES.arena_mana_hymn.mpGain);
    // Nobody short of mana: nothing to do.
    caster.mp = caster.maxMp;
    singer.mp = 0;
    assert.equal(planAllySupport(singer, battle, 'arena_mana_hymn'), null);
});

test('mana items: a head start of mana, and mana each turn', () => {
    const draught = makeUnit({ unitId: 'court_mage', star: 1, items: ['mana_draught'] }, 'player', 0, 0);
    assert.equal(draught.mp, 40);
    const cap = makeUnit({ unitId: 'court_mage', star: 1, items: ['crystal_capacitor'] }, 'player', 0, 0);
    assert.equal(cap.mp, 30);
    assert.equal(cap.mpRegen, 6);
    const battle = new TacticalBattle(field(), [cap]);
    battle.startTurn(cap);
    assert.equal(cap.mp, 36);
});

test('two Mystics give every ally 10 mana at the start; four add 2 mana a turn', () => {
    const at = (unitId, x) => ({ unitId, star: 1, x, y: 6 });
    const two = boardToUnits([at('royal_cleric', 0), at('poisoner', 1), at('raider', 2)], 'player');
    assert.equal(two[2].mp, 10);
    const four = boardToUnits([at('royal_cleric', 0), at('poisoner', 1), at('mourner', 2), at('spore_mother', 3), at('raider', 4)], 'player');
    assert.equal(four[4].mp, 10);
    assert.equal(four[4].mpRegen, 2);
});

test('items show as icons over the unit', () => {
    const u = makeUnit({ unitId: 'raider', star: 1, items: ['tempered_blade', 'mana_draught'] }, 'player', 0, 0);
    assert.deepEqual(u.tagIcons, ['tempered_blade', 'mana_potion']);
    assert.equal(makeUnit({ unitId: 'raider', star: 1 }, 'player', 0, 0).tagIcons.length, 0);
});

test('units outside the arena have no mana and keep their whole kit and MP regen', () => {
    const u = createUnit('Guard', 'kingdom_guard', 'player', 0, 0);
    assert.equal(u.mana, undefined);
    const mage = createUnit('Mage', 'shadow_mage', 'enemy', 0, 0);
    assert.ok(mage.abilities.length > 2);
    assert.ok(mage.mpRegen > 0);
});
