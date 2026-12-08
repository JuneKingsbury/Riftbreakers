// Rift Horde data: every hero, weapon, passive, shop upgrade and realm stage is complete and
// points at things that exist (classes, effects art, enemy sprites, behaviours).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { JOB_STATS } from '../../js/tactical/data-registry.js';
import { EQUIPMENT } from '../../js/tactical/data/equipment.js';
import { enemySpriteKey } from '../../js/tactical/enemy-sprites.js';
import { CHAINS } from '../../js/run/data/realms.js';
import { HEROES, HERO_IDS, heroAppearance, heroStats } from '../../js/survivors/data/heroes.js';
import { WEAPONS, WEAPON_IDS, EVOLUTIONS, weaponStats, deltaText, levelDelta } from '../../js/survivors/data/weapons.js';
import { PASSIVES } from '../../js/survivors/data/passives.js';
import { META_UPGRADES, META_IDS, upgradeCost } from '../../js/survivors/data/meta.js';
import { SURVIVOR_REALMS } from '../../js/survivors/data/realms.js';
import { buildRealmWaves } from '../../js/survivors/data/waves.js';
import { WEAPON_MAX_LEVEL } from '../../js/survivors/data/economy.js';
import { BEHAVIOURS } from '../../js/survivors/sim/weapons.js';
import { ELEMENTS } from '../../js/content/vocab.js';

const MANIFEST = JSON.parse(readFileSync(new URL('../../skins/16x16_tiny_world/manifest.json', import.meta.url), 'utf8'));
const inSkin = (category, key) => MANIFEST.sprites[category]?.includes(key) ?? false;
/** An icon reference: an effects sprite, or 'category:key'. */
const iconInSkin = (icon) => { const i = icon.indexOf(':'); return i < 0 ? inSkin('effects', icon) : inSkin(icon.slice(0, i), icon.slice(i + 1)); };

test('every hero is a Tier 1 class with a signature weapon that exists', () => {
    assert.ok(HERO_IDS.length >= 3);
    for (const id of HERO_IDS) {
        assert.equal(JOB_STATS[id]?.tier, 1, `${id} is a Tier 1 class`);
        assert.ok(WEAPONS[HEROES[id].signature], `${id}: signature ${HEROES[id].signature}`);
        assert.ok(HEROES[id].blurb, `${id}: blurb`);
    }
    assert.ok(HERO_IDS.some(id => HEROES[id].free), 'at least one hero is open from the start');
});

test('every hero wears gear and a body that the skin can draw', () => {
    for (const id of HERO_IDS) {
        const a = heroAppearance(id);
        assert.ok(inSkin('entities', `colonist_${a.race}_body_${a.bodyVariant}`), `${id}: body`);
        assert.ok(inSkin('entities', `colonist_hair_${a.hairVariant}`), `${id}: hair`);
        for (const key of [a.armorKey, a.helmetKey, a.weaponKey, a.toolKey].filter(Boolean)) {
            assert.ok(EQUIPMENT[key], `${id}: ${key} is equipment`);
            assert.ok(inSkin('equipment_worn', key), `${id}: ${key} has worn art`);
        }
    }
});

test('a sturdier class makes a sturdier hero', () => {
    // Warden (44 HP, 7 DEF) against Evoker (38 HP, 3 DEF) in the main game.
    const warden = heroStats('warden'), evoker = heroStats('evoker');
    assert.ok(warden.maxHp > evoker.maxHp);
    assert.ok(warden.armor > evoker.armor);
    assert.ok(evoker.might > warden.might, 'the Evoker hits harder');
});

