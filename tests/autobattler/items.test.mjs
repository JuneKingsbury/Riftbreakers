// Arena items: the data only uses what the game has, picks come on schedule, and equipped
// items follow their unit through moves, merges and sales, change the battle unit, and
// gear the AI's boards the same way a player's would be.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { ITEMS, ITEM_BY_ID } from '../../js/autobattler/data/items.js';
import { ROLES } from '../../js/autobattler/data/traits.js';
import { UNITS } from '../../js/autobattler/data/units.js';
import { isItemRound, itemPicksBy, itemTierFor, rollItemOffer, gearOpponent } from '../../js/autobattler/items.js';
import {
    newRun, startRound, applyOutcome, buy, sell, move, findUnit, fillBoard, canFight,
    chooseItem, equipItem, unequipItem, serialize, deserialize,
} from '../../js/autobattler/state.js';
import { makeUnit, buildFight } from '../../js/autobattler/build.js';
import { RealtimeBattle } from '../../js/tactical/realtime.js';
import { TacticalBattle } from '../../js/tactical/battle.js';
import { generateArena } from '../../js/autobattler/arena.js';
import { ABILITIES } from '../../js/tactical/data-registry.js';
import { STATUSES } from '../../js/content/vocab.js';
import { ITEM_CHOICES } from '../../js/autobattler/data/economy.js';
import { Rng } from '../../js/run/rng.js';

const MANIFEST = JSON.parse(readFileSync(new URL('../../skins/16x16_tiny_world/manifest.json', import.meta.url), 'utf8'));
const cheapId = UNITS.find(u => u.cost === 1).id;

// A run in its first item round (2) with one unit on the board and the pick still open.
function atFirstPick(seed = 1) {
    const s = newRun(seed);
    s.gold = 999;
    s.shop = s.shop.map(() => ({ unitId: cheapId }));
    buy(s, 0);
    fillBoard(s);
    applyOutcome(s, 'win');
    startRound(s);
    return s;
}

test('every item is well formed and only uses existing passives, statuses and icons', () => {
    assert.equal(new Set(ITEMS.map(i => i.id)).size, ITEMS.length);
    for (const it of ITEMS) {
        assert.ok([1, 2].includes(it.tier), it.id);
        assert.ok(it.name && it.desc, it.id);
        assert.ok(MANIFEST.sprites.items.includes(it.icon), `${it.id}: icon ${it.icon}`);
        assert.ok(it.suits.length && it.suits.every(r => ROLES[r]), `${it.id}: suits`);
        for (const p of it.fx.passives ?? []) assert.ok(ABILITIES[p]?.slot, `${it.id}: passive ${p}`);
        for (const st of it.fx.statuses ?? []) assert.ok(STATUSES[st.status], `${it.id}: status ${st.status}`);
        for (const t of it.fx.triggers ?? []) assert.ok(['kill', 'allyDown', 'enemyDown', 'hpBelow'].includes(t.on), `${it.id}: trigger ${t.on}`);
    }
});

test('each tier has enough items for a full pick, and every role has items made for it', () => {
    for (const tier of [1, 2]) {
        const of = ITEMS.filter(i => i.tier === tier);
        assert.ok(of.length >= ITEM_CHOICES, `tier ${tier}`);
        for (const role of Object.keys(ROLES)) assert.ok(of.some(i => i.suits.includes(role)), `tier ${tier}: ${role}`);
    }
});

test('picks come every third round from round 2, major items from round 8', () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].filter(isItemRound), [2, 5, 8]);
    assert.deepEqual([1, 2, 4, 5, 8, 14].map(itemPicksBy), [0, 1, 1, 2, 3, 5]);
    assert.equal(itemTierFor(5), 1);
    assert.equal(itemTierFor(8), 2);
    const offer = rollItemOffer(new Rng(3), 8);
    assert.equal(new Set(offer).size, ITEM_CHOICES);
    assert.ok(offer.every(id => ITEM_BY_ID[id].tier === 2));
});

test('an item round opens a pick that must be made before the fight', () => {
    const s = atFirstPick();
    assert.equal(s.round, 2);
    assert.equal(s.itemOffer.choices.length, ITEM_CHOICES);
    assert.equal(canFight(s).ok, false);
    const want = s.itemOffer.choices[1];
    assert.deepEqual(chooseItem(s, 1), { ok: true, item: want });
    assert.deepEqual(s.items, [want]);
    assert.equal(s.itemOffer, null);
    assert.ok(canFight(s).ok);
    assert.equal(chooseItem(s, 0).ok, false);
    // Round 3 has no pick.
    applyOutcome(s, 'win');
    startRound(s);
    assert.equal(s.itemOffer, null);
});

test('equipping moves an item from the inventory onto a unit, up to three different ones', () => {
    const s = atFirstPick();
    const uid = s.board[0].uid;
    s.items = ['tempered_blade', 'tempered_blade', 'boots_of_haste', 'strikers_band', 'blight_ward'];
    assert.ok(equipItem(s, 0, uid).ok);
    assert.equal(equipItem(s, 0, uid).reason, 'It already has one of those.');
    assert.ok(equipItem(s, 1, uid).ok);
    assert.ok(equipItem(s, 1, uid).ok);
    assert.deepEqual(s.board[0].items, ['tempered_blade', 'boots_of_haste', 'strikers_band']);
    assert.match(equipItem(s, 1, uid).reason, /at most 3/);
    assert.deepEqual(s.items, ['tempered_blade', 'blight_ward']);
    // Taking one off puts it back.
    assert.ok(unequipItem(s, uid, 1).ok);
    assert.deepEqual(s.board[0].items, ['tempered_blade', 'strikers_band']);
    assert.deepEqual(s.items, ['tempered_blade', 'blight_ward', 'boots_of_haste']);
});

