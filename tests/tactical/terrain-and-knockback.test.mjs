// Gear and skills that move enemies or the ground under them:
//   - knockback weapons shove what they hit, only as often as their chance comes up; bows and
//     crossbows also from range, mauls only in melee. Ironshod Boots can't be moved.
//   - Hook and Haul pulls a distant enemy in beside its user.
//   - terrain that rises (Stone Spike, Thicket Snare) skips occupied tiles and crumbles back
//     after the caster's turns run out, or as soon as the caster is down;
//   - terrain that sinks (Landslide, Sinkhole) breaks walls or lowers the ground under units,
//     but never opens a pit and never touches water.
// Rolls are pinned with Math.random. Units have no evasion, so only the shove roll varies.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { gridMap } from '../map-fixtures.mjs';
import { createUnit } from '../../js/tactical/units.js';
import { TacticalBattle } from '../../js/tactical/battle.js';
import { runRealtimeBattle } from '../../js/tactical/realtime.js';
import { blockAt, columnTop, getCell } from '../../js/tactical/battle-map.js';
import { planEnemyTurn } from '../../js/tactical/enemy-ai.js';
import { EQUIPMENT } from '../../js/tactical/data/equipment.js';

const mk = (name, job, team, x, y, extra = {}) => Object.assign(createUnit(name, job, team, x, y), { eva: 0, ...extra });
// A unit wearing `item`: its passives and granted skills, as equipping it would give.
const wearing = (item, extra = {}) => ({
    bonusPassives: [...(EQUIPMENT[item].grantsPassive ?? [])],
    abilities: ['attack', ...(EQUIPMENT[item].grants ?? [])],
    ...extra,
});

function withRandom(value, fn) {
    const orig = Math.random;
    Math.random = () => value;
    try { return fn(); } finally { Math.random = orig; }
}

// Casts as the AI does; a charged spell is let go at once.
function cast(battle, unit, key, x, y) {
    battle.applyEnemyAbility(unit, key, x, y);
    if (unit._charging) {
        unit._charging.ct = unit._charging.needed;
        battle.checkAndFireCharges();
    }
}

// The four tiles next to (x, y).
const around = (x, y) => [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];

test('a knockback maul shoves only when its chance comes up', () => {
    for (const [roll, expectedX] of [[0.1, 3], [0.9, 2]]) {
        // GIVEN: a fighter with a Ram's Horn Maul beside a sturdy enemy
        const map = gridMap(['......']);
        const hero = mk('Hero', 'stoneshaper', 'player', 1, 0, wearing('rams_horn_maul'));
        const foe = mk('Foe', 'goblin', 'enemy', 2, 0, { hp: 500, maxHp: 500 });
        const battle = new TacticalBattle(map, [hero, foe]);

        // WHEN: it strikes, with the roll under or over the maul's 30%
        withRandom(roll, () => battle.applyEnemyAbility(hero, 'attack', 2, 0));

        // THEN: the enemy was shoved a tile only on the lucky roll
        assert.ok(foe.hp < 500, 'the blow landed');
        assert.equal(foe.x, expectedX, `roll ${roll}`);
    }
});

test('a knockback bow shoves from range; a knockback maul does not', () => {
    // GIVEN: an archer with a Gale Longbow, and a brawler with a Ram's Horn Maul, each three
    // tiles from an enemy
    const map = gridMap(['.........', '.........']);
    const archer = mk('Archer', 'runebow', 'player', 0, 0, wearing('gale_longbow', { abilities: ['attack', 'long_shot'] }));
    const brawler = mk('Brawler', 'stoneshaper', 'player', 0, 1, wearing('rams_horn_maul', { abilities: ['attack', 'rock_toss'] }));
    const shot = mk('Shot', 'goblin', 'enemy', 3, 0, { hp: 500, maxHp: 500 });
    const thrown = mk('Thrown', 'goblin', 'enemy', 3, 1, { hp: 500, maxHp: 500 });
    const battle = new TacticalBattle(map, [archer, brawler, shot, thrown]);

    // WHEN: both hit from range with every roll coming up
    withRandom(0, () => {
        battle.applyEnemyAbility(archer, 'long_shot', 3, 0);
        battle.applyEnemyAbility(brawler, 'rock_toss', 3, 1);
    });

    // THEN: the arrow knocked its target back; the thrown stone didn't
    assert.equal(shot.x, 4);
    assert.ok(thrown.hp < 500, 'the stone hit');
    assert.equal(thrown.x, 3);
});

