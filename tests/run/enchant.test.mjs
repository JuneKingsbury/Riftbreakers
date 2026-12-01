// Enchanted items: items are very rarely found already enchanted (+1 or +2), and Transmute at a
// rest site carries an enchantment over (see transmute.test.mjs). An enchanted item is an ordinary item key ('x+1'), so it
// equips, sells, saves and fights like any other.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { RunState, FOUND_ENCHANT_CHANCE, ELITE_ENCHANT_MULT } from '../../js/run/run-state.js';
import {
    EQUIPMENT, MAX_ENCHANT, equipmentStatBonuses, baseItemKey, enchantLevel, enchantedKey, canEnchant, itemPrice, itemName,
} from '../../js/tactical/data/equipment.js';
import { runOptions, newProfile, buyUnlock } from '../../js/run/profile.js';

const newRun = (seed = 1, options) => RunState.create({ jobs: ['warden', 'evoker', 'runebow'], seed, ...(options ? { options } : {}) });

function restAt(run) {
    const id = run.reachable()[0];
    run.map.nodes[id].type = 'rest';
    run.enterNode(id);
}

test('enchanted keys name their base item and level', () => {
    assert.equal(baseItemKey('iron_sword+2'), 'iron_sword');
    assert.equal(baseItemKey('iron_sword'), 'iron_sword');
    assert.equal(enchantLevel('iron_sword+1'), 1);
    assert.equal(enchantLevel('iron_sword'), 0);
    assert.equal(enchantedKey('iron_sword+1', 2), 'iron_sword+2');
    assert.equal(itemName('iron_sword+1'), 'Iron Sword +1');
    assert.ok(canEnchant('iron_sword+1'));
    assert.ok(!canEnchant(`iron_sword+${MAX_ENCHANT}`));
    assert.ok(!canEnchant('not_an_item'));
});

test('each enchant level raises an item\'s stats and keeps what it is', () => {
    const base = EQUIPMENT.iron_sword, plus1 = EQUIPMENT['iron_sword+1'], plus2 = EQUIPMENT['iron_sword+2'];
    assert.ok(plus1.atk > base.atk && plus2.atk > plus1.atk);
    for (const f of ['slot', 'type', 'rarity']) assert.equal(plus2[f], base[f], f);
    // An item granting an ability still grants it, and even an item without combat stats improves.
    assert.deepEqual(EQUIPMENT['lantern+1'].grants, EQUIPMENT.lantern.grants);
    assert.ok((EQUIPMENT['lantern+1'].maxHp || 0) > (EQUIPMENT.lantern.maxHp || 0));
    // No item loses a stat, and movement and speed never change.
    for (const key of Object.keys(EQUIPMENT)) {
        const a = EQUIPMENT[key], b = EQUIPMENT[`${key}+2`];
        for (const s of ['atk', 'def', 'mat', 'mdf', 'maxHp', 'maxMp']) assert.ok((b[s] || 0) >= (a[s] || 0), `${key} ${s}`);
        for (const s of ['spd', 'move', 'eva']) assert.equal(b[s] || 0, a[s] || 0, `${key} ${s}`);
    }
});

test('enchanted variants never appear in loops over the item list', () => {
    assert.ok(Object.keys(EQUIPMENT).every(k => enchantLevel(k) === 0));
    assert.ok(EQUIPMENT['iron_sword+1'], 'but can be looked up');
});

test('enchanted items sell for more, and equip, unequip and sell like any other', () => {
    assert.ok(itemPrice('iron_sword+1') > itemPrice('iron_sword'));
    assert.ok(itemPrice('iron_sword+2') > itemPrice('iron_sword+1'));
    const run = newRun();
    const m = run.party[1];
    run.addItem('wooden_wand+2');
    assert.ok(run.equip(m.name, 'weaponKey', 'wooden_wand+2'));
    assert.equal(m.appearance.weaponKey, 'wooden_wand+2');
    assert.ok(run.equip(m.name, 'weaponKey', null));
    assert.equal(run.inventory['wooden_wand+2'], 1);
    assert.ok(run.sellPrice('wooden_wand+2') > run.sellPrice('wooden_wand'));
});

test('an enchanted item survives saving and loading', () => {
    const run = newRun();
    restAt(run);
    const armor = run.party[0].appearance.armorKey;
    run.party[0].appearance.armorKey = enchantedKey(armor, 1);
    run.addItem('iron_sword+1');
    const loaded = RunState.deserialize(run.serialize());
    assert.equal(enchantLevel(loaded.party[0].appearance.armorKey), 1);
    assert.equal(loaded.inventory['iron_sword+1'], 1);
});

test('items are only rarely found already enchanted, and more often from elites and bosses', () => {
    const run = newRun(7);
    const N = 20000;
    const share = (kind) => {
        const counts = [0, 0, 0];
        for (let i = 0; i < N; i++) counts[enchantLevel(run._maybeEnchant('iron_sword', kind))]++;
        return counts.map(c => c / N);
    };
    const normal = share('normal'), elite = share('elite');
    const near = (x, want, tol) => assert.ok(Math.abs(x - want) < tol, `${x} not near ${want}`);
    near(normal[1], FOUND_ENCHANT_CHANCE.plus1, 0.006);
    near(normal[2], FOUND_ENCHANT_CHANCE.plus2, 0.002);
    near(elite[1], FOUND_ENCHANT_CHANCE.plus1 * ELITE_ENCHANT_MULT, 0.01);
    near(elite[2], FOUND_ENCHANT_CHANCE.plus2 * ELITE_ENCHANT_MULT, 0.003);

    // The same seed always finds the same items.
    const a = newRun(11), b = newRun(11);
    assert.deepEqual(a._rollItems({ common: 1 }, 40, 'boss'), b._rollItems({ common: 1 }, 40, 'boss'));
});
