// Transmute (rest sites): one owned item becomes one of three others for the same slot, of its
// rarity or better, that its wearer can use. The offer is fixed once made.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { RunState } from '../../js/run/run-state.js';
import { EQUIPMENT, itemRarity, enchantLevel, baseItemKey } from '../../js/tactical/data/equipment.js';
import { ITEM_RARITIES } from '../../js/content/vocab.js';
import { runOptions, newProfile, buyUnlock } from '../../js/run/profile.js';
import { canOfferEquip } from '../../js/run/equip-options.js';

const newRun = (seed = 1, options) => RunState.create({ jobs: ['warden', 'evoker', 'runebow'], seed, ...(options ? { options } : {}) });

function restAt(run) {
    const id = run.reachable()[0];
    run.map.nodes[id].type = 'rest';
    run.enterNode(id);
}

const rank = (k) => ITEM_RARITIES.indexOf(itemRarity(k));

test('an equipped item is offered three others for its slot, as good or better, that its wearer can use', () => {
    // GIVEN: a run at a rest site, and a member wearing a weapon
    const run = newRun();
    restAt(run);
    const m = run.party[0];
    const from = m.appearance.weaponKey;
    assert.ok(from, 'starts with a weapon');

    // WHEN: the weapon is put up for transmuting
    const offer = run.transmuteOffer({ member: m.name, field: 'weaponKey' });

    // THEN: three different weapons the member can wield, none worse
    assert.equal(offer.choices.length, 3);
    assert.equal(new Set(offer.choices).size, 3);
    for (const k of offer.choices) {
        assert.equal(EQUIPMENT[k].slot, EQUIPMENT[from].slot);
        assert.ok(run.canEquip(m, k), k);
        assert.notEqual(baseItemKey(k), baseItemKey(from));
        assert.ok(rank(k) >= rank(from) && rank(k) <= rank(from) + 1, k);
    }
});

test('taking a choice swaps the item and uses up the rest; the offer can\'t be rerolled', () => {
    // GIVEN: an offer for an equipped weapon
    const run = newRun(2);
    restAt(run);
    const m = run.party[1];
    const offer = run.transmuteOffer({ member: m.name, field: 'weaponKey' });

    // WHEN: another item is tried, then the run is saved and reloaded
    const again = run.transmuteOffer({ member: run.party[0].name, field: 'weaponKey' });
    const loaded = RunState.deserialize(run.serialize());

    // THEN: the first offer stands
    assert.deepEqual(again, offer);
    assert.deepEqual(loaded.pending.transmute, offer);

    // WHEN: a choice is taken
    assert.ok(!run.transmute('not_offered'));
    assert.ok(run.transmute(offer.choices[0]));

    // THEN: it's worn, the old weapon is gone, and the rest is used
    assert.equal(m.appearance.weaponKey, offer.choices[0]);
    assert.ok(!run.inventory[offer.from]);
    assert.ok(run.pending.used);
    assert.ok(!run.train(), 'one rest, one choice');
});

test('training instead keeps the item; a bag item can be transmuted too, and an enchantment carries over', () => {
    // GIVEN: a rest with an offer made, and one with an enchanted item in the bag
    const run = newRun(3);
    restAt(run);
    const m = run.party[0];
    const from = m.appearance.weaponKey;
    run.transmuteOffer({ member: m.name, field: 'weaponKey' });
    assert.ok(run.train());
    assert.equal(m.appearance.weaponKey, from, 'training keeps the weapon');

    const run2 = newRun(4);
    restAt(run2);
    run2.addItem('iron_sword+1');
    const offer = run2.transmuteOffer({ item: 'iron_sword+1' });

    // WHEN: one is taken
    assert.ok(run2.transmute(offer.choices[0]));

    // THEN: the bag holds the new item, still +1
    assert.ok(!run2.inventory['iron_sword+1']);
    assert.equal(run2.inventory[offer.choices[0]], 1);
    assert.equal(enchantLevel(offer.choices[0]), 1);
    // AND: it's kept as the rest's new item, so the screen can offer to equip it
    assert.equal(run2.pending.itemGained, offer.choices[0]);
    assert.ok(canOfferEquip(run2, offer.choices[0]), 'someone can equip it now');
});

test('transmuting a worn item leaves it worn, with nothing new in the bag to equip', () => {
    const run = newRun(5);
    restAt(run);
    const m = run.party[0];
    const offer = run.transmuteOffer({ member: m.name, field: 'weaponKey' });
    assert.ok(run.transmute(offer.choices[0]));
    assert.equal(m.appearance.weaponKey, offer.choices[0]);
    assert.equal(run.pending.itemGained, undefined);
});

test('transmuting needs a rest and an owned item, and never shifts the run\'s own rolls', () => {
    // GIVEN: two copies of a run
    const a = newRun(5), b = newRun(5);
    assert.equal(a.transmuteOffer({ item: 'iron_sword' }), null, 'not outside a rest');
    restAt(a); restAt(b);
    assert.equal(a.transmuteOffer({ item: 'not_owned' }), null);

    // WHEN: one makes an offer and the other doesn't
    a.transmuteOffer({ member: a.party[0].name, field: 'weaponKey' });

    // THEN: their run streams still match
    assert.equal(a.rng.state, b.rng.state);
});

test('with Master Trainer, transmuting also gives everyone XP; Forge Hammer offers four, up to two rarities better', () => {
    const p = newProfile();
    p.renown = 999;
    buyUnlock(p, 'drillmaster');
    const run = newRun(6, runOptions(p));
    restAt(run);
    const before = run.party.map(m => m.xp + m.level * 100);
    const offer = run.transmuteOffer({ member: run.party[0].name, field: 'weaponKey' });
    run.transmute(offer.choices[0]);
    run.party.forEach((m, i) => assert.ok(m.xp + m.level * 100 > before[i]));

    const forged = newRun(7);
    forged.addRelic('forge_hammer');
    restAt(forged);
    const from = forged.party[0].appearance.weaponKey;
    const big = forged.transmuteOffer({ member: forged.party[0].name, field: 'weaponKey' });
    assert.equal(big.choices.length, 4);
    assert.ok(big.choices.every(k => rank(k) <= rank(from) + 2));
});