test('Ironshod Boots keep their wearer in place against a sure shove', () => {
    // GIVEN: an enemy in Ironshod Boots at the lip of a pit
    const map = gridMap(['.._.']);
    const hero = mk('Hero', 'stoneshaper', 'player', 0, 0, { abilities: ['attack', 'stone_fist'] });
    const foe = mk('Foe', 'goblin', 'enemy', 1, 0, wearing('ironshod_boots', { hp: 500, maxHp: 500 }));
    const battle = new TacticalBattle(map, [hero, foe]);

    // WHEN: Stone Fist lands
    withRandom(0.5, () => battle.applyEnemyAbility(hero, 'stone_fist', 1, 0));

    // THEN: it didn't budge, and is still in the fight
    assert.equal(foe.x, 1);
    assert.ok(!foe.status.includes('dead'));
});

test('the Hooked Shield hauls a distant enemy in beside its bearer', () => {
    // GIVEN: a guard with a Hooked Shield four tiles from an enemy archer
    const map = gridMap(['.......']);
    const guard = mk('Guard', 'warlord', 'player', 0, 0, wearing('hooked_shield'));
    const archer = mk('Archer', 'raider_archer', 'enemy', 4, 0, { hp: 500, maxHp: 500 });
    const battle = new TacticalBattle(map, [guard, archer]);

    // WHEN: the guard uses the shield's Hook and Haul
    withRandom(0.5, () => battle.applyEnemyAbility(guard, 'hook_and_haul', 4, 0));

    // THEN: the archer was dragged three tiles, to the guard's side
    assert.equal(archer.x, 1);
});

test('stone pillars rise on the empty tiles around the target, never under anyone', () => {
    // GIVEN: an Earthshaker, a target with another enemy beside it, on open ground
    const map = gridMap(['.......', '.......', '.......']);
    const caster = mk('Shaker', 'earthshaker', 'player', 0, 1, { abilities: ['attack', 'stone_spike'], mp: 99, maxMp: 99 });
    const foe = mk('Foe', 'goblin', 'enemy', 4, 1, { hp: 500, maxHp: 500 });
    const buddy = mk('Buddy', 'goblin', 'enemy', 5, 1, { hp: 500, maxHp: 500 });
    const battle = new TacticalBattle(map, [caster, foe, buddy]);

    // WHEN: Stone Spike lands on the target
    withRandom(0.5, () => cast(battle, caster, 'stone_spike', 4, 1));

    // THEN: the three free tiles around it are two-block pillars, impassable, and the target's
    // and its neighbour's tiles are untouched
    for (const [x, y] of [[3, 1], [4, 0], [4, 2]]) {
        assert.equal(columnTop(map, x, y), 2, `pillar at ${x},${y}`);
        assert.ok(!getCell(map, x, y).passable);
    }
    assert.equal(columnTop(map, 4, 1), 0, 'not under the target');
    assert.equal(columnTop(map, 5, 1), 0, 'not under its neighbour');
    assert.equal(foe.z, 0);
});

test('raised terrain crumbles back after the caster\'s turns, or as soon as the caster is down', () => {
    // GIVEN: hedges grown around an enemy by a Thornseed Pouch (3 turns)
    const setup = () => {
        const map = gridMap(['.......', '.......', '.......']);
        const druid = mk('Druid', 'evoker', 'player', 0, 1, wearing('thornseed_pouch', { mp: 99, maxMp: 99 }));
        const foe = mk('Foe', 'goblin', 'enemy', 4, 1, { hp: 500, maxHp: 500 });
        const battle = new TacticalBattle(map, [druid, foe]);
        withRandom(0.5, () => cast(battle, druid, 'thicket_snare', 4, 1));
        assert.equal(blockAt(map, 3, 1, 1), 'hedge', 'grown');
        return { map, druid, foe, battle };
    };

    // WHEN: the caster takes three turns
    const a = setup();
    a.battle.startTurn(a.foe);
    a.battle.startTurn(a.druid);
    a.battle.startTurn(a.druid);
    // THEN: other units' turns don't count; two of the caster's leave it standing...
    for (const [x, y] of around(4, 1)) assert.equal(columnTop(a.map, x, y), 2, 'still standing');
    a.battle.startTurn(a.druid);
    // ...and the third brings the ground back exactly as it was
    for (const [x, y] of around(4, 1)) {
        assert.equal(columnTop(a.map, x, y), 0);
        assert.equal(blockAt(a.map, x, y, 0), 'grass');
    }

    // WHEN: instead the caster is knocked out
    const b = setup();
    b.druid.hp = 0;
    b.druid.status.push('unconscious');
    b.battle.startTurn(b.foe);
    // THEN: the hedges are gone on the next turn anyone takes
    for (const [x, y] of around(4, 1)) assert.equal(columnTop(b.map, x, y), 0);
});

