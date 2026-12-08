// Rift Horde weapons. Each fires on its own; picking it again at a level-up raises its level
// (1 to WEAPON_MAX_LEVEL), and each level adds the change in `levels` (levels[0] is level 2).
//
//   behaviour  how it attacks (sim/weapons.js): projectile, orbit, aura, chain, zone, tether,
//              nova, arc, boomerang
//   element    picks the look (tactical/fx-presets.js elementPalette / elementProjectileSprite),
//              and the status some elements apply
//   icon       effects sprite shown on its card and slot
//   base       stats at level 1:
//     dmg      damage per hit          cd       seconds between volleys (orbit: off time)
//     count    projectiles / orbs / strikes per volley
//     size     hit radius, world px    speed    projectile speed, world px/s (orbit: rad/s)
//     pierce   extra enemies a projectile passes through
//     duration projectile life / orbit on-time, seconds
//     radius   orbit distance / aura radius / chain reach, world px
//     knock    knockback, world px/s   chains   extra jumps (chain)
//     status   'burn' | 'poison' (statusPow: damage/s) | 'slow' | 'stun' | 'freeze' | 'weaken'
//              | 'confuse', with statusChance (0..1) and statusTime (seconds)
//     aim      projectile: 'nearest' (one each) | 'fan' (a spread at the nearest) | 'facing'      homing  projectile turns toward targets
//     hitEvery orbit/aura/zone/tether: seconds before the same enemy can be hit again
//     zone:    range (how far away it lands), pull (px/s toward its middle), delay (s before it
//              lands), once (hits a single time)
//     tether:  radius (reach), lifesteal (share of damage healed)
//     arc:     angle (radians swept)        boomerang: radius (how far it flies out)
//     look     render hints: 'hero' draws the hero's own image (Phantasm); 'orb' a round
//              projectile that bobs instead of turning to its flight direction (Spirit Wisps)
//
// Area, cooldown, count, speed and duration passives scale these (weaponStats).
import { WEAPON_MAX_LEVEL } from './economy.js';