test('every weapon has a level for each step to the top, a known behaviour, element and art', () => {
    for (const id of WEAPON_IDS) {
        const w = WEAPONS[id];
        assert.equal(w.levels.length, WEAPON_MAX_LEVEL - 1, `${id}: one change per level`);
        assert.ok(BEHAVIOURS.has(w.behaviour), `${id}: behaviour ${w.behaviour}`);
        assert.ok(ELEMENTS[w.element], `${id}: element ${w.element}`);
        assert.ok(iconInSkin(w.icon), `${id}: icon ${w.icon}`);
        if (w.sprite) assert.ok(inSkin('effects', w.sprite), `${id}: sprite ${w.sprite}`);
        for (let l = 2; l <= WEAPON_MAX_LEVEL; l++) assert.ok(deltaText(levelDelta(w, l)), `${id}: level ${l} has card text`);
    }
});

test('a weapon grows with its level and with the hero\'s passives', () => {
    const def = WEAPONS.fire_bolt;
    const l1 = weaponStats(def, 1), l8 = weaponStats(def, 8);
    assert.ok(l8.dmg > l1.dmg && l8.count > l1.count && l8.cd < l1.cd);
    const boosted = weaponStats(def, 1, { might: 1.5, haste: 0.5, count: 1 });
    assert.equal(boosted.dmg, l1.dmg * 1.5);
    assert.equal(boosted.cd, l1.cd * 0.5);
    assert.equal(boosted.count, l1.count + 1);
});

test('cooldowns never drop below a tenth of a second', () => {
    assert.equal(weaponStats(WEAPONS.rune_arrow, 8, { haste: 0.01 }).cd, 0.1);
});

test('every passive and shop upgrade has a name, an icon, a top rank and text', () => {
    for (const [id, p] of [...Object.entries(PASSIVES), ...Object.entries(META_UPGRADES)]) {
        assert.ok(p.name && p.max >= 1 && typeof p.text(p.per) === 'string', id);
        assert.ok(iconInSkin(p.icon), `${id}: icon ${p.icon}`);
    }
});

test('shop ranks cost more the higher they go and the more you own', () => {
    for (const id of META_IDS) {
        assert.ok(upgradeCost(id, {}) > 0);
        assert.ok(upgradeCost(id, { [id]: 1 }) > upgradeCost(id, {}));
    }
    const [a, b] = META_IDS;
    assert.ok(upgradeCost(a, { [b]: 3 }) > upgradeCost(a, {}), 'other ranks make it dearer');
});

test('every stage builds a horde, elites and a boss, all with art', () => {
    assert.equal(new Set(SURVIVOR_REALMS).size, SURVIVOR_REALMS.length);
    for (const id of SURVIVOR_REALMS) {
        assert.ok(CHAINS[id], `${id} is a realm chain`);
        const w = buildRealmWaves(id);
        assert.ok(w.pool.length >= 3, `${id}: creatures`);
        assert.ok(w.pool.some(p => p.at === 0), `${id}: something arrives at the start`);
        assert.ok(w.elites.length >= 1, `${id}: elites`);
        assert.ok(w.bosses.length >= 1, `${id}: boss`);
        const kinds = [...w.pool.map(p => p.kind), ...w.elites, ...w.bosses.flatMap(b => [b.kind, ...b.guard, ...b.phases.flatMap(p => p.summon)])];
        for (const k of kinds) {
            assert.ok(inSkin('entities', enemySpriteKey(k.name)) || inSkin('entities', k.spriteKey), `${id}: ${k.name} has a sprite`);
            assert.ok(k.hp > 0 && k.speed > 0 && k.contact > 0, `${id}: ${k.name} stats`);
        }
        for (const b of w.bosses) for (const art of b.kind.art ?? []) assert.ok(inSkin('entities', art), `${id}: ${b.name} phase art ${art}`);
    }
});

test('a stage draws on every realm of its chain, the deeper ones arriving later', () => {
    const w = buildRealmWaves('verdant_wilds');
    const tiers = new Set(w.pool.map(p => p.tier));
    assert.deepEqual([...tiers].sort(), [1, 2, 3]);
    const lastAt = (tier) => Math.max(...w.pool.filter(p => p.tier === tier).map(p => p.at));
    assert.ok(lastAt(1) <= lastAt(3));
    assert.ok(w.bosses.some(b => b.kind.art), 'its boss changes look with each phase');
});

