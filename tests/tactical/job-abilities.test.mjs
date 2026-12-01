// Every player job's kit (actions, reaction, support, movement) and the
// mechanics those abilities rely on.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { gridMap } from '../map-fixtures.mjs';
import { JOB_DATA } from '../../js/content/jobs.js';
import { EQUIPMENT, itemName } from '../../js/tactical/data/equipment.js';
import { ABILITIES } from '../../js/tactical/data-registry.js';
import { createUnit } from '../../js/tactical/units.js';
import { resolveAbility, inflictStatus } from '../../js/tactical/abilities.js';
import { abilitySlot } from '../../js/tactical/loadout.js';
import { TacticalBattle } from '../../js/tactical/battle.js';

const map = gridMap(Array.from({ length: 7 }, () => '.'.repeat(12)));

function withRandom(value, fn) {
    const orig = Math.random;
    Math.random = () => value;
    try { return fn(); } finally { Math.random = orig; }
}

const unit = (name, job, team, x, y, extra = {}) =>
    Object.assign(createUnit(name, job, team, x, y, { level: 8 }), { reaction: null, support: null, movement: null, eva: 0 }, extra);

const playerJobs = Object.keys(JOB_DATA).filter(j => JOB_DATA[j].learnable);

test('every player job has a short kit of its own: Tier 1 4+1+1+1, Tier 2 3+1+1', () => {
    const owner = {};
    const count = (keys, slot) => keys.filter(k => abilitySlot(k) === slot).length;
    for (const job of playerJobs) {
        const def = JOB_DATA[job];
        const keys = Object.keys(def.learnable);
        for (const k of keys) assert.ok(ABILITIES[k], `${job}: unknown ability ${k}`);
        const expected = def.tier === 1
            ? { action: 4, reaction: 1, support: 1, movement: 1 }
            : { action: 3, reaction: 1, support: 1, movement: 0 };
        for (const [slot, n] of Object.entries(expected)) assert.equal(count(keys, slot), n, `${job} ${slot}`);
        for (const k of keys) {
            assert.ok(!owner[k], `${k} is taught by both ${owner[k]} and ${job}`);
            owner[k] = job;
        }
    }
});

test('each starting role promotes into two Tier 2 jobs, and every Tier 2 job is reachable', () => {
    const reached = new Set();
    for (const job of playerJobs.filter(j => JOB_DATA[j].tier === 1)) {
        assert.equal(JOB_DATA[job].promotions.length, 2, job);
        for (const t2 of JOB_DATA[job].promotions) {
            assert.equal(JOB_DATA[t2]?.tier, 2, `${job} → ${t2}`);
            reached.add(t2);
        }
    }
    for (const job of playerJobs.filter(j => JOB_DATA[j].tier === 2)) assert.ok(reached.has(job), job);
});

test('no two starting roles share a promotion: every Tier 2 job belongs to exactly one', () => {
    const from = {};
    for (const job of playerJobs.filter(j => JOB_DATA[j].tier === 1)) {
        for (const t2 of JOB_DATA[job].promotions) {
            assert.ok(!from[t2], `${t2} is offered by both ${from[t2]} and ${job}`);
            from[t2] = job;
        }
    }
    assert.equal(from.riftcaller, 'evoker');
    assert.equal(from.lifeseer, 'seer');
    assert.equal(from.skyhunter, 'runebow');
    assert.equal(from.bastion, 'warden');
});

test('every item has a display name', () => {
    for (const [key, item] of Object.entries(EQUIPMENT)) assert.ok(item.name?.trim(), key);
    assert.equal(itemName('scholars_spectacles'), "Scholar's Spectacles");
    assert.equal(itemName('chaos_wrought_plate'), 'Chaos-Wrought Plate');
    assert.equal(itemName('staff_of_regrowth'), 'Staff of Regrowth');
});

test('equipment only grants abilities that exist, in the right kind of slot', () => {
    for (const [key, item] of Object.entries(EQUIPMENT)) {
        for (const k of item.grants || []) assert.equal(abilitySlot(k), 'action', `${key}: ${k}`);
        for (const k of item.grantsPassive || []) {
            assert.ok(ABILITIES[k], `${key}: unknown ability ${k}`);
            assert.notEqual(abilitySlot(k), 'action', `${key}: ${k}`);
        }
    }
});