export const WEAPONS = {
    fire_bolt: {
        name: 'Fire Bolt', element: 'fire', behaviour: 'projectile', icon: 'fire', motion: 'cast',
        desc: 'Hurls a bolt of fire at the nearest enemy. Sets it burning.',
        base: { dmg: 10, cd: 1.15, count: 1, size: 6, speed: 190, pierce: 0, duration: 1.6, aim: 'nearest',
            status: 'burn', statusChance: 1, statusPow: 3, statusTime: 2 },
        levels: [{ dmg: 5 }, { count: 1 }, { cd: -0.15 }, { dmg: 5, statusPow: 2 }, { count: 1 }, { pierce: 1 }, { dmg: 8 }],
    },
    rune_arrow: {
        name: 'Rune Arrow', element: 'arcane', behaviour: 'projectile', icon: 'projectile_arrow', motion: 'shot', sprite: 'projectile_arrow',
        desc: 'Looses a fan of runed arrows at the nearest enemy. They pierce the crowd.',
        base: { dmg: 9, cd: 0.9, count: 1, size: 5, speed: 280, pierce: 2, duration: 1.2, aim: 'fan', spread: 0.16 },
        levels: [{ count: 1 }, { dmg: 4 }, { pierce: 1 }, { count: 1 }, { cd: -0.12 }, { dmg: 5 }, { count: 1, pierce: 1 }],
    },
    ward: {
        name: 'Ward', element: 'holy', behaviour: 'orbit', icon: 'spell_shield', sprite: 'spell_shield',
        desc: 'Shields circle you, battering and shoving back anything they touch.',
        base: { dmg: 14, cd: 1, count: 2, size: 11, speed: 3.4, radius: 32, duration: 4.5, knock: 70, hitEvery: 0.4 },
        levels: [{ count: 1 }, { dmg: 4 }, { area: 0.2 }, { count: 1 }, { duration: 1 }, { dmg: 5 }, { count: 1 }],
    },
    chain_thunder: {
        name: 'Chain Thunder', element: 'thunder', behaviour: 'chain', icon: 'projectile_bolt', motion: 'cast',
        desc: 'Lightning strikes an enemy and leaps to others nearby. May stun.',
        base: { dmg: 14, cd: 2.2, count: 1, radius: 230, chains: 2, chainRange: 80,
            status: 'stun', statusChance: 0.25, statusTime: 0.5 },
        levels: [{ chains: 1 }, { dmg: 6 }, { count: 1 }, { cd: -0.3 }, { chains: 1 }, { dmg: 8 }, { count: 1, statusChance: 0.15 }],
    },
    spirit_wisps: {
        name: 'Spirit Wisps', element: 'spirit', behaviour: 'projectile', icon: 'summon_sparkle', motion: 'cast', sprite: 'summon_arrive', look: 'orb',
        desc: 'Wisps drift out and seek the nearest foes.',
        base: { dmg: 7, cd: 1.5, count: 2, size: 6, speed: 125, pierce: 0, duration: 3, aim: 'nearest', homing: 4 },
        levels: [{ count: 1 }, { dmg: 3 }, { duration: 1 }, { count: 1 }, { cd: -0.2 }, { dmg: 4, pierce: 1 }, { count: 2 }],
    },
    thorn_ring: {
        name: 'Thorn Ring', element: 'nature', behaviour: 'aura', icon: 'spell_growth',
        desc: 'Thorns lash everything close to you and poison it.',
        base: { dmg: 4, cd: 0.6, radius: 42, hitEvery: 0.6, status: 'poison', statusChance: 1, statusPow: 2, statusTime: 2 },
        levels: [{ area: 0.15 }, { dmg: 2 }, { cd: -0.08 }, { area: 0.15 }, { dmg: 3 }, { area: 0.2 }, { dmg: 4 }],
    },

    // ---- Signature weapons of the bought heroes (themed on each class's kit) ----
    acid_flask: {
        name: 'Acid Flask', element: 'alchemy', behaviour: 'zone', icon: 'items:mana_potion', motion: 'cast', color: '#9adf3a',
        desc: 'Lobs a flask that bursts into a puddle of acid. Everything in it is poisoned.',
        base: { dmg: 4, cd: 2.6, count: 1, radius: 22, duration: 2.5, hitEvery: 0.5, range: 150, delay: 0.45,
            status: 'poison', statusChance: 1, statusPow: 2, statusTime: 2 },
        levels: [{ dmg: 2 }, { count: 1 }, { area: 0.15 }, { duration: 1, statusPow: 1 }, { count: 1 }, { cd: -0.4 }, { dmg: 2, area: 0.15 }],
    },
    life_drain: {
        name: 'Life Drain', element: 'necrotic', behaviour: 'tether', icon: 'death', motion: 'cast',
        desc: 'Draws the life out of the nearest enemy, healing you a little.',
        base: { dmg: 4, cd: 0.25, count: 1, radius: 110, hitEvery: 0.25, lifesteal: 0.08 },
        levels: [{ dmg: 2 }, { count: 1 }, { radius: 25 }, { dmg: 2 }, { count: 1 }, { lifesteal: 0.04 }, { dmg: 3, count: 1 }],
    },
    phantasm: {
        name: 'Phantasm', element: 'illusion', behaviour: 'orbit', icon: 'spell_summon', look: 'hero',
        desc: 'Phantom copies of you whirl around, leaving foes confused and wandering off.',
        base: { dmg: 11, cd: 1.2, count: 2, size: 10, speed: 2.6, radius: 48, duration: 5, knock: 40, hitEvery: 0.5,
            status: 'confuse', statusChance: 0.5, statusTime: 1.5 },
        levels: [{ dmg: 4 }, { count: 1 }, { statusChance: 0.2 }, { count: 1 }, { duration: 1.5 }, { dmg: 5 }, { count: 1 }],
    },
    temporal_slip: {
        name: 'Temporal Slip', element: 'arcane', behaviour: 'aura', icon: 'spell_divination',
        desc: 'Time drags around you: nearby foes slow to a crawl and wear away.',
        base: { dmg: 7, cd: 0.6, radius: 66, hitEvery: 0.6, status: 'slow', statusChance: 1, statusTime: 1.2 },
        levels: [{ area: 0.15 }, { dmg: 2 }, { area: 0.15 }, { cd: -0.15 }, { dmg: 2 }, { area: 0.2 }, { dmg: 3 }],
    },
    stone_fist: {
        name: 'Stone Fist', element: 'earth', behaviour: 'nova', icon: 'hit', motion: 'cast',
        desc: 'Slams the ground, hurling back everything close to you.',
        base: { dmg: 16, cd: 1.9, radius: 62, knock: 260 },
        levels: [{ dmg: 6 }, { area: 0.15 }, { cd: -0.3 }, { dmg: 8 }, { area: 0.15 }, { knock: 80, cd: -0.3 }, { dmg: 12 }],
    },
    cleave: {
        name: 'Cleave', element: 'command', behaviour: 'arc', icon: 'attack_swing', motion: 'attack', sprite: 'attack_swing',
        desc: 'A wide sweep of the blade toward the nearest foe. Hits hard.',
        base: { dmg: 18, cd: 1.1, count: 1, radius: 52, angle: 2.1, knock: 120 },
        levels: [{ dmg: 6 }, { area: 0.15 }, { count: 1 }, { cd: -0.2 }, { dmg: 8 }, { area: 0.2 }, { count: 1, dmg: 8 }],
    },
    rune_edge: {
        name: 'Rune Edge', element: 'shadow', behaviour: 'boomerang', icon: 'slash', motion: 'attack',
        desc: 'A spinning runed blade flies out and back, cutting all in its path. Leaves them weakened.',
        base: { dmg: 11, cd: 1.6, count: 1, size: 8, speed: 210, radius: 130,
            status: 'weaken', statusChance: 1, statusTime: 3 },
        levels: [{ dmg: 4 }, { count: 1 }, { area: 0.2 }, { dmg: 5 }, { count: 1 }, { cd: -0.3 }, { dmg: 8, count: 1 }],
    },

    // ---- More weapons for every hero ----
    frost_nova: {
        name: 'Frost Nova', element: 'ice', behaviour: 'nova', icon: 'freezing', motion: 'cast',
        desc: 'A burst of cold around you freezes the nearest foes solid.',
        base: { dmg: 8, cd: 3.5, radius: 58, knock: 40, status: 'freeze', statusChance: 1, statusTime: 1.2 },
        levels: [{ area: 0.15 }, { dmg: 4 }, { cd: -0.5 }, { statusTime: 0.5 }, { area: 0.2 }, { dmg: 6 }, { cd: -0.5, statusTime: 0.5 }],
    },
    smite: {
        name: 'Smite', element: 'holy', behaviour: 'zone', icon: 'smite', motion: 'cast', sprite: 'smite',
        desc: 'Holy light crashes down on foes around you.',
        base: { dmg: 16, cd: 2, count: 1, radius: 18, duration: 0.25, delay: 0.3, range: 200, once: true, knock: 60 },
        levels: [{ count: 1 }, { dmg: 6 }, { count: 1 }, { area: 0.2 }, { cd: -0.3 }, { count: 1 }, { dmg: 10 }],
    },
    void_rift: {
        name: 'Void Rift', element: 'void', behaviour: 'zone', icon: 'portal', motion: 'cast', sprite: 'portal',
        desc: 'Tears open a rift that drags nearby foes in and grinds them down.',
        base: { dmg: 2, cd: 5, count: 1, radius: 32, duration: 3, hitEvery: 0.5, range: 140, delay: 0.2, pull: 40 },
        levels: [{ dmg: 1 }, { area: 0.15 }, { duration: 1 }, { count: 1 }, { pull: 20, dmg: 1 }, { cd: -0.8 }, { area: 0.2, dmg: 2 }],
    },
    arrow_rain: {
        name: 'Arrow Rain', element: 'arcane', behaviour: 'zone', icon: 'projectile_arrow', motion: 'shot',
        desc: 'Arrows rain down on the thickest of the crowd for a few seconds.',
        base: { dmg: 4, cd: 3.4, count: 1, radius: 30, duration: 2, hitEvery: 0.4, range: 180, delay: 0.5 },
        levels: [{ dmg: 2 }, { duration: 1 }, { area: 0.2 }, { count: 1 }, { dmg: 3 }, { cd: -0.6 }, { count: 1, dmg: 3 }],
    },
};

