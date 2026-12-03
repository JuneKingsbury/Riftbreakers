// The renown unlockables and challenge options: the collection rewards, Traveler's Pack, Masterwork, Haggler, Relic Codex, Scout's Report,
// Tactician's Codex and the title backdrops.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { RunState } from '../../js/run/run-state.js';
import {
    newProfile, runOptions, UNLOCKS,
    COLLECTION_REWARDS, claimCollectionRewards, collectionPercent, buyUnlock, unlockCost, canBuyUnlock,
} from '../../js/run/profile.js';
import { EQUIPMENT } from '../../js/tactical/data/equipment.js';
import { RELICS } from '../../js/run/data/relics.js';
import { BACKDROPS } from '../../js/run/data/backdrops.js';
import { SCOUTING } from '../../js/run/data/encounters.js';

const JOBS = ['warden', 'evoker', 'runebow'];
const run = (opts = {}, seed = 5, jobs = JOBS) => RunState.create({ jobs, seed, options: { ...runOptions(null), ...opts } });
function enter(r, type) {
    const id = r.reachable()[0];
    r.map.nodes[id].type = type;
    return r.enterNode(id);
}
const owning = (...keys) => { const p = newProfile(); p.unlocked = keys; return runOptions(p); };

// ---- Collection rewards ----

test('finding a third of all items pays 50 renown once, and two thirds earns the Collector\'s Loupe', () => {
    const profile = newProfile();
    const all = Object.keys(EQUIPMENT);
    profile.items = all.slice(0, Math.ceil(all.length * 0.33) + 1);
    assert.ok(collectionPercent(profile) >= 33);
    assert.deepEqual(claimCollectionRewards(profile).map(r => r.id), ['collect_33']);
    assert.equal(profile.renown, COLLECTION_REWARDS.collect_33.renown);
    assert.deepEqual(claimCollectionRewards(profile), [], 'only once');
    assert.equal(runOptions(profile).featItems.length, 0);

    profile.items = all.slice(0, Math.ceil(all.length * 0.67));
    assert.deepEqual(claimCollectionRewards(profile).map(r => r.id), ['collect_66']);
    assert.deepEqual(runOptions(profile).featItems, ['jewelers_loupe']);
});

test('the Collector\'s Loupe only drops once it has been earned', () => {
    assert.ok(EQUIPMENT.jewelers_loupe.featOnly);
    const rolls = (opts) => {
        const r = run(opts);
        const seen = new Set();
        for (let i = 0; i < 400; i++) for (const k of r._rollItems({ rare: 1 }, 4)) seen.add(k.replace(/\+\d$/, ''));
        return seen.has('jewelers_loupe');
    };
    assert.equal(rolls({}), false);
    assert.equal(rolls({ featItems: ['jewelers_loupe'] }), true);
});

// ---- Run perks ----

test('Traveler\'s Pack starts the bag with common boots and a common trinket, and changes nothing else', () => {
    const plain = run(), packed = run(owning('travelers_pack'));
    const bag = Object.keys(packed.inventory);
    assert.deepEqual(bag.map(k => EQUIPMENT[k].slot).sort(), ['boots', 'trinket']);
    assert.ok(bag.every(k => (EQUIPMENT[k].rarity ?? 'common') === 'common'));
    assert.deepEqual(Object.keys(plain.inventory), []);
    assert.equal(JSON.stringify(packed.map), JSON.stringify(plain.map), 'the same map');
    assert.deepEqual(packed.party.map(m => m.name), plain.party.map(m => m.name));
});

test('Masterwork doubles the chance of finding an item already enchanted', () => {
    const share = (opts) => {
        const r = run(opts, 11);
        let n = 0;
        for (let i = 0; i < 20000; i++) if (/\+\d$/.test(r._maybeEnchant('iron_sword'))) n++;
        return n / 20000;
    };
    const base = share({}), master = share(owning('masterwork'));
    assert.ok(master > base * 1.7 && master < base * 2.3, `${base} → ${master}`);
});

test('Haggler restocks each shop once, keeping what was bought', () => {
    const r = run({ ...owning('haggler') });
    r.gold = 9999;
    enter(r, 'shop');
    assert.ok(r.buy(0));
    const bought = r.pending.stock[0].key;
    assert.ok(r.canRestock());
    assert.ok(r.restockShop());
    assert.equal(r.pending.stock.filter(e => e.sold).length, 1);
    assert.equal(r.pending.stock.find(e => e.sold).key, bought);
    assert.ok(!r.canRestock() && !r.restockShop(), 'once per shop');
    const plain = run();
    enter(plain, 'shop');
    assert.ok(!plain.canRestock(), 'needs the unlock');
});