test('archers keep their distance and shoot; brawlers do not', () => {
    const w = buildRealmWaves('wild_frontiers');
    const byName = Object.fromEntries(w.pool.map(p => [p.kind.name, p.kind]));
    assert.ok(byName['Bandit Archer'].ranged, 'archers shoot');
    assert.ok(!byName['Gray Wolf'].ranged, 'wolves bite');
    assert.ok(byName['Bandit Archer'].ranged.arrow);
});

test('every bought hero has a price, and bought ones cost more than nothing', () => {
    for (const id of HERO_IDS) {
        if (HEROES[id].free) continue;
        assert.ok(HEROES[id].cost > 0, id);
    }
    assert.equal(HERO_IDS.length, 10, 'all ten Tier 1 classes');
});

test('creatures arrive weakest first, and elites and bosses are far tougher than the horde', () => {
    const w = buildRealmWaves('wild_frontiers');
    for (let i = 1; i < w.pool.length; i++) assert.ok(w.pool[i].at >= w.pool[i - 1].at);
    const toughest = Math.max(...w.pool.map(p => p.kind.hp));
    for (const e of w.elites) assert.ok(e.hp > toughest * 5, e.name);
    for (const b of w.bosses) assert.ok(b.kind.hp > Math.max(...w.elites.map(e => e.hp)), b.name);
});

test('every weapon has one evolution, from a real passive, stronger than its top level', () => {
    const froms = Object.values(EVOLUTIONS).map(e => e.from);
    assert.deepEqual([...froms].sort(), [...WEAPON_IDS].sort(), 'one each');
    for (const [id, e] of Object.entries(EVOLUTIONS)) {
        assert.ok(PASSIVES[e.passive], `${id}: passive ${e.passive}`);
        assert.ok(WEAPONS[id]?.evolved && !WEAPON_IDS.includes(id), `${id} is never offered at a level-up`);
        assert.ok(weaponStats(WEAPONS[id], 1).dmg > weaponStats(WEAPONS[e.from], WEAPON_MAX_LEVEL).dmg, `${id} hits harder`);
    }
});

test('a weapon\'s tip names its evolution recipe, and an evolved weapon\'s names where it came from', async () => {
    const { weaponTip, passiveTip } = await import('../../js/survivors/ui/tips.js');
    const base = weaponTip('fire_bolt', 3, weaponStats(WEAPONS.fire_bolt, 3));
    assert.match(base, /Evolves at level 8 with Haste/);
    assert.match(weaponTip('sunfire_barrage', 1, weaponStats(WEAPONS.sunfire_barrage, 1)), /Evolved from Fire Bolt/);
    assert.match(passiveTip('haste', 1, ['fire_bolt']), /Lets Fire Bolt evolve/);
});

test('a level-up card that completes an evolution pair wears a badge saying so', async () => {
    const { evolutionBadge } = await import('../../js/survivors/ui/levelup.js');
    const hero = { weapons: [{ id: 'fire_bolt' }], passives: [{ id: 'reach' }] };
    assert.match(evolutionBadge({ type: 'passive', id: 'haste' }, hero), /Evolves Fire Bolt/);
    assert.equal(evolutionBadge({ type: 'passive', id: 'vigor' }, hero), '', 'no pair, no badge');
    assert.match(evolutionBadge({ type: 'weapon', id: 'chain_thunder' }, hero), /Evolves with Reach/);
    assert.equal(evolutionBadge({ type: 'weapon', id: 'ward' }, hero), '');
    const evolved = { weapons: [{ id: 'sunfire_barrage' }], passives: [] };
    assert.equal(evolutionBadge({ type: 'passive', id: 'haste' }, evolved), '', 'an evolved weapon needs nothing more');
});