test('items stay with a unit moved between the board and the bench', () => {
    const s = atFirstPick();
    const uid = s.board[0].uid;
    s.items = ['tempered_blade'];
    equipItem(s, 0, uid);
    move(s, uid, { bench: 3 });
    assert.deepEqual(findUnit(s, uid).unit.items, ['tempered_blade']);
    move(s, uid, { board: true, x: 1, y: 6 });
    assert.deepEqual(findUnit(s, uid).unit.items, ['tempered_blade']);
});

test('selling a unit returns its items', () => {
    const s = atFirstPick();
    const uid = s.board[0].uid;
    s.items = ['tempered_blade', 'blight_ward'];
    equipItem(s, 0, uid);
    equipItem(s, 0, uid);
    assert.deepEqual(sell(s, uid).items, ['tempered_blade', 'blight_ward']);
    assert.deepEqual(s.items, ['tempered_blade', 'blight_ward']);
});

test('a merge pools the copies\' items on the merged unit, and the overflow goes back', () => {
    const s = atFirstPick();
    s.itemOffer = null;
    s.shop = s.shop.map(() => ({ unitId: cheapId }));
    buy(s, 0);
    const [a, b] = [s.board[0], s.bench.find(Boolean)];
    s.items = ['tempered_blade', 'boots_of_haste', 'strikers_band', 'blight_ward', 'tempered_blade'];
    equipItem(s, 0, a.uid); equipItem(s, 0, a.uid);          // a: blade, boots
    equipItem(s, 0, b.uid); equipItem(s, 0, b.uid);          // b: band, ward
    equipItem(s, 0, b.uid);                                  // b: + blade (a duplicate of a's)
    buy(s, 1);                                               // the third copy merges them
    const merged = s.board[0];
    assert.equal(merged.star, 2);
    assert.equal(merged.items.length, 3);
    assert.equal(s.items.length, 2);
    assert.deepEqual([...merged.items, ...s.items].sort(),
        ['blight_ward', 'boots_of_haste', 'strikers_band', 'tempered_blade', 'tempered_blade']);
});

test('items change the battle unit: stats, statuses, passives and triggers', () => {
    const id = 'raider';
    const bare = makeUnit({ unitId: id, star: 1 }, 'player', 0, 0);
    const geared = makeUnit({ unitId: id, star: 1, items: ['hearthstone_pendant', 'ghost_step_charm', 'sanguine_fang'] }, 'player', 0, 0);
    assert.equal(geared.maxHp, bare.maxHp + Math.round(bare.maxHp * 0.2));
    assert.ok(geared.status.includes('slipped'));
    assert.ok(geared.bonusPassives.includes('enemy_leeching'));
    const banner = makeUnit({ unitId: id, star: 1, items: ['warlords_banner'] }, 'player', 0, 0);
    assert.ok(banner.triggers.some(t => t.on === 'kill' && t.label === "Warlord's Banner"));
    assert.ok(banner.atk > bare.atk);
});

test('a head start puts a unit ahead when the fight starts', () => {
    const board = [{ unitId: 'raider', star: 1, x: 3, y: 6 }];
    const fast = [{ unitId: 'raider', star: 1, x: 3, y: 6, items: ['rally_brew'] }];
    const units = buildFight(fast, board, () => 0);
    const battle = new TacticalBattle(generateArena('flat'), units);
    new RealtimeBattle(battle);
    const [mine, theirs] = [units.find(u => u.team === 'player'), units.find(u => u.team === 'enemy')];
    assert.ok(mine.ct > theirs.ct, `${mine.ct} vs ${theirs.ct}`);
});

test('AI boards carry as many items as a player would have picked, spread out and suited', () => {
    for (const round of [1, 2, 5, 8, 14]) {
        const s = newRun(round * 11);
        while (s.round < round) { applyOutcome(s, 'draw'); s.itemOffer = null; startRound(s); }
        const items = s.opponent.board.flatMap(u => u.items ?? []);
        assert.equal(items.length, Math.min(itemPicksBy(round), s.opponent.board.length * 3), `round ${round}`);
        for (const u of s.opponent.board) {
            assert.ok((u.items?.length ?? 0) <= 3);
            assert.equal(new Set(u.items ?? []).size, u.items?.length ?? 0, `round ${round}: duplicate on ${u.unitId}`);
        }
    }
    // With one item per unit to go round, everyone gets one before anyone gets two.
    const board = [{ unitId: 'raider', star: 1 }, { unitId: 'goblin', star: 1 }, { unitId: 'squire', star: 1 }];
    gearOpponent(new Rng(1), board, 8);
    assert.deepEqual(board.map(u => u.items.length), [1, 1, 1]);
});

test('saves from before items load with an empty inventory, and unknown items are dropped', () => {
    const s = newRun(5);
    delete s.items;
    delete s.itemOffer;
    s.board.push({ uid: 99, unitId: cheapId, star: 1, x: 0, y: 6, items: ['tempered_blade', 'no_such_item'] });
    const back = deserialize(serialize(s));
    assert.deepEqual(back.items, []);
    assert.equal(back.itemOffer, null);
    assert.deepEqual(back.board[0].items, ['tempered_blade']);
});