test('Landslide brings walls down to rubble, and leaves water alone', () => {
    // GIVEN: an enemy between a wall and a pool
    const map = gridMap(['.......', '...#e~.', '.......'].map(r => r.replace('e', '.')));
    const caster = mk('Shaker', 'earthshaker', 'player', 0, 1, { abilities: ['attack', 'landslide'], mp: 99, maxMp: 99 });
    const foe = mk('Foe', 'goblin', 'enemy', 4, 1, { hp: 500, maxHp: 500 });
    const battle = new TacticalBattle(map, [caster, foe]);

    // WHEN: Landslide lands on it
    withRandom(0.5, () => cast(battle, caster, 'landslide', 4, 1));

    // THEN: the wall is gone, its ground is rubble you can walk on, and the water is still water
    assert.equal(columnTop(map, 3, 1), 0);
    assert.equal(blockAt(map, 3, 1, 0), 'rubble');
    assert.ok(getCell(map, 3, 1).passable);
    assert.equal(blockAt(map, 5, 1, 0), 'water');
});

test('a Sinkhole drops raised ground and whoever stands on it a level, and never opens a pit', () => {
    // GIVEN: one enemy on a two-level rise, another on flat ground beside it
    const map = gridMap(['......'], ['000200']);
    const caster = mk('Caster', 'evoker', 'player', 0, 0, wearing('earthcaller_horn', { mp: 99, maxMp: 99 }));
    const high = mk('High', 'goblin', 'enemy', 3, 0, { z: 2, hp: 500, maxHp: 500 });
    const low = mk('Low', 'goblin', 'enemy', 4, 0, { hp: 500, maxHp: 500 });
    const battle = new TacticalBattle(map, [caster, high, low]);

    // WHEN: the Sinkhole opens under them
    withRandom(0.5, () => cast(battle, caster, 'sinkhole', 3, 0));

    // THEN: the rise sank a level with its enemy on it; the flat ground turned to mud but is
    // still there to stand on
    assert.equal(columnTop(map, 3, 0), 1);
    assert.equal(high.z, 1);
    assert.equal(blockAt(map, 4, 0, 0), 'mud');
    assert.ok(getCell(map, 4, 0).passable, 'no pit');
    assert.equal(low.z, 0);
});

test('the Shieldbearer shoves a hero standing at the lip of a pit', () => {
    // GIVEN: a Palace Shieldbearer beside a hero at the edge of a pit
    const map = gridMap(['...._.']);
    const guard = mk('Shieldbearer', 'palace_shieldbearer', 'enemy', 2, 0);
    const hero = mk('Hero', 'evoker', 'player', 3, 0, { hp: 999, maxHp: 999 });
    const battle = new TacticalBattle(map, [guard, hero]);

    // WHEN: it plans its turn
    const plan = planEnemyTurn(guard, battle);

    // THEN: it goes for the shove
    assert.equal(plan.act.ability, 'shield_shove');
});

test('a realtime battle full of pillars, pulls and shoves still finishes', () => {
    const map = gridMap(['........', '...__...', '........']);
    const units = [
        mk('Shaker', 'earthshaker', 'player', 0, 1, { abilities: ['attack', 'stone_spike', 'landslide'] }),
        mk('Guard', 'warlord', 'player', 0, 0, wearing('hooked_shield')),
        mk('Warden', 'orc_captain', 'enemy', 7, 1, { abilities: ['attack', 'crystal_slam'] }),
        mk('Bearer', 'palace_shieldbearer', 'enemy', 7, 0),
    ];
    const battle = new TacticalBattle(map, units);
    runRealtimeBattle(battle, {});
    assert.ok(battle.winner, 'someone won');
});
