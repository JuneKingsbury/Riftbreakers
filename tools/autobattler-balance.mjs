#!/usr/bin/env node
// Rift Arena balance: headless fights between arena boards (js/autobattler/sim.js).
//
//   npm run balance:auto -- --mode units      each unit against every other unit of its cost
//   npm run balance:auto -- --mode squads     each unit with two random teammates of its cost,
//                                             against three random units of its cost
//   npm run balance:auto -- --mode stars      one 2-star against three 1-stars of the same unit
//   npm run balance:auto -- --mode traits     a faction's 4-trait board against an off-trait one
//   npm run balance:auto -- --mode gauntlet   a greedy bot plays whole runs (it picks and equips items)
//   npm run balance:auto -- --mode items      each item on a unit it suits, against the same unit bare
//
// Options: --seed N, --battles N (per pairing / runs for gauntlet), --json
import { runAutobattle } from '../js/autobattler/sim.js';
import { UNITS, UNIT_BY_ID } from '../js/autobattler/data/units.js';
import { FACTIONS } from '../js/autobattler/data/traits.js';
import { autoPlace, LAYOUTS, boardValue } from '../js/autobattler/opponent.js';
import { activeTraits } from '../js/autobattler/synergy.js';
import {
    newRun, startRound, buy, reroll, buyXp, sell, fillBoard, applyOutcome, boardCap,
    chooseItem, equipItem,
} from '../js/autobattler/state.js';
import { ITEMS, ITEM_BY_ID } from '../js/autobattler/data/items.js';
import { MAX_ITEMS_PER_UNIT } from '../js/autobattler/data/economy.js';
import { TROPHIES_TO_WIN, XP_COST } from '../js/autobattler/data/economy.js';
import { Rng } from '../js/run/rng.js';

const args = process.argv.slice(2);
const opt = (name, dflt) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : dflt;
};
const MODE = opt('mode', 'units');
const SEED = Number(opt('seed', 1));
const BATTLES = Number(opt('battles', MODE === 'gauntlet' ? 40 : 6));
const JSON_OUT = args.includes('--json');

let seedCounter = SEED;
function seeded(fn) {
    const rng = new Rng(seedCounter++);
    const orig = Math.random;
    Math.random = () => rng.next();
    try { return fn(rng); } finally { Math.random = orig; }
}

const pct = (w, n) => (n ? Math.round((100 * w) / n) : 0);
const place = (entries) => autoPlace(entries.map(e => ({ ...e })));

// Wins count 1, draws 0.5.
function fight(a, b, layout) {
    return seeded(() => {
        const r = runAutobattle(place(a), place(b), { layout });
        return r.outcome === 'win' ? 1 : r.outcome === 'draw' ? 0.5 : 0;
    });
}

function unitsMode() {
    const rows = [];
    for (let cost = 1; cost <= 5; cost++) {
        const tier = UNITS.filter(u => u.cost === cost);
        const score = Object.fromEntries(tier.map(u => [u.id, { w: 0, n: 0 }]));
        for (const a of tier) for (const b of tier) {
            if (a.id >= b.id) continue;
            for (let i = 0; i < BATTLES; i++) {
                const layout = LAYOUTS[i % LAYOUTS.length];
                const board = (u) => [{ unitId: u.id, star: 1 }, { unitId: u.id, star: 1 }];
                const r = fight(board(a), board(b), layout);
                score[a.id].w += r; score[a.id].n++;
                score[b.id].w += 1 - r; score[b.id].n++;
            }
        }
        for (const u of tier) rows.push({ id: u.id, cost, role: u.role, faction: u.faction, win: pct(score[u.id].w, score[u.id].n) });
    }
    if (JSON_OUT) return console.log(JSON.stringify(rows, null, 1));
    for (let cost = 1; cost <= 5; cost++) {
        console.log(`\n-- cost ${cost} (2 copies vs 2 copies of each other unit of the cost) --`);
        for (const r of rows.filter(r => r.cost === cost).sort((a, b) => b.win - a.win)) {
            const flag = Math.abs(r.win - 50) > 10 ? (r.win > 50 ? '  ▲ strong' : '  ▼ weak') : '';
            console.log(`${r.id.padEnd(18)} ${r.role.padEnd(11)} ${String(r.win).padStart(3)}%${flag}`);
        }
    }
}

