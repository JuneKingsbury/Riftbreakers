// Shoves and pulls (forced-move.js): a hit with `shove` moves the target along the main axis.
// Into a pit it falls out of the battle, into a wall it takes a slam, down a long drop it takes
// fall damage, and a boss teeters instead of falling.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { gridMap } from '../map-fixtures.mjs';
import { createUnit } from '../../js/tactical/units.js';
import { TacticalBattle } from '../../js/tactical/battle.js';
import { runRealtimeBattle } from '../../js/tactical/realtime.js';
import { shove, predictShove, nearEdge, stepOutcome, SLAM_FRAC, FALL_FRAC, BOSS_FALL_FRAC } from '../../js/tactical/forced-move.js';
import { ABILITIES } from '../../js/tactical/abilities.js';
import { planEnemyTurn } from '../../js/tactical/enemy-ai.js';

const mk = (name, job, team, x, y, extra = {}) => Object.assign(createUnit(name, job, team, x, y), { eva: 0, ...extra });

function withRandom(value, fn) {
    const orig = Math.random;
    Math.random = () => value;
    try { return fn(); } finally { Math.random = orig; }
}

test('a shove moves the target a tile away along the main axis', () => {
    // GIVEN: a fighter beside an enemy on open ground
    const map = gridMap(['......']);
    const hero = mk('Hero', 'stoneshaper', 'player', 1, 0);
    const foe = mk('Foe', 'goblin', 'enemy', 2, 0);
    const battle = new TacticalBattle(map, [hero, foe]);

    // WHEN: it's shoved one tile
    const r = shove(battle, hero, foe, 1, hero, 10);

    // THEN: it slid one tile east
    assert.deepEqual([r.moved, foe.x, foe.y], [1, 3, 0]);
});

test('into a wall, another unit or the map edge, a shove slams for extra damage instead', () => {
    // GIVEN: an enemy with a wall behind it, and one at the map edge
    const map = gridMap(['..#', '...']);
    const hero = mk('Hero', 'stoneshaper', 'player', 0, 0);
    const foe = mk('Foe', 'goblin', 'enemy', 1, 0, { hp: 100, maxHp: 100 });
    const edge = mk('Edge', 'goblin', 'enemy', 2, 1, { hp: 100, maxHp: 100 });
    const battle = new TacticalBattle(map, [hero, foe, edge]);

    // WHEN: both are shoved after a 40-damage hit
    const a = shove(battle, hero, foe, 1, hero, 40);
    const b = shove(battle, hero, edge, 1, { x: 1, y: 1 }, 40);

    // THEN: neither moved, and each took a quarter of the hit again
    assert.ok(a.slammed && b.slammed);
    assert.equal(foe.hp, 100 - 40 * SLAM_FRAC);
    assert.equal(edge.x, 2);
});

test('into a pit, a chasm or lava, the target falls out of the battle for good', () => {
    for (const row of ['.._.', '..v.', '..L.']) {
        // GIVEN: an enemy at the lip
        const map = gridMap([row]);
        const hero = mk('Hero', 'stoneshaper', 'player', 0, 0);
        const foe = mk('Foe', 'goblin', 'enemy', 1, 0);
        const battle = new TacticalBattle(map, [hero, foe]);
        assert.ok(nearEdge(map, [hero], foe), `${row}: near the edge`);
        assert.ok(predictShove(map, [hero, foe], foe, 1, hero).fell, 'predicted');

        // WHEN: it's shoved
        const r = shove(battle, hero, foe, 1, hero, 5);

        // THEN: it's gone, counted as a fall
        assert.ok(r.fell, row);
        assert.ok(foe.status.includes('dead'));
        assert.equal(battle.stats.falls.length, 1);
    }
});

