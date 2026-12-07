// The battle engine's opt-in switches for side modes (the Rift Arena): knockouts that are
// final, and a fight called a draw. Off by default, so the main game is unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { gridMap } from '../map-fixtures.mjs';
import { TacticalBattle, STATES } from '../../js/tactical/battle.js';
import { createUnit, isDead, isUnconscious } from '../../js/tactical/units.js';
import { inflictStatus } from '../../js/tactical/abilities.js';

const field = () => gridMap(Array.from({ length: 4 }, () => '.'.repeat(6)));

function duel() {
    const a = createUnit('A', 'kingdom_guard', 'player', 0, 0);
    const b = createUnit('B', 'goblin', 'enemy', 1, 0);
    const c = createUnit('C', 'goblin', 'enemy', 5, 3);
    for (const u of [a, b, c]) u.eva = 0;
    return { battle: new TacticalBattle(field(), [a, b, c]), a, b, c };
}

function knockOut(battle, target, source) {
    target.hp = 0;
    target.status.push('unconscious');
    battle._onDown(target, source);
}

test('by default a knockout leaves a body that can still be revived', () => {
    const { battle, a, b } = duel();
    knockOut(battle, b, a);
    assert.ok(isUnconscious(b));
    assert.ok(!isDead(b));
});

test('with koIsDeath a knockout is final', () => {
    const { battle, a, b } = duel();
    battle.koIsDeath = true;
    knockOut(battle, b, a);
    assert.ok(isDead(b));
    assert.ok(!isUnconscious(b));
});

test('with koIsDeath, Undying still saves a unit from a killing blow', () => {
    const { battle, a, b } = duel();
    battle.koIsDeath = true;
    inflictStatus(b, 'reraise', 99);
    battle._knockOut(b, a, 'attack');
    assert.equal(b.hp, 1);
    assert.ok(!isDead(b));
});

test('declareDraw ends the fight with no winner', () => {
    const { battle } = duel();
    battle.declareDraw();
    assert.equal(battle.state, STATES.BATTLE_OVER);
    assert.equal(battle.winner, 'draw');
});

test('a spell reflected onto a caster who also has Reflect does not bounce forever', async () => {
    const { resolveAbility } = await import('../../js/tactical/abilities.js');
    const a = createUnit('A', 'shadow_mage', 'player', 0, 0);
    const b = createUnit('B', 'shadow_mage', 'enemy', 1, 0);
    inflictStatus(a, 'reflect', 3);
    inflictStatus(b, 'reflect', 3);
    const r = resolveAbility(a, b, 'shadow_bolt', field());
    assert.ok(r);
});
