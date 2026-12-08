// The hero's stats: class base (data/heroes.js heroStats), plus passives picked this run,
// plus shop upgrades. Weapons read the combined modifiers through weaponStats.
import { heroStats } from '../data/heroes.js';
import { PASSIVES } from '../data/passives.js';
import { META_UPGRADES } from '../data/meta.js';
import { WEAPONS, weaponStats } from '../data/weapons.js';
import { BASE_MAGNET } from '../data/economy.js';

/** Sums `per` x rank of every source that raises `stat`. */
function bonus(table, ranks, stat) {
    let v = 0;
    for (const [id, r] of Object.entries(ranks ?? {})) {
        const d = table[id];
        if (d?.stat === stat) v += d.per * r;
    }
    return v;
}

/**
 * The hero's modifiers from passives ({ id: level }) and shop upgrades ({ id: rank }):
 *   might, haste, area, speed, duration  multipliers     count, armor  flat additions
 *   move, maxHp, magnet, greed, growth   multipliers     crit, regen  additions (chance, HP/s)
 */
export function heroMods(classKey, passives = {}, meta = {}) {
    const base = heroStats(classKey);
    const b = (stat) => bonus(PASSIVES, passives, stat) + bonus(META_UPGRADES, meta, stat);
    return {
        might: base.might * (1 + b('might')),
        haste: Math.max(0.4, 1 + b('haste')),
        area: 1 + b('area'),
        count: Math.round(b('count')),
        speed: 1 + b('speed'),
        duration: 1 + b('duration'),
        armor: base.armor + Math.round(b('armor')),
        move: base.speed * (1 + b('move')),
        maxHp: Math.round(base.maxHp * (1 + b('maxHp'))),
        magnet: BASE_MAGNET * (1 + b('magnet')),
        greed: 1 + b('greed'),
        growth: 1 + b('growth'),
        crit: b('crit'),
        regen: base.regen + b('regen'),
    };
}

/** Recomputes the hero's derived stats and every weapon's stats after a pick. */
export function refreshHero(world) {
    const h = world.hero;
    const passives = Object.fromEntries(h.passives.map(p => [p.id, p.level]));
    const m = heroMods(world.classKey, passives, world.meta);
    const grew = m.maxHp - (h.maxHp ?? m.maxHp);
    h.mods = m;
    h.maxHp = m.maxHp;
    if (grew > 0) h.hp += grew;               // more max HP fills the new part
    h.hp = Math.min(h.hp ?? m.maxHp, h.maxHp);
    h.speed = m.move;
    h.armor = m.armor;
    h.magnet = m.magnet;
    for (const w of h.weapons) w.stats = weaponStats(WEAPONS[w.id], w.level, m);
}