test('a drop of two levels or more hurts; a boss teeters at a pit instead of falling', () => {
    // GIVEN: an enemy on a ledge three levels up, and a boss at a pit
    const map = gridMap(['....', '.._.'], ['3300', '0000']);
    const hero = mk('Hero', 'stoneshaper', 'player', 0, 0);
    const foe = mk('Foe', 'goblin', 'enemy', 1, 0, { hp: 100, maxHp: 100 });
    const boss = mk('Boss', 'orc_captain', 'enemy', 1, 1, { hp: 200, maxHp: 200, isBoss: true });
    const hero2 = mk('Hero2', 'stoneshaper', 'player', 0, 1);
    const battle = new TacticalBattle(map, [hero, foe, boss, hero2]);

    // WHEN: both are shoved
    shove(battle, hero, foe, 1, hero, 0);
    const r = shove(battle, hero2, boss, 1, hero2, 0);

    // THEN: the ledge fall cost 2 levels' worth; the boss stayed and lost a quarter
    assert.equal(foe.z, 0);
    assert.equal(foe.hp, 100 - Math.round(100 * FALL_FRAC * 2));
    assert.ok(!r.fell && boss.x === 1);
    assert.equal(boss.hp, 200 - 200 * BOSS_FALL_FRAC);
});

test('a pull drags the target toward the origin and stops beside it', () => {
    // GIVEN: an enemy three tiles from the centre of a pull
    const map = gridMap(['......']);
    const caster = mk('C', 'riftcaller', 'player', 0, 0);
    const foe = mk('Foe', 'goblin', 'enemy', 4, 0);
    const battle = new TacticalBattle(map, [caster, foe]);

    // WHEN: it's pulled two tiles toward (1, 0)
    shove(battle, caster, foe, -5, { x: 1, y: 0 }, 10);

    // THEN: it stops right beside the centre
    assert.equal(foe.x, 2);
});

test('Stone Fist shoves on a hit, through the battle; a miss shoves no one', () => {
    // GIVEN: a Stoneshaper beside an enemy at the lip of a pit
    assert.equal(ABILITIES.stone_fist.shove, 1);
    const map = gridMap(['.._.']);
    const hero = mk('Hero', 'stoneshaper', 'player', 0, 0, { atk: 5 });
    const foe = mk('Foe', 'goblin', 'enemy', 1, 0, { hp: 500, maxHp: 500 });
    const battle = new TacticalBattle(map, [hero, foe]);

    // WHEN: it lands
    withRandom(0.5, () => battle.applyEnemyAbility(hero, 'stone_fist', 1, 0));

    // THEN: the enemy fell in, and the fight is won
    assert.ok(foe.status.includes('dead'));
    assert.equal(battle.winner, 'player');
});

test('the enemy AI goes for a shove into a pit, and both AIs see the danger', () => {
    // GIVEN: a boar beside a player at the lip of a pit
    const map = gridMap(['...._.']);
    const boar = mk('Boar', 'boar', 'enemy', 2, 0, { abilities: ['attack', 'boar_charge'] });
    const hero = mk('Hero', 'evoker', 'player', 3, 0, { hp: 999, maxHp: 999 });
    const battle = new TacticalBattle(map, [boar, hero]);

    // WHEN: the boar plans its turn
    const plan = planEnemyTurn(boar, battle);

    // THEN: it charges the hero off the edge
    assert.equal(plan.act.ability, 'boar_charge');
    assert.deepEqual(stepOutcome(map, [boar], hero, 1, 0), { kind: 'fall' });
});

test('a realtime battle on a map with a pit still finishes', () => {
    const map = gridMap(['.....', '.._..', '.....']);
    const units = [mk('A', 'stoneshaper', 'player', 0, 1), mk('B', 'marshal', 'player', 0, 0),
        mk('E', 'goblin', 'enemy', 4, 1), mk('F', 'boar', 'enemy', 4, 0, { abilities: ['attack', 'boar_charge'] })];
    const battle = new TacticalBattle(map, units);
    runRealtimeBattle(battle, {});
    assert.ok(battle.winner, 'someone won');
});
