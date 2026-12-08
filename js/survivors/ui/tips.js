// Tooltip text for weapons and passives (shown through ui-kit's data-tip tips): what it does,
// its stats at the current level, and what the next level adds. First line is the heading.
import { WEAPONS, levelDelta, deltaText } from '../data/weapons.js';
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

/** A weapon's tip: name and level, what it does, its stats now, and the next level. */
export function weaponTip(id, level, stats) {
    const def = WEAPONS[id];
    const next = level < WEAPON_MAX_LEVEL ? `Next level: ${deltaText(levelDelta(def, level + 1))}` : 'At its highest level.';
    return [`${def.name} (level ${level}/${WEAPON_MAX_LEVEL})`, def.desc, ...weaponStatLines(def, stats).map(l => `· ${l}`), next].join('\n');
}

/** A passive's tip: name and level, what it gives in total, and the next level. */
export function passiveTip(id, level) {
    const def = PASSIVES[id];
    const next = level < def.max ? `Next level: ${def.text(def.per)} more` : 'At its highest level.';
    return [`${def.name} (level ${level}/${def.max})`, `Now: ${def.text(def.per * level)}`, next].join('\n');
}