// ---- Evolutions ----------------------------------------------------------------------------
// A weapon at its top level, held together with its paired passive (any level), evolves the next
// time the hero opens an elite's chest: it becomes a stronger weapon of the same kind. An evolved
// weapon has no levels of its own; its stats are the base weapon's top-level stats with `boost`
// applied (mul: multiplied, add: added). Its tip and the collection show the recipe.
export const EVOLUTIONS = {
    sunfire_barrage:  { from: 'fire_bolt',     passive: 'haste',     name: 'Sunfire Barrage',
        desc: 'A storm of fire bolts that pierce the crowd and leave it burning.', boost: { mul: { dmg: 1.4, statusPow: 2 }, add: { count: 2, pierce: 2 } } },
    runestorm:        { from: 'rune_arrow',    passive: 'multishot', name: 'Runestorm',
        desc: 'A wide fan of runed arrows that cut through everything in a line.', boost: { mul: { dmg: 1.5 }, add: { count: 3, pierce: 3 } } },
    bulwark_halo:     { from: 'ward',          passive: 'plating',   name: 'Bulwark Halo',
        desc: 'A ring of shields that never stops turning, hurling foes away.', boost: { mul: { dmg: 1.6, knock: 1.6 }, add: { count: 2, duration: 99 } } },
    stormcaller:      { from: 'chain_thunder', passive: 'reach',     name: 'Stormcaller',
        desc: 'Lightning leaps through the whole crowd, stunning as it goes.', boost: { mul: { dmg: 1.5, cd: 0.7 }, add: { chains: 4, statusChance: 0.3 } } },
    soul_swarm:       { from: 'spirit_wisps',  passive: 'focus',     name: 'Soul Swarm',
        desc: 'A cloud of hungry spirits that hunt foes down and pass through them.', boost: { mul: { dmg: 1.5 }, add: { count: 4, pierce: 2, duration: 2 } } },
    bramble_sanctum:  { from: 'thorn_ring',    passive: 'recovery',  name: 'Bramble Sanctum',
        desc: 'A wide ring of poison thorns. Nothing reaches you without bleeding for it.', boost: { mul: { dmg: 1.8, radius: 1.35, statusPow: 2 }, add: {} } },
    caustic_flood:    { from: 'acid_flask',    passive: 'reach',     name: 'Caustic Flood',
        desc: 'Flasks burst into wide lakes of acid that eat away the horde.', boost: { mul: { dmg: 1.5, radius: 1.5, statusPow: 1.5 }, add: { count: 2, duration: 1.5 } } },
    bloodfeast:       { from: 'life_drain',    passive: 'vigor',     name: 'Bloodfeast',
        desc: 'Drains many foes at once and feeds deeply on what it takes.', boost: { mul: { dmg: 1.6 }, add: { count: 3, lifesteal: 0.06, radius: 30 } } },
    hall_of_mirrors:  { from: 'phantasm',      passive: 'swiftness', name: 'Hall of Mirrors',
        desc: 'A whirl of phantoms that never fades. Foes they touch lose their way.', boost: { mul: { dmg: 1.6 }, add: { count: 2, duration: 99, statusChance: 0.3 } } },
    frozen_hour:      { from: 'temporal_slip', passive: 'haste',     name: 'Frozen Hour',
        desc: 'Time all but stops around you. Nearby foes barely move.', boost: { mul: { dmg: 1.8, radius: 1.3 }, add: { statusTime: 1 } } },
    earthshatter:     { from: 'stone_fist',    passive: 'plating',   name: 'Earthshatter',
        desc: 'The ground erupts around you, flinging the whole crowd back.', boost: { mul: { dmg: 1.7, radius: 1.3, cd: 0.75 }, add: {} } },
    reapers_arc:      { from: 'cleave',        passive: 'might',     name: 'Reaper\'s Arc',
        desc: 'Sweeps in every direction at once, cutting down all around you.', boost: { mul: { dmg: 1.5, radius: 1.2 }, add: { count: 2 } } },
    runeblade_tempest: { from: 'rune_edge',    passive: 'velocity',  name: 'Runeblade Tempest',
        desc: 'A whirlwind of runed blades flies out and back, weakening all they cut.', boost: { mul: { dmg: 1.5, radius: 1.25 }, add: { count: 3 } } },
    glacial_heart:    { from: 'frost_nova',    passive: 'focus',     name: 'Glacial Heart',
        desc: 'Waves of cold freeze everything around you, again and again.', boost: { mul: { dmg: 1.8, radius: 1.3, cd: 0.6 }, add: { statusTime: 0.5 } } },
    judgement:        { from: 'smite',         passive: 'luck',      name: 'Judgement',
        desc: 'Holy light crashes down all around you, many times over.', boost: { mul: { dmg: 1.5, radius: 1.3 }, add: { count: 4 } } },
    rift_maw:         { from: 'void_rift',     passive: 'magnet',    name: 'Rift Maw',
        desc: 'Vast rifts swallow whole swathes of the horde and grind them away.', boost: { mul: { dmg: 1.8, radius: 1.5, pull: 1.6 }, add: { count: 1, duration: 2 } } },
    skyfall:          { from: 'arrow_rain',    passive: 'velocity',  name: 'Skyfall',
        desc: 'The sky darkens with arrows wherever the crowd is thickest.', boost: { mul: { dmg: 1.6, radius: 1.3 }, add: { count: 2, duration: 1.5 } } },
};

