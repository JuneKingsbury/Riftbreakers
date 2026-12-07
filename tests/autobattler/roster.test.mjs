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

const MANIFEST = JSON.parse(readFileSync(new URL('../../skins/16x16_tiny_world/manifest.json', import.meta.url), 'utf8'));
const inSkin = (category, key) => MANIFEST.sprites[category]?.includes(key) ?? false;
const STATUSES = ['protect', 'regen', 'haste', 'reflect', 'reraise'];

test('unit ids are unique and costs are 1 to 5', () => {
    const ids = UNITS.map(u => u.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const u of UNITS) assert.ok(u.cost >= 1 && u.cost <= 5, u.id);
});

test('every unit fights on an existing job with existing abilities', () => {
    for (const u of UNITS) {
        assert.ok(JOB_STATS[u.job], `${u.id}: job ${u.job}`);
        for (const a of [...(u.extraAbilities ?? []), ...(u.extraPassives ?? [])]) assert.ok(ABILITIES[a], `${u.id}: ${a}`);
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
        assert.ok(c.abilities.length >= a.abilities.length, u.id);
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