// ---- Supports ----

test('Iron Will blocks stun; Wyrd Drain lengthens inflicted statuses', () => {
    const warden = unit('W', 'warden', 'player', 1, 1, { support: 'iron_will' });
    assert.equal(inflictStatus(warden, 'stun', 1), false);
    assert.ok(!warden.status.includes('stun'));
    assert.equal(inflictStatus(warden, 'poison', 2), true, 'other statuses still land');

    const fate = unit('F', 'fatebinder', 'player', 1, 1, { support: 'wyrd_drain' });
    const foe = unit('E', 'goblin', 'enemy', 2, 1);
    inflictStatus(foe, 'slow', 2, fate);
    assert.equal(foe.statusTimers.slow, 3);
});

test('Concentrate makes a likely dodge a likely hit', () => {
    const archer = unit('A', 'runebow', 'player', 1, 1);
    const dodgy = () => unit('E', 'goblin', 'enemy', 2, 1, { eva: 100 });
    // A side attack halves the target's 100 evasion to 50%, so a 0.2 roll is a dodge...
    assert.ok(withRandom(0.2, () => resolveAbility(archer, dodgy(), 'attack', map)).missed);
    // ...but Concentrate cuts that to 12.5%, so the same roll hits, and a very low one still misses.
    archer.support = 'concentrate';
    assert.ok(!withRandom(0.2, () => resolveAbility(archer, dodgy(), 'attack', map)).missed);
    assert.ok(withRandom(0.05, () => resolveAbility(archer, dodgy(), 'attack', map)).missed);
});

test('Spell Pierce, Arcane Weapon and Bloodlust raise damage', () => {
    const dmg = (src, key) => withRandom(0.5, () => resolveAbility(src, unit('E', 'kingdom_guard', 'enemy', 2, 1), key, map).damage);
    const rift = unit('R', 'riftcaller', 'player', 1, 1);
    const base = dmg(rift, 'rift_bolt');
    rift.support = 'spell_pierce';
    assert.ok(dmg(rift, 'rift_bolt') > base);

    const bm = unit('B', 'battlemage', 'player', 1, 1);
    const plain = dmg(bm, 'attack');
    bm.support = 'arcane_weapon';
    assert.ok(dmg(bm, 'attack') > plain);

    const beast = unit('C', 'beastcaller', 'player', 1, 1, { support: 'bloodlust' });
    const healthy = dmg(beast, 'attack');
    beast.hp = 5;
    assert.ok(dmg(beast, 'attack') > healthy);
});

test('Providence starts the battle Undying and survives one killing blow', () => {
    const seer = unit('L', 'lifeseer', 'player', 1, 1, { support: 'providence', hp: 3 });
    const brute = unit('E', 'orc_captain', 'enemy', 2, 1);
    new TacticalBattle(map, [seer, brute]);
    assert.ok(seer.status.includes('reraise'));
    const first = withRandom(0.5, () => resolveAbility(brute, seer, 'attack', map));
    assert.ok(first.reraise);
    assert.equal(seer.hp, 1);
    withRandom(0.5, () => resolveAbility(brute, seer, 'attack', map));
    assert.equal(seer.hp, 0, 'only once');
});

test('Swiftcast halves charge time', () => {
    const seer = unit('S', 'seer', 'player', 1, 1, { support: 'swiftcast' });
    const battle = new TacticalBattle(map, [seer, unit('E', 'goblin', 'enemy', 5, 1)]);
    battle.applyEnemyAbility(seer, 'fire', 3, 1);
    assert.equal(seer._charging.needed, Math.round(ABILITIES.fire.chargeTime / 2));
});

