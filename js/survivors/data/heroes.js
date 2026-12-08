// Rift Horde heroes: Riftbreak's Tier 1 classes. Each starts with a signature weapon themed
// on its kit and wears its class's starting gear (content/classes/*.js startingGear), so it
// looks like the recruit it is in the main game. Every weapon is open to every hero after that.
// Heroes without `free` are bought in the shop for `cost` gold.
//
// Base stats come from the class (JOB_STATS) through heroStats, so a sturdier class is
// sturdier here too. `free`: open from the start; the rest are bought in the shop.
import { JOB_STATS } from '../../tactical/data-registry.js';
import { BASE_REGEN } from './economy.js';

// race, body, hair, shirt, color (the shirt tint)
const look = (race, body, hair, shirt, color) => ({ race, body, hair, shirt, color });

export const HEROES = {
    warden:  { signature: 'ward',       free: true, look: look('human', 1, 2, 1, '#5a8adf'),
        blurb: 'Sturdy and armored. Shields circle you and shove the horde back.' },
    evoker:  { signature: 'fire_bolt',  free: true, look: look('human', 2, 4, 2, '#ff7a3a'),
        blurb: 'Fragile, but hits hard. Fire bolts seek out the nearest foe and set it burning.' },
    runebow: { signature: 'rune_arrow', free: true, look: look('ferin', 3, 8, 3, '#7acc5a'),
        blurb: 'Quick on their feet. Runed arrows fan out at the nearest foe and pierce the crowd.' },
    // Bought in the shop (cost: gold).
    warlord:     { signature: 'cleave',        cost: 200, look: look('human', 3, 7, 1, '#d84a3a'),
        blurb: 'A front-line fighter. Wide sweeps of the blade cut through whatever comes close.' },
    stoneshaper: { signature: 'stone_fist',    cost: 250, look: look('bufos', 1, 3, 3, '#b08a5a'),
        blurb: 'Tough as rock. Ground slams hurl the whole crowd back.' },
    alchemist:   { signature: 'acid_flask',    cost: 250, look: look('kobalos', 1, 5, 4, '#9adf3a'),
        blurb: 'Flasks of acid leave poison puddles that melt the horde as it walks through.' },
    seer:        { signature: 'temporal_slip', cost: 300, look: look('nymph', 2, 6, 2, '#88ccff'),
        blurb: 'Bends time: anything that comes near you slows to a crawl.' },
    spellblade:  { signature: 'rune_edge',     cost: 300, look: look('nymph', 4, 12, 5, '#a070ff'),
        blurb: 'A spinning runed blade flies out and back, leaving everything it cuts weakened.' },
    gravecaller: { signature: 'life_drain',    cost: 350, look: look('human', 5, 11, 5, '#7a5aa0'),
        blurb: 'Fragile, but feeds on the horde: drained life flows back to you.' },
    illusionist: { signature: 'phantasm',      cost: 400, look: look('ferin', 8, 14, 1, '#ff6688'),
        blurb: 'Phantom copies of you whirl around and send foes wandering off, confused.' },
};

export const HERO_IDS = Object.keys(HEROES);

/** The SkinManager appearance for a hero (as tactical/data/characters.js), class gear on. */
export function heroAppearance(classKey) {
    const h = HEROES[classKey];
    const gear = JOB_STATS[classKey]?.startingGear ?? {};
    return {
        race: h.look.race, bodyVariant: h.look.body, hairVariant: h.look.hair, shirtVariant: h.look.shirt,
        nameColor: h.look.color, armorKey: gear.armor ?? null, helmetKey: gear.helmet ?? null,
        weaponKey: gear.weapon ?? null, toolKey: gear.tool ?? null, clothesKey: null,
    };
}

/**
 * A hero's base stats, from its class:
 *   maxHp  60 + 1.2 x class HP          speed  world px/s, from SPD and Move
 *   might  damage x, from the better of ATK and MAT
 *   armor  flat damage taken off each hit, from DEF
 */
export function heroStats(classKey) {
    const j = JOB_STATS[classKey];
    return {
        maxHp: Math.round(60 + j.maxHp * 1.2),
        speed: Math.round(60 + j.spd * 1.5 + j.move * 3),
        might: 1 + (Math.max(j.atk, j.mat) - 10) * 0.015,
        armor: Math.floor(j.def / 4),
        regen: BASE_REGEN,
    };
}
