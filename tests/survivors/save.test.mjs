// Rift Horde saves: gold is banked, clears open the next realm, the shop takes and refunds
// gold, and nothing touches the main game's keys.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

class MemoryStorage {
    constructor() { this.m = new Map(); }
    getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
    setItem(k, v) { this.m.set(k, String(v)); }
    removeItem(k) { this.m.delete(k); }
}

const { loadMeta, recordRun, buyUpgrade, refundUpgrades, loadStats, buyHero } = await import('../../js/survivors/save.js');
const { HEROES } = await import('../../js/survivors/data/heroes.js');
const { SURVIVOR_REALMS } = await import('../../js/survivors/data/realms.js');
const { upgradeCost } = await import('../../js/survivors/data/meta.js');

beforeEach(() => { globalThis.localStorage = new MemoryStorage(); });

const result = (o = {}) => ({ cleared: false, time: 300, kills: 400, level: 12, elites: 1, gold: 120, classKey: 'warden', realmId: SURVIVOR_REALMS[0], weapons: [], ...o });

test('a fresh save opens the free heroes and the first realm, with no gold', () => {
    const m = loadMeta();
    assert.equal(m.gold, 0);
    assert.deepEqual(m.realms, [SURVIVOR_REALMS[0]]);
    for (const [id, h] of Object.entries(HEROES)) assert.equal(m.heroes.includes(id), !!h.free, id);
});

test('a finished stage banks its gold, best time and stats', () => {
    recordRun(result());
    recordRun(result({ time: 200, gold: 30 }));
    const m = loadMeta();
    assert.equal(m.gold, 150);
    assert.equal(m.best[SURVIVOR_REALMS[0]], 300);
    const st = loadStats();
    assert.equal(st.runs, 2);
    assert.equal(st.kills, 800);
});

test('a clear records the hero and opens the next realm, if there is one', () => {
    const { unlocked } = recordRun(result({ cleared: true }));
    const m = loadMeta();
    assert.deepEqual(m.cleared[SURVIVOR_REALMS[0]], ['warden']);
    assert.equal(unlocked, SURVIVOR_REALMS[1] ?? null);
});

test('the shop takes gold for a rank, refuses what you can\'t afford, and refunds it all', () => {
    recordRun(result({ gold: upgradeCost('might', {}) }));
    assert.ok(buyUpgrade('might'));
    assert.equal(loadMeta().gold, 0);
    assert.equal(buyUpgrade('might'), null, 'out of gold');
    const m = refundUpgrades();
    assert.equal(m.gold, upgradeCost('might', {}));
    assert.deepEqual(m.upgrades, {});
});

test('a hero is bought once, for its price, and stays bought through a refund', () => {
    const [id, h] = Object.entries(HEROES).find(([, x]) => !x.free);
    assert.equal(buyHero(id), null, 'no gold yet');
    recordRun(result({ gold: h.cost }));
    assert.ok(buyHero(id));
    assert.equal(loadMeta().gold, 0);
    assert.equal(buyHero(id), null, 'already owned');
    assert.ok(refundUpgrades().heroes.includes(id));
});

test('the saves only use their own keys', () => {
    recordRun(result({ cleared: true }));
    buyUpgrade('greed');
    for (const k of globalThis.localStorage.m.keys()) assert.match(k, /^riftbreakers_survivors_/);
});

test("a run's evolutions join the collection once, and a hero's first clear is noticed", () => {
    const first = recordRun(result({ cleared: true, evolved: ['sunfire_barrage'] }));
    assert.deepEqual(first.discovered, ['sunfire_barrage']);
    assert.ok(first.firstClear);
    const again = recordRun(result({ cleared: true, evolved: ['sunfire_barrage'] }));
    assert.deepEqual(again.discovered, []);
    assert.ok(!again.firstClear);
    assert.deepEqual(loadMeta().discovered, ['sunfire_barrage']);
});