test('Relic Codex adds an uncommon relic to the starting choice', () => {
    const p = newProfile();
    p.renown = 999;
    assert.ok(!buyUnlock(p, 'relic_codex'), 'needs Heirloom first');
    assert.ok(buyUnlock(p, 'heirloom') && buyUnlock(p, 'relic_codex'));
    const r = RunState.create({ jobs: JOBS, seed: 3, options: runOptions(p) });
    const rarities = r.pending.relics.map(k => RELICS[k].rarity).sort();
    assert.deepEqual(rarities, ['common', 'common', 'uncommon']);
});

test('Scout\'s Report names the very boss the act ends with', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
        const r = run(owning('scouts_report'), seed);
        assert.ok(SCOUTING[r.actBoss], `seed ${seed}: a line for ${r.actBoss}`);
        const named = r.actBoss;
        enter(r, 'boss');
        assert.equal(r.pending.encounter.id, named);
    }
    assert.equal(run({}, 9).actBoss, run({}, 9).actBoss, 'the same seed, the same boss');
});

// ---- Tactician's Codex ----

test('the Codex allows longer scripts, and a template saves and loads', async () => {
    const { sanitizeScript } = await import('../../js/tactical/ai/script-validate.js');
    const { MAX_RULES, CODEX_RULES } = await import('../../js/tactical/ai/script-runtime.js');
    const rule = (i) => ({ id: `r${i}`, enabled: true, when: { op: 'and', args: [] }, then: { do: 'wait' } });
    const script = (n) => ({ version: 1, rules: Array.from({ length: n }, (_, i) => rule(i + 1)) });
    assert.ok(CODEX_RULES > MAX_RULES);
    assert.ok(sanitizeScript(script(CODEX_RULES)));
    assert.equal(sanitizeScript(script(CODEX_RULES + 1)), null);

    const data = new Map();
    const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) } });
    try {
        const { saveTemplate, loadTemplate } = await import('../../js/tactical/ai/script-store.js');
        assert.equal(loadTemplate(), null);
        assert.ok(saveTemplate(script(3)));
        assert.equal(loadTemplate().rules.length, 3);
    } finally {
        if (prev) Object.defineProperty(globalThis, 'localStorage', prev); else delete globalThis.localStorage;
    }
});

// ---- Unlock prices ----

const CLASS_KEYS = Object.keys(UNLOCKS).filter(k => UNLOCKS[k].job);

test('every class costs the same, and each one bought raises the price of the rest', () => {
    const p = newProfile();
    p.renown = 10_000;
    const paid = [];
    for (const key of CLASS_KEYS) {
        const prices = CLASS_KEYS.filter(k => !p.unlocked.includes(k)).map(k => unlockCost(p, k));
        assert.equal(new Set(prices).size, 1, 'one price for every class still locked');
        const before = p.renown;
        assert.ok(buyUnlock(p, key));
        paid.push(before - p.renown);
    }
    assert.deepEqual(paid, [40, 65, 95, 130, 170, 215, 265]);
});

test('the order classes are bought in does not change their total price', () => {
    const totalFor = (order) => {
        const p = newProfile();
        p.renown = 10_000;
        for (const k of order) assert.ok(buyUnlock(p, k));
        return 10_000 - p.renown;
    };
    assert.equal(totalFor(CLASS_KEYS), totalFor([...CLASS_KEYS].reverse()));
    assert.equal(totalFor(CLASS_KEYS), 980);
});

test('a class needs the full current price, not the first one', () => {
    const p = newProfile();
    p.renown = 40;
    assert.ok(buyUnlock(p, 'job_seer'));
    p.renown = 64;
    assert.ok(!canBuyUnlock(p, 'job_warlord'), 'the second class costs 65');
    p.renown = 65;
    assert.ok(buyUnlock(p, 'job_warlord'));
    assert.equal(p.renown, 0);
});

test('a run perk costs the same whatever else is owned', () => {
    const fresh = newProfile();
    const loaded = { ...newProfile(), unlocked: Object.keys(UNLOCKS).filter(k => k !== 'relic_lore') };
    assert.equal(unlockCost(fresh, 'relic_lore'), 140);
    assert.equal(unlockCost(loaded, 'relic_lore'), 140);
    assert.equal(unlockCost(fresh, 'not_an_unlock'), null);
});

// ---- Backdrops ----

test('every bought backdrop is an unlock, and the free ones need none', () => {
    for (const [id, b] of Object.entries(BACKDROPS)) {
        const u = UNLOCKS[`backdrop_${id}`];
        if (b.cost === 0) assert.equal(u, undefined, id);
        else assert.ok(u && u.cost === b.cost && u.backdrop === id, id);
    }
});

test('every new unlock is a real option', () => {
    const all = runOptions({ ...newProfile(), unlocked: Object.keys(UNLOCKS) });
    for (const k of ['travelersPack', 'masterwork', 'haggler', 'relicCodex', 'scoutsReport', 'tacticsCodex']) assert.equal(all[k], true, k);
});
