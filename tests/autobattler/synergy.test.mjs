// Traits: distinct units count, the highest breakpoint applies, and the bonuses show up on
// the battle units (stats, statuses, passives, triggers).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { activeTraits, traitEffectsFor } from '../../js/autobattler/synergy.js';
import { boardToUnits, makeUnit } from '../../js/autobattler/build.js';
import { UNIT_BY_ID } from '../../js/autobattler/data/units.js';

const at = (unitId, x, star = 1) => ({ unitId, star, x, y: 6 });

test('copies of the same unit count once', () => {
    const traits = activeTraits([at('squire', 0), at('squire', 1), at('squire', 2)]);
    const kingdom = traits.find(t => t.id === 'kingdom');
    assert.equal(kingdom.count, 1);
    assert.equal(kingdom.tier, -1);
    assert.equal(kingdom.next, 2);
});

test('the highest breakpoint reached applies', () => {
    const board = ['squire', 'crossbowman', 'kingdom_guard', 'court_mage'].map((id, i) => at(id, i));
    const kingdom = activeTraits(board).find(t => t.id === 'kingdom');
    assert.equal(kingdom.count, 4);
    assert.equal(kingdom.tier, 1);
});

test('own effects only reach units with the trait, team effects reach everyone', () => {
    const board = ['grove_warden', 'spore_mother', 'squire'].map((id, i) => at(id, i));
    const traits = activeTraits(board);
    // Two Mystics: Regen for the whole side. Wildwood 2: Regen for Wildwood only (same status).
    const squireFx = traitEffectsFor(UNIT_BY_ID.squire, traits).map(e => e.traitId);
    assert.deepEqual(squireFx, ['mystic']);
    const wardenFx = traitEffectsFor(UNIT_BY_ID.grove_warden, traits).map(e => e.traitId).sort();
    assert.deepEqual(wardenFx, ['mystic', 'wildwood']);
});

test('trait bonuses land on the battle units', () => {
    // Crystal 2: +4 DEF/MDF for Crystal units.
    const board = [at('crystal_bat', 0), at('shard_spider', 1), at('squire', 2)];
    const plain = makeUnit({ unitId: 'crystal_bat', star: 1 }, 'player', 0, 6);
    const [bat, , squire] = boardToUnits(board, 'player');
    assert.equal(bat.def, plain.def + 4);
    assert.equal(squire.def, makeUnit({ unitId: 'squire', star: 1 }, 'player', 0, 6).def);

    // Void 2: lifesteal passive; Raiders 2: a kill trigger; Kingdom 2: Protect.
    const [walker] = boardToUnits([at('void_walker', 0), at('shadow_archer', 1)], 'player');
    assert.ok(walker.bonusPassives.includes('relic_lifesteal'));
    const [raider] = boardToUnits([at('raider', 0), at('goblin', 1)], 'player');
    assert.ok(raider.triggers.some(t => t.on === "kill" && t.ct === 50));
    const [sq] = boardToUnits([at('squire', 0), at('crossbowman', 1)], 'player');
    assert.ok(sq.status.includes('protect'));
});

test('the enemy board is turned around into the top half', () => {
    const [u] = boardToUnits([{ unitId: 'squire', star: 1, x: 1, y: 5 }], 'enemy');
    assert.deepEqual([u.x, u.y], [6, 2]);
    assert.equal(u.team, 'enemy');
    assert.ok(u.fixedSprite);
});