test('ranked skills hit harder for less MP; reactions trigger more often', () => {
    assert.ok(ABILITIES['fire@3'].basePower > ABILITIES['fire@2'].basePower);
    assert.ok(ABILITIES['fire@2'].basePower > ABILITIES.fire.basePower);
    assert.ok(ABILITIES['fire@3'].mpCost < ABILITIES.fire.mpCost);
    assert.ok(ABILITIES['counter@2'].chance > ABILITIES.counter.chance);
    assert.equal(ABILITIES['fire@3'].name, 'Fire III');
    assert.ok(!ABILITIES['mana_surge@2'], 'supports are not upgraded');
    const caster = unit('C', 'evoker', 'player', 1, 1);
    const dmg = (key) => withRandom(0.5, () => resolveAbility(caster, unit('G', 'goblin', 'enemy', 3, 1), key, map).damage);
    assert.ok(dmg('fire@3') > dmg('fire'));
});

test('Temporal Slip protects an ally', () => {
    assert.equal(ABILITIES.temporal_slip.targetType, 'ally');
});

test('Spirit Pact strengthens summons', () => {
    const binder = unit('S', 'spiritbinder', 'player', 1, 1, { support: 'spirit_pact' });
    const battle = new TacticalBattle(map, [binder]);
    const wisp = battle._resolveSummon(binder, ABILITIES.call_wisp, 2, 1);
    const plain = createUnit('W', 'summoned_wisp', 'player', 0, 0);
    assert.ok(wisp.maxHp > plain.maxHp && wisp.mat > plain.mat);
});

// ---- Actions ----

test('Focus buffs the caster; Draining Edge heals; Sunder lowers DEF', () => {
    const nov = unit('N', 'novice', 'player', 1, 1);
    const r = resolveAbility(nov, nov, 'focus', map);
    assert.equal(r.floatingText, 'Focus!');
    assert.equal(nov.buffs.filter(b => b.key === 'focus').length, 2);

    const blade = unit('B', 'spellblade', 'player', 1, 1, { hp: 10 });
    const foe = unit('E', 'kingdom_guard', 'enemy', 2, 1);
    const hit = withRandom(0.5, () => resolveAbility(blade, foe, 'draining_edge', map));
    assert.ok(hit.drained > 0 && blade.hp === 10 + hit.drained);
    withRandom(0.5, () => resolveAbility(blade, foe, 'sunder', map));
    assert.ok(foe.buffs.some(b => b.stat === 'def' && b.value < 0));
});

test('Unravel strips protections; Death Sentence fells the target when it runs out', () => {
    const fate = unit('F', 'fatebinder', 'player', 1, 1);
    const foe = unit('E', 'kingdom_guard', 'enemy', 4, 1);
    inflictStatus(foe, 'protect', 3);
    foe.buffs.push({ key: 'x', stat: 'def', value: 5, duration: 2 });
    resolveAbility(fate, foe, 'unravel', map);
    assert.ok(!foe.status.includes('protect') && foe.buffs.length === 0);

    const battle = new TacticalBattle(map, [fate, foe]);
    withRandom(0.5, () => resolveAbility(fate, foe, 'death_sentence', map));
    assert.ok(foe.status.includes('doom'));
    for (let i = 0; i < 3; i++) battle.startTurn(foe);
    assert.equal(foe.hp, 0);
    assert.ok(foe.status.includes('unconscious'));
});

// ---- Reactions ----

test('Martyr takes half of an adjacent ally\'s wound', () => {
    const pal = unit('P', 'paladin', 'player', 2, 1, { reaction: 'martyr' });
    const ally = unit('A', 'evoker', 'player', 3, 1);
    const foe = unit('E', 'orc_captain', 'enemy', 4, 1);
    const battle = new TacticalBattle(map, [pal, ally, foe]);
    withRandom(0.1, () => battle.applyEnemyAbility(foe, 'attack', ally.x, ally.y));
    const taken = ally.maxHp - ally.hp;
    const shared = pal.maxHp - pal.hp;
    assert.ok(shared > 0, 'paladin took some of the blow');
    assert.ok(Math.abs(taken - shared) <= 1, `split evenly (${taken} vs ${shared})`);
});