// Closer to a real board than 2-vs-2 copies: casters get a front line, tanks get damage.
// 50% = an average unit of its cost.
function squadsMode() {
    const rows = [];
    const rng = new Rng(SEED);
    for (let cost = 1; cost <= 5; cost++) {
        const tier = UNITS.filter(u => u.cost === cost);
        for (const u of tier) {
            let w = 0;
            const others = tier.filter(o => o.id !== u.id);
            for (let i = 0; i < BATTLES; i++) {
                const mates = rng.shuffle(others).slice(0, 2);
                const foes = rng.shuffle(others).slice(0, 3);
                w += fight([u, ...mates].map(o => ({ unitId: o.id, star: 1 })), foes.map(o => ({ unitId: o.id, star: 1 })), LAYOUTS[i % LAYOUTS.length]);
            }
            rows.push({ id: u.id, cost, role: u.role, faction: u.faction, win: pct(w, BATTLES) });
        }
    }
    if (JSON_OUT) return console.log(JSON.stringify(rows, null, 1));
    for (let cost = 1; cost <= 5; cost++) {
        console.log(`\n-- cost ${cost} (with two random teammates of the cost, vs three) --`);
        for (const r of rows.filter(r => r.cost === cost).sort((a, b) => b.win - a.win)) {
            const flag = Math.abs(r.win - 50) > 10 ? (r.win > 50 ? '  ▲ strong' : '  ▼ weak') : '';
            console.log(`${r.id.padEnd(18)} ${r.role.padEnd(11)} ${String(r.win).padStart(3)}%${flag}`);
        }
    }
}

function starsMode() {
    const rows = [];
    for (const u of UNITS) {
        let w = 0;
        for (let i = 0; i < BATTLES; i++) {
            w += fight([{ unitId: u.id, star: 2 }], [1, 2, 3].map(() => ({ unitId: u.id, star: 1 })), LAYOUTS[i % LAYOUTS.length]);
        }
        rows.push({ id: u.id, cost: u.cost, win2star: pct(w, BATTLES) });
    }
    if (JSON_OUT) return console.log(JSON.stringify(rows, null, 1));
    console.log('One 2-star vs three 1-stars of the same unit (50% = stars are worth their copies):');
    const avg = Math.round(rows.reduce((s, r) => s + r.win2star, 0) / rows.length);
    for (const r of rows.sort((a, b) => b.win2star - a.win2star)) console.log(`${r.id.padEnd(18)} c${r.cost} ${String(r.win2star).padStart(3)}%`);
    console.log(`average: ${avg}%`);
}

function traitsMode() {
    const rows = [];
    const rng = new Rng(SEED);
    for (const [fid, f] of Object.entries(FACTIONS)) {
        let w = 0;
        for (let i = 0; i < BATTLES * 4; i++) {
            const mine = rng.shuffle(UNITS.filter(u => u.faction === fid && u.cost <= 3)).slice(0, 4);
            const value = mine.reduce((s, u) => s + u.cost, 0);
            // An opponent of the same value with no faction pair.
            let theirs = null;
            for (let tries = 0; tries < 200 && !theirs; tries++) {
                const pick = rng.shuffle(UNITS.filter(u => u.faction !== fid && u.cost <= 3)).slice(0, 4);
                const facs = new Set(pick.map(u => u.faction));
                if (facs.size === 4 && pick.reduce((s, u) => s + u.cost, 0) === value) theirs = pick;
            }
            if (!theirs) continue;
            w += fight(mine.map(u => ({ unitId: u.id, star: 1 })), theirs.map(u => ({ unitId: u.id, star: 1 })), LAYOUTS[i % LAYOUTS.length]);
        }
        rows.push({ faction: fid, name: f.name, win: pct(w, BATTLES * 4) });
    }
    if (JSON_OUT) return console.log(JSON.stringify(rows, null, 1));
    console.log('Four units of one faction (trait 4) vs four of different factions, same value:');
    for (const r of rows.sort((a, b) => b.win - a.win)) console.log(`${r.name.padEnd(10)} ${String(r.win).padStart(3)}%`);
}

