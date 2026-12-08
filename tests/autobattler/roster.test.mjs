// The arena roster and traits only use things the game has: jobs, abilities, passives,
// statuses, sprites and gear. And every trait can reach its top breakpoint.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { UNITS } from '../../js/autobattler/data/units.js';
import { TRAITS, FACTIONS, ROLES } from '../../js/autobattler/data/traits.js';
import { JOB_STATS, ABILITIES } from '../../js/tactical/data-registry.js';
import { EQUIPMENT } from '../../js/tactical/data/equipment.js';
import { REALMS } from '../../js/run/data/realms.js';
import { makeUnit } from '../../js/autobattler/build.js';
import { ITEMS } from '../../js/autobattler/data/items.js';

const MANIFEST = JSON.parse(readFileSync(new URL('../../skins/16x16_tiny_world/manifest.json', import.meta.url), 'utf8'));
const inSkin = (category, key) => MANIFEST.sprites[category]?.includes(key) ?? false;
const STATUSES = ['protect', 'regen', 'haste', 'reflect', 'reraise'];

test('unit ids are unique and costs are 1 to 5', () => {
    const ids = UNITS.map(u => u.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const u of UNITS) assert.ok(u.cost >= 1 && u.cost <= 5, u.id);
});

test('every unit fights on an existing job with a basic attack, a skill and passives that exist', () => {
    for (const u of UNITS) {
        assert.ok(JOB_STATS[u.job], `${u.id}: job ${u.job}`);
        const basic = ABILITIES[u.basic ?? 'attack'];
        assert.ok(basic && !basic.slot && !basic.mpCost && basic.targetType === 'enemy', `${u.id}: basic ${u.basic}`);
        const skill = ABILITIES[u.skill];
        assert.ok(skill && !skill.slot, `${u.id}: skill ${u.skill}`);
        assert.ok(u.mana > 0 && (u.startMana ?? 0) < u.mana, `${u.id}: mana`);
        for (const p of u.passives ?? []) assert.ok(['reaction', 'support', 'movement'].includes(ABILITIES[p]?.slot), `${u.id}: passive ${p}`);
        assert.ok(FACTIONS[u.faction], `${u.id}: faction ${u.faction}`);
        assert.ok(ROLES[u.role], `${u.id}: role ${u.role}`);
    }
});

test('every unit has a look: a sprite in the skin, or a hero with real gear', () => {
    for (const u of UNITS) {
        assert.ok(u.sprite || u.hero, u.id);
        if (u.sprite) assert.ok(inSkin('entities', u.sprite), `${u.id}: entities/${u.sprite}`);
        if (u.hero) {
            for (const slot of ['armor', 'helmet', 'weapon', 'tool']) {
                const key = u.hero[slot];
                if (key) assert.ok(EQUIPMENT[key], `${u.id}: ${slot} ${key}`);
            }
            assert.ok(JOB_STATS[u.job].tier, `${u.id}: heroes are class jobs`);
        }
    }
});

test('every unit builds at every star, stronger each star', () => {
    for (const u of UNITS) {
        const [a, b, c] = [1, 2, 3].map(star => makeUnit({ unitId: u.id, star }, 'player', 0, 0));
        assert.ok(a.abilities.length > 0, u.id);
        assert.ok(b.maxHp > a.maxHp && c.maxHp > b.maxHp, u.id);
        assert.deepEqual([a, b, c].map(x => x.abilities.length), [2, 2, 2], u.id);
    }
});

test('each faction has at least 6 units and every trait can reach its top breakpoint', () => {
    for (const [id, t] of Object.entries(TRAITS)) {
        const n = UNITS.filter(u => u.faction === id || u.role === id).length;
        const top = t.breakpoints[t.breakpoints.length - 1].count;
        assert.ok(n >= top, `${id}: ${n} units, top breakpoint ${top}`);
        if (t.kind === 'faction') assert.ok(n >= 6, `${id}: ${n} units`);
    }
});

