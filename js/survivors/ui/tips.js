// Tooltip text for weapons and passives (shown through ui-kit's data-tip tips): what it does,
// its stats at the current level, and what the next level adds. First line is the heading.
import { WEAPONS, EVOLUTIONS, evolutionOf, levelDelta, deltaText } from '../data/weapons.js';
import { PASSIVES } from '../data/passives.js';
import { WEAPON_MAX_LEVEL } from '../data/economy.js';

const STATUS_NAMES = { burn: 'Burns', poison: 'Poisons', slow: 'Slows', stun: 'Stuns', freeze: 'Freezes', weaken: 'Weakens', confuse: 'Confuses' };
const round = (v, d = 1) => Number(v.toFixed(d)).toString();

/** The stat lines a weapon shows, from its computed stats (data/weapons.js weaponStats). */
export function weaponStatLines(def, s) {
    const out = [`Damage ${Math.round(s.dmg)}`];
    if (def.behaviour === 'tether') out.push(`Drains every ${round(s.cd, 2)}s`);
    else if (def.behaviour === 'aura') out.push(`Pulses every ${round(s.cd, 2)}s`);
    else if (def.behaviour === 'orbit') out.push(`On for ${round(s.duration)}s, off for ${round(s.cd)}s`);
    else out.push(`Cooldown ${round(s.cd, 2)}s`);
    if (s.count != null && Math.round(s.count) > 1) out.push(`${Math.round(s.count)} at once`);
    if (s.chains) out.push(`Leaps ${s.chains} time${s.chains === 1 ? '' : 's'}`);
    if (s.pierce) out.push(`Pierces ${s.pierce}`);
    if (def.behaviour === 'zone' && !s.once) out.push(`Lasts ${round(s.duration)}s`);
    if (s.radius && def.behaviour !== 'orbit') out.push(`${def.behaviour === 'tether' || def.behaviour === 'chain' || def.behaviour === 'boomerang' ? 'Reach' : 'Radius'} ${Math.round(s.radius)}`);
    if (s.lifesteal) out.push(`Heals ${Math.round(s.lifesteal * 100)}% of damage`);
    if (s.pull) out.push(`Pulls foes in`);
    if (s.status) {
        const chance = s.statusChance < 1 ? ` (${Math.round(s.statusChance * 100)}% chance)` : '';
        const dot = s.statusPow && (s.status === 'burn' || s.status === 'poison') ? `, ${round(s.statusPow)}/s` : '';
        out.push(`${STATUS_NAMES[s.status] ?? s.status} for ${round(s.statusTime ?? 1)}s${dot}${chance}`);
    }
    return out;
}

/**
 * A weapon's tip: name and level, what it does, its stats now, the next level, and how it
 * evolves (or what it evolved from). `passives`: ids the hero holds, to mark a recipe ready.
 */
export function weaponTip(id, level, stats, passives = []) {
    const def = WEAPONS[id];
    if (def.evolved) {
        return [`${def.name} (evolved)`, def.desc, ...weaponStatLines(def, stats).map(l => `· ${l}`),
            `Evolved from ${WEAPONS[def.from].name} with ${PASSIVES[def.passive].name}.`].join('\n');
    }
    const next = level < WEAPON_MAX_LEVEL ? `Next level: ${deltaText(levelDelta(def, level + 1))}` : 'At its highest level.';
    const evo = evolutionOf(id);
    const lines = [`${def.name} (level ${level}/${WEAPON_MAX_LEVEL})`, def.desc, ...weaponStatLines(def, stats).map(l => `· ${l}`), next];
    if (evo) {
        const [, e] = evo;
        const has = passives.includes(e.passive);
        lines.push(`Evolves at level ${WEAPON_MAX_LEVEL} with ${PASSIVES[e.passive].name}${has ? ' (held)' : ''}: open an elite's chest.`);
    }
    return lines.join('\n');
}

/** A passive's tip: name and level, what it gives in total, the next level, and what it evolves. */
export function passiveTip(id, level, weapons = []) {
    const def = PASSIVES[id];
    const next = level < def.max ? `Next level: ${def.text(def.per)} more` : 'At its highest level.';
    const lines = [`${def.name} (level ${level}/${def.max})`, `Now: ${def.text(def.per * level)}`, next];
    const evolves = Object.values(EVOLUTIONS).filter(e => e.passive === id && weapons.includes(e.from)).map(e => WEAPONS[e.from].name);
    if (evolves.length) lines.push(`Lets ${evolves.join(' and ')} evolve.`);
    return lines.join('\n');
}
