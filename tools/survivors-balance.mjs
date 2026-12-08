// Rift Horde balance runs: a bot plays whole stages headless and reports how each hero fares.
//
//   npm run balance:horde                         every hero, Wild Frontiers, 8 runs each
//   npm run balance:horde -- --class evoker --runs 20 --seed 5 --realm wild_frontiers
//   npm run balance:horde -- --meta max           with every shop upgrade bought
//   npm run balance:horde -- --json               machine-readable
//
// The bot kites: it steers away from nearby enemies (closer ones push harder), drifts toward
// gems when the way is clear, and circles when nothing is near. At a pick it levels weapons
// it owns first, then takes new weapons, then passives. It plays worse than a person, so treat
// its numbers as a floor and compare heroes, weapons and tuning changes against each other.
import { createWorld, step } from '../js/survivors/sim/world.js';
import { applyChoice } from '../js/survivors/sim/progression.js';
import { HERO_IDS } from '../js/survivors/data/heroes.js';
import { WEAPONS, evolutionOf } from '../js/survivors/data/weapons.js';
import { META_UPGRADES } from '../js/survivors/data/meta.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const runs = Number(opt('runs', 6));
const seed0 = Number(opt('seed', 1));
const realmId = opt('realm', 'wild_frontiers');
const classes = opt('class', 'all') === 'all' ? HERO_IDS : opt('class').split(',');
const asJson = args.includes('--json');
const meta = opt('meta', 'none') === 'max' ? Object.fromEntries(Object.entries(META_UPGRADES).map(([k, d]) => [k, d.max])) : {};

/** The bot's move for this step. */
export function botInput(world) {
    const h = world.hero;
    let ax = 0, ay = 0, threat = 0;
    for (const e of world.pools.enemies.items) {
        if (!e.alive) continue;
        const dx = h.x - e.x, dy = h.y - e.y, d2 = dx * dx + dy * dy;
        if (d2 > 110 * 110) continue;
        const d = Math.sqrt(d2) || 1, w = (e.rank === 'normal' ? 1 : 3) * 900 / (d2 + 50);
        ax += dx / d * w; ay += dy / d * w; threat += w;
    }
    if (threat < 0.6) {
        let best = null, bd = 160 * 160;
        for (const g of world.pools.gems.items) {
            if (!g.alive) continue;
            const d2 = (g.x - h.x) ** 2 + (g.y - h.y) ** 2;
            if (d2 < bd) { bd = d2; best = g; }
        }
        if (best) { ax += (best.x - h.x) * 0.05; ay += (best.y - h.y) * 0.05; }
        else { const a = world.t * 0.25; ax += Math.cos(a) * 0.3; ay += Math.sin(a) * 0.3; }
    }
    const l = Math.hypot(ax, ay);
    return l > 0.01 ? { x: ax / l, y: ay / l } : { x: 0, y: 0 };
}

/** The bot's pick: the passive an owned weapon evolves with, then level owned weapons, then new
 *  weapons, then other passives. */
export function botPick(world) {
    const pairs = new Set(world.hero.weapons.map(w => evolutionOf(w.id)?.[1].passive).filter(Boolean));
    const score = (c) => c.type === 'weapon' ? (c.isNew ? 2 : 3) : c.type === 'passive' ? (pairs.has(c.id) && c.isNew ? 4 : 1) : 0;
    let best = 0;
    world.choices.forEach((c, i) => { if (score(c) > score(world.choices[best])) best = i; });
    return best;
}

/** Plays one stage to the end (or maxT seconds). Returns the result plus levels by minute. */
export function playStage({ classKey, realmId: realm = 'wild_frontiers', seed, maxT = 1500, meta: m = {} }) {
    const world = createWorld({ seed, classKey, realmId: realm, meta: m, events: false });
    const levelAt = {};
    while (!world.over && world.t < maxT) {
        if (world.choices) { applyChoice(world, botPick(world)); continue; }
        step(world, botInput(world));
        for (const m of [5, 10, 15]) if (levelAt[m] == null && world.t >= m * 60) levelAt[m] = world.hero.level;
    }
    return { ...(world.result ?? { cleared: false, time: world.t, kills: world.kills, level: world.hero.level, gold: 0, weapons: [] }), levelAt };
}

function main() {
    const rows = [];
    for (const classKey of classes) {
        const res = [];
        for (let r = 0; r < runs; r++) res.push(playStage({ classKey, realmId, seed: seed0 + r, meta }));
        const avg = (f) => res.reduce((s, x) => s + f(x), 0) / res.length;
        const dmg = {};
        for (const x of res) for (const w of x.weapons) dmg[w.id] = (dmg[w.id] ?? 0) + w.damage;
        const total = Object.values(dmg).reduce((s, v) => s + v, 0) || 1;
        rows.push({
            classKey, runs,
            clearRate: avg(x => x.cleared ? 1 : 0),
            avgTime: avg(x => x.time),
            avgLevel: avg(x => x.level),
            level5: avg(x => x.levelAt[5] ?? x.level), level10: avg(x => x.levelAt[10] ?? x.level),
            avgKills: avg(x => x.kills), avgGold: avg(x => x.gold), avgEvolved: avg(x => x.evolved?.length ?? 0),
            damageShare: Object.fromEntries(Object.entries(dmg).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, +(v / total).toFixed(3)])),
        });
    }
    if (asJson) { console.log(JSON.stringify({ realmId, seed: seed0, rows }, null, 2)); return; }
    const mm = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    console.log(`Rift Horde balance: ${realmId}, ${runs} runs per hero from seed ${seed0}${Object.keys(meta).length ? ', every shop upgrade' : ''}\n`);
    console.log('hero         clear  survived  lvl@5  lvl@10  level  kills  gold  evo  top weapons');
    for (const r of rows) {
        const top = Object.entries(r.damageShare).slice(0, 3).map(([k, v]) => `${WEAPONS[k]?.name ?? k} ${Math.round(v * 100)}%`).join(', ');
        console.log(`${r.classKey.padEnd(12)} ${(Math.round(r.clearRate * 100) + '%').padStart(5)}  ${mm(r.avgTime).padStart(8)}  ${r.level5.toFixed(1).padStart(5)}  ${r.level10.toFixed(1).padStart(6)}  ${r.avgLevel.toFixed(1).padStart(5)}  ${Math.round(r.avgKills).toString().padStart(5)}  ${Math.round(r.avgGold).toString().padStart(4)}  ${r.avgEvolved.toFixed(1).padStart(3)}  ${top}`);
    }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