test('Thorn Hide hurts melee attackers; Purifying Light cleanses afflictions', () => {
    const singer = unit('W', 'worldsinger', 'player', 2, 1, { reaction: 'thorn_hide' });
    const foe = unit('E', 'orc_captain', 'enemy', 3, 1);
    const battle = new TacticalBattle(map, [singer, foe]);
    withRandom(0.5, () => battle.applyEnemyAbility(foe, 'attack', singer.x, singer.y));
    assert.ok(foe.hp < foe.maxHp);

    const sanct = unit('S', 'sanctifier', 'player', 2, 3, { reaction: 'purifying_light' });
    const hexer = unit('H', 'shadow_mage', 'enemy', 4, 3);
    const b2 = new TacticalBattle(map, [sanct, hexer]);
    withRandom(0.1, () => b2.applyEnemyAbility(hexer, 'mute', sanct.x, sanct.y));
    assert.ok(!sanct.status.includes('silence'));
});

test('Phase Shift teleports away; Call of the Pack summons a wolf', () => {
    const rift = unit('R', 'riftcaller', 'player', 5, 3, { reaction: 'phase_shift' });
    const foe = unit('E', 'orc_captain', 'enemy', 6, 3);
    const battle = new TacticalBattle(map, [rift, foe]);
    withRandom(0.1, () => battle.applyEnemyAbility(foe, 'attack', rift.x, rift.y));
    assert.ok(Math.abs(rift.x - foe.x) + Math.abs(rift.y - foe.y) > 1, 'no longer adjacent');

    // 30 HP survives the ~24-damage hit and lands below 30% of max HP.
    const beast = unit('C', 'beastcaller', 'player', 5, 3, { reaction: 'call_of_the_pack', hp: 30 });
    const b2 = new TacticalBattle(map, [beast, foe]);
    withRandom(0.1, () => b2.applyEnemyAbility(foe, 'attack', beast.x, beast.y));
    assert.ok(beast.hp > 0 && beast.hp < beast.maxHp * 0.3, `hp ${beast.hp}`);
    assert.ok(b2.units.some(u => u.name === 'Wolf'));
});

test("Skyhunter: Hunter's Mark and Piercing Shot can't be dodged, and the mark lowers DEF and MDF", () => {
    const hunter = unit('H', 'skyhunter', 'player', 1, 1);
    const foe = () => unit('E', 'kingdom_guard', 'enemy', 5, 1, { eva: 100 });
    // A roll that a 100-evasion target would always dodge.
    const marked = foe();
    const mark = withRandom(0.01, () => resolveAbility(hunter, marked, 'hunters_mark', map));
    assert.ok(!mark.missed);
    const defBuff = (marked.buffs || []).find(b => b.stat === 'def');
    assert.ok(defBuff && defBuff.value < 0, 'DEF lowered');
    assert.ok(!withRandom(0.01, () => resolveAbility(hunter, foe(), 'piercing_shot', map)).missed);
    assert.ok(withRandom(0.01, () => resolveAbility(hunter, foe(), 'long_shot', map)).missed, 'a plain shot is dodged');
});

test('Eagle Eye raises physical damage; Unbreakable lowers both kinds taken', () => {
    const dmg = (src, tgt, key) => withRandom(0.5, () => resolveAbility(src, tgt, key, map).damage);
    const hunter = unit('H', 'skyhunter', 'player', 1, 1);
    const target = () => unit('E', 'kingdom_guard', 'enemy', 2, 1);
    const plain = dmg(hunter, target(), 'attack');
    hunter.support = 'eagle_eye';
    assert.ok(dmg(hunter, target(), 'attack') > plain);

    const brute = unit('O', 'orc_captain', 'enemy', 2, 1);
    const mage = unit('M', 'shadow_mage', 'enemy', 3, 1);
    const tank = () => unit('B', 'bastion', 'player', 1, 1);
    const magicKey = Object.keys(ABILITIES).find(k => ABILITIES[k].type === 'magic' && ABILITIES[k].basePower > 0 && ABILITIES[k].targetType === 'enemy');
    const physBase = dmg(brute, tank(), 'attack'), magBase = dmg(mage, tank(), magicKey);
    const hardened = () => Object.assign(tank(), { support: 'unbreakable' });
    assert.ok(dmg(brute, hardened(), 'attack') < physBase);
    assert.ok(dmg(mage, hardened(), magicKey) < magBase);
});