/** A base weapon's stats at its top level, before the hero's modifiers. */
function topStats(def) {
    const s = { ...def.base };
    for (let l = 2; l <= WEAPON_MAX_LEVEL; l++) {
        for (const [k, v] of Object.entries(levelDelta(def, l))) {
            if (k === 'area') { for (const r of ['size', 'radius']) if (s[r] != null) s[r] *= 1 + v; }
            else s[k] = (s[k] ?? 0) + v;
        }
    }
    return s;
}

// Each evolution becomes a weapon of its own (evolved: true), kept out of WEAPON_IDS so it is
// never offered at a level-up.
for (const [id, ev] of Object.entries(EVOLUTIONS)) {
    const def = WEAPONS[ev.from];
    const base = topStats(def);
    for (const [k, m] of Object.entries(ev.boost.mul ?? {})) if (base[k] != null) base[k] *= m;
    for (const [k, a] of Object.entries(ev.boost.add ?? {})) base[k] = (base[k] ?? 0) + a;
    WEAPONS[id] = { ...def, name: ev.name, desc: ev.desc, base, levels: [], evolved: true, from: ev.from, passive: ev.passive };
}

/** The evolution a base weapon can become, as [id, recipe], or null. */
export function evolutionOf(weaponId) {
    return Object.entries(EVOLUTIONS).find(([, e]) => e.from === weaponId) ?? null;
}