// ---- Gauntlet: a simple greedy player ----
function favouriteFaction(s) {
    const counts = {};
    for (const u of [...s.board, ...s.bench.filter(Boolean)]) {
        const f = UNIT_BY_ID[u.unitId].faction;
        counts[f] = (counts[f] ?? 0) + UNIT_BY_ID[u.unitId].cost;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

// Picks the offered item that suits its strongest unit, then hands out the inventory,
// strongest units first, each item to a unit whose role it suits when one has room.
function botItems(s) {
    const strength = u => UNIT_BY_ID[u.unitId].cost * 3 ** (u.star - 1);
    const ranked = () => [...s.board].sort((a, b) => strength(b) - strength(a));
    if (s.itemOffer) {
        const top = ranked()[0];
        const role = top ? UNIT_BY_ID[top.unitId].role : null;
        const i = s.itemOffer.choices.findIndex(id => ITEM_BY_ID[id].suits.includes(role));
        chooseItem(s, Math.max(0, i));
    }
    for (let i = s.items.length - 1; i >= 0; i--) {
        const id = s.items[i];
        const room = ranked().filter(u => (u.items?.length ?? 0) < MAX_ITEMS_PER_UNIT && !u.items?.includes(id));
        const to = room.find(u => ITEM_BY_ID[id].suits.includes(UNIT_BY_ID[u.unitId].role)) ?? room[0];
        if (to) equipItem(s, i, to.uid);
    }
}

function botShop(s) {
    // Level on a schedule, keep 10 gold for interest later on.
    const reserve = s.round >= 5 ? 10 : 0;
    if (s.round >= 3 && s.gold - XP_COST >= reserve && s.level < Math.min(8, 2 + Math.floor(s.round / 2))) buyXp(s);
    for (let pass = 0; pass < 4; pass++) {
        const fav = favouriteFaction(s);
        const owned = new Set([...s.board, ...s.bench.filter(Boolean)].map(u => u.unitId));
        const order = s.shop
            .map((c, i) => ({ c, i }))
            .filter(o => o.c)
            .map(o => {
                const d = UNIT_BY_ID[o.c.unitId];
                return { ...o, score: d.cost + (owned.has(d.id) ? 4 : 0) + (d.faction === fav ? 3 : 0) };
            })
            .sort((a, b) => b.score - a.score);
        let bought = false;
        for (const o of order) {
            if (s.gold - UNIT_BY_ID[o.c.unitId].cost < reserve && !owned.has(o.c.unitId)) continue;
            if (buy(s, o.i).ok) bought = true;
        }
        if (!bought && s.gold - 1 > reserve + 2) reroll(s);
        else if (!bought) break;
    }
    // Bench full of junk: sell the cheapest unowned-pair unit.
    if (s.bench.every(Boolean)) {
        const junk = s.bench.filter(Boolean).sort((a, b) => UNIT_BY_ID[a.unitId].cost - UNIT_BY_ID[b.unitId].cost)[0];
        sell(s, junk.uid);
    }
    // Swap weaker board units for stronger bench units, then fill.
    fillBoard(s);
    if (s.itemOffer || s.items.length) botItems(s);
    const strength = u => UNIT_BY_ID[u.unitId].cost * 3 ** (u.star - 1);
    for (const b of s.bench.filter(Boolean).sort((a, z) => strength(z) - strength(a))) {
        const worst = [...s.board].sort((a, z) => strength(a) - strength(z))[0];
        if (worst && strength(b) > strength(worst) && s.board.length >= boardCap(s)) {
            sell(s, worst.uid);
            fillBoard(s);
        }
    }
}

function gauntletMode() {
    const results = [];
    const values = {};
    for (let run = 0; run < BATTLES; run++) {
        const s = newRun(SEED * 1000 + run);
        const lostAt = [];
        while (s.phase !== 'over' && s.round < 40) {
            botShop(s);
            const r = seeded(() => runAutobattle(s.board, s.opponent.board, { layout: s.opponent.layout, theme: s.opponent.theme }));
            const v = (values[s.round] ??= { mine: 0, theirs: 0, wins: 0, n: 0 });
            v.mine += boardValue(s.board); v.theirs += boardValue(s.opponent.board); v.n++;
            if (r.outcome === 'win') v.wins++;
            const out = applyOutcome(s, r.outcome);
            if (out.lifeLost) lostAt.push(s.round);
            if (out.over) break;
            startRound(s);
        }
        botItems(s);
        const traits = activeTraits(s.board).filter(t => t.tier >= 0).map(t => `${t.trait.name}${t.count}`);
        results.push({ trophies: s.trophies, rounds: s.round, cleared: s.trophies >= TROPHIES_TO_WIN, lostAt, level: s.level, traits });
    }
    if (JSON_OUT) return console.log(JSON.stringify(results, null, 1));
    const cleared = results.filter(r => r.cleared).length;
    const avg = (f) => (results.reduce((s, r) => s + f(r), 0) / results.length).toFixed(1);
    const lossRounds = {};
    for (const r of results) for (const l of r.lostAt) lossRounds[l] = (lossRounds[l] ?? 0) + 1;
    console.log(`Greedy bot, ${results.length} runs: cleared ${pct(cleared, results.length)}%, avg trophies ${avg(r => r.trophies)}, avg rounds ${avg(r => r.rounds)}, avg level ${avg(r => r.level)}`);
    console.log('Round: bot board value / opponent value / bot win rate');
    console.log(Object.entries(values).slice(0, 16).map(([r, v]) => `r${r} ${(v.mine / v.n).toFixed(0)}/${(v.theirs / v.n).toFixed(0)} ${pct(v.wins, v.n)}%`).join('  '));
    console.log('Lives lost by round:', Object.entries(lossRounds).sort((a, b) => a[0] - b[0]).map(([k, v]) => `r${k}:${v}`).join(' '));
}

// Each item on one copy of a unit it suits (two units a side, the same units), so 50% means
// the item does nothing. Averaged over every cost-2/3 unit of a suited role.
function itemsMode() {
    const rows = [];
    for (const it of ITEMS) {
        const users = UNITS.filter(u => it.suits.includes(u.role) && u.cost >= 2 && u.cost <= 3);
        let w = 0, n = 0;
        for (const u of users) for (let i = 0; i < Math.max(1, Math.round(BATTLES / 2)); i++) {
            const mine = [{ unitId: u.id, star: 1, items: [it.id] }, { unitId: u.id, star: 1 }];
            const theirs = [{ unitId: u.id, star: 1 }, { unitId: u.id, star: 1 }];
            w += fight(mine, theirs, LAYOUTS[(n++) % LAYOUTS.length]);
        }
        rows.push({ id: it.id, tier: it.tier, win: pct(w, n), n });
    }
    if (JSON_OUT) return console.log(JSON.stringify(rows, null, 1));
    console.log('One item on one of two copies vs two bare copies (50% = no effect):');
    for (const t of [1, 2]) {
        console.log(`\n-- tier ${t} --`);
        for (const r of rows.filter(r => r.tier === t).sort((a, b) => b.win - a.win)) console.log(`${r.id.padEnd(20)} ${String(r.win).padStart(3)}%  (${r.n} fights)`);
    }
}

const MODES = { units: unitsMode, squads: squadsMode, stars: starsMode, traits: traitsMode, gauntlet: gauntletMode, items: itemsMode };
if (MODES[MODE]) MODES[MODE]();
else console.error(`Unknown mode ${MODE} (one of: ${Object.keys(MODES).join(', ')})`);