test('Overwatch shoots back at an enemy that hits an adjacent ally, from range', () => {
    // The attacker strikes the ally with an instant spell from 4 tiles away.
    const hunter = unit('H', 'skyhunter', 'player', 1, 3, { reaction: 'overwatch' });
    const ally = unit('A', 'warden', 'player', 2, 3);
    const foe = unit('E', 'shadow_mage', 'enemy', 5, 3, { mp: 999 });
    const battle = new TacticalBattle(map, [hunter, ally, foe]);
    const before = foe.hp;
    withRandom(0.1, () => battle.applyEnemyAbility(foe, 'rune_arrow', ally.x, ally.y));
    assert.ok(foe.hp < before, 'the attacker took a covering shot');
});

test('Bastion: Bulwark gives Protect, Ward Circle protects the caster and neighbours, Mana Shell answers spells', () => {
    const tank = unit('B', 'bastion', 'player', 3, 3);
    const near = unit('A', 'evoker', 'player', 4, 3);
    const far = unit('F', 'evoker', 'player', 8, 3);
    const foe = unit('E', 'shadow_mage', 'enemy', 10, 6);
    const battle = new TacticalBattle(map, [tank, near, far, foe]);
    withRandom(0.5, () => battle.applyEnemyAbility(tank, 'bulwark', near.x, near.y));
    assert.ok(near.status.includes('protect'));
    withRandom(0.5, () => battle.applyEnemyAbility(tank, 'ward_circle', tank.x, tank.y));
    assert.ok(tank.status.includes('protect') && near.status.includes('protect'));
    assert.ok(!far.status.includes('protect'), 'only adjacent allies');

    const warded = unit('W', 'bastion', 'player', 3, 3, { reaction: 'mana_shell' });
    const caster = unit('M', 'shadow_mage', 'enemy', 5, 3, { mp: 999 });
    const b2 = new TacticalBattle(map, [warded, caster]);
    withRandom(0.1, () => b2.applyEnemyAbility(caster, 'rune_arrow', warded.x, warded.y));   // an instant spell
    assert.ok(warded.status.includes('protect'));
});

// ---- Movement ----

test('after-move effects: Hallowed Step heals neighbours, Omen Step delays enemies, Momentum adds damage', () => {
    const pal = unit('P', 'paladin', 'player', 2, 1, { movement: 'hallowed_step' });
    const ally = unit('A', 'evoker', 'player', 3, 1, { hp: 5 });
    const foe = unit('E', 'goblin', 'enemy', 2, 2, { ct: 50 });
    const battle = new TacticalBattle(map, [pal, ally, foe]);
    battle.afterMove(pal, [{ x: 2, y: 1 }]);
    assert.ok(ally.hp > 5);

    const fate = unit('F', 'fatebinder', 'player', 1, 2, { movement: 'omen_step' });
    battle.units.push(fate);
    battle.afterMove(fate, [{ x: 1, y: 2 }]);
    assert.equal(foe.ct, 35);

    const blade = unit('B', 'spellblade', 'player', 1, 1, { movement: 'momentum' });
    const dmg = () => withRandom(0.5, () => resolveAbility(blade, unit('T', 'kingdom_guard', 'enemy', 2, 1), 'attack', map).damage);
    const still = dmg();
    battle.afterMove(blade, [{}, {}, {}, {}]);
    assert.ok(dmg() > still);
});

test('Take Root heals at the end of a turn spent standing still', () => {
    const singer = unit('W', 'worldsinger', 'player', 1, 1, { movement: 'take_root', hp: 10 });
    const battle = new TacticalBattle(map, [singer, unit('E', 'goblin', 'enemy', 8, 1)]);
    battle.startTurn(singer);
    battle.endTurn(60);
    assert.ok(singer.hp > 10);

    singer.hp = 10;
    battle.startTurn(singer);
    battle.afterMove(singer, [{ x: 1, y: 1 }]);
    battle.endTurn(60);
    assert.equal(singer.hp, 10, 'no heal after moving');
});