/** Weapons that can be offered at a level-up (evolutions come only from chests). */
export const WEAPON_IDS = Object.keys(WEAPONS).filter(id => !WEAPONS[id].evolved);

/** The stat changes that take a weapon from `level - 1` to `level` (level 2+), or {}. */
export function levelDelta(def, level) {
    return def.levels[level - 2] ?? {};
}

const DELTA_TEXT = {
    dmg: v => `Damage +${v}`, count: v => `+${v} ${v === 1 ? 'shot' : 'shots'}`, cd: v => `Cooldown ${v}s`,
    area: v => `Area +${Math.round(v * 100)}%`, pierce: v => `Pierce +${v}`, duration: v => `Duration +${v}s`,
    chains: v => `+${v} jump${v === 1 ? '' : 's'}`, statusPow: v => `Damage over time +${v}/s`, statusChance: v => `Status chance +${Math.round(v * 100)}%`,
    speed: v => `Speed +${v}`, knock: v => `Knockback +${v}`, radius: v => `Reach +${v}`,
    lifesteal: v => `Lifesteal +${Math.round(v * 100)}%`, pull: v => `Pull +${v}`, statusTime: v => `Status lasts +${v}s`,
};

/** Card text for what the next level adds, e.g. "Damage +5, +1 shot". */
export function deltaText(delta) {
    return Object.entries(delta).map(([k, v]) => (DELTA_TEXT[k] ?? (x => `${k} ${x}`))(v)).join(', ');
}

/**
 * A weapon's stats at `level` after the hero's modifiers:
 *   mods.might   damage x     mods.haste  cooldown x (0.9 = 10% faster)
 *   mods.area    size/radius x            mods.count  extra shots
 *   mods.speed   projectile speed x       mods.duration  duration x
 */
export function weaponStats(def, level, mods = {}) {
    const s = { ...def.base, area: 1 };
    for (let l = 2; l <= level; l++) {
        for (const [k, v] of Object.entries(levelDelta(def, l))) s[k] = (s[k] ?? 0) + v;
    }
    const area = s.area * (mods.area ?? 1);
    s.dmg = (s.dmg ?? 0) * (mods.might ?? 1);
    s.cd = Math.max(0.1, (s.cd ?? 1) * (mods.haste ?? 1));
    if (s.count != null) s.count = s.count + (mods.count ?? 0);
    if (s.size != null) s.size *= area;
    if (s.radius != null && !['chain', 'tether', 'boomerang'].includes(def.behaviour)) s.radius *= area;
    if (s.speed != null && (def.behaviour === 'projectile' || def.behaviour === 'boomerang')) s.speed *= mods.speed ?? 1;
    if (s.duration != null) s.duration *= mods.duration ?? 1;
    if (s.statusPow != null) s.statusPow *= mods.might ?? 1;
    return s;
}