test('trait effects use existing passives, statuses and realm looks', () => {
    for (const [id, t] of Object.entries(TRAITS)) {
        if (t.theme) assert.ok(REALMS[t.theme], `${id}: theme ${t.theme}`);
        for (const bp of t.breakpoints) {
            for (const fx of [bp.own, bp.team].filter(Boolean)) {
                for (const p of fx.passives ?? []) assert.ok(ABILITIES[p], `${id}: passive ${p}`);
                for (const s of fx.statuses ?? []) assert.ok(STATUSES.includes(s.status), `${id}: status ${s.status}`);
                for (const tr of fx.triggers ?? []) assert.ok(['kill', 'allyDown', 'enemyDown', 'hpBelow'].includes(tr.on), `${id}: trigger ${tr.on}`);
            }
            assert.ok(bp.text, `${id}: breakpoint text`);
        }
    }
});

// Units that share a job must still play differently: no two units have the same actions
// and passives.
test('every unit has its own kit', () => {
    const seen = new Map();
    for (const u of UNITS) {
        const b = makeUnit({ unitId: u.id, star: 1 }, 'player', 0, 0);
        const kit = [[...new Set(b.abilities)].sort().join(','), [b.reaction, b.support, b.movement, ...b.bonusPassives].filter(Boolean).sort().join(',')].join(' | ');
        assert.ok(!seen.has(kit), `${u.id} has the same kit as ${seen.get(kit)}: ${kit}`);
        seen.set(kit, u.id);
    }
});

// Mana is only for the skill: a passive with an MP upkeep, or one that casts an ability
// costing MP, would eat the skill's mana (or never work).
test('no arena passive costs MP, and every skill can be paid for at every star', () => {
    const passiveCostsMp = (k) => {
        const ab = ABILITIES[k];
        const cast = [ab.counterWith, ab.selfCast, ab.allyCast].filter(Boolean);
        return ab.passiveMpCost > 0 || cast.some(c => ABILITIES[c]?.mpCost > 0);
    };
    const passives = [
        ...UNITS.flatMap(u => u.passives ?? []),
        ...Object.values(TRAITS).flatMap(t => t.breakpoints.flatMap(bp => [bp.own, bp.team].filter(Boolean).flatMap(fx => fx.passives ?? []))),
        ...ITEMS.flatMap(i => i.fx.passives ?? []),
    ];
    for (const p of new Set(passives)) assert.ok(!passiveCostsMp(p), `${p} costs MP`);
    for (const u of UNITS) for (const star of [1, 2, 3]) {
        const b = makeUnit({ unitId: u.id, star }, 'player', 0, 0);
        assert.ok((ABILITIES[b.mana.skill].mpCost ?? 0) <= b.maxMp, `${u.id} ${star}★: ${b.mana.skill} costs more than its mana`);
        assert.ok(b.mana.skill.startsWith(u.skillKey), `${u.id} ${star}★`);
        assert.equal(ABILITIES[b.mana.skill].name.split(' ')[0], ABILITIES[u.skill].name.split(' ')[0], `${u.id}: keeps its skill's name`);
    }
});

// The auto-battler AI skips splashes that hit both sides, corpse rites and gauge orders
// aimed at foes; a skill it never casts would leave a unit with only its basic attack.
test('every skill is one the arena AI can cast', () => {
    for (const u of UNITS) {
        const ab = ABILITIES[u.skill];
        assert.ok(!['all', 'corpse'].includes(ab.targetType), `${u.id}: ${u.skill} targets ${ab.targetType}`);
        assert.ok(ab.targetType === 'ally' || ab.ctGain == null, `${u.id}: ${u.skill} is an order`);
        assert.ok(!ab.swapPlaces, `${u.id}: ${u.skill} swaps places`);
    }
});

test('every role has a unit at cost 3 or more, so each role can carry a late board', () => {
    for (const role of Object.keys(ROLES)) {
        assert.ok(UNITS.some(u => u.role === role && u.cost >= 3), role);
    }
});
