// The Rift Horde shop: permanent upgrades bought with gold earned in runs. Each rank adds
// `per` to a hero stat at the start of every run (see heroMods in sim/hero.js); `reroll` and
// `banish` give that many uses of each at level-ups, and `revive` that many Second Winds. A rank costs more the higher it is, and
// every rank bought anywhere makes the rest a little dearer. Heroes are bought in the shop too
// (their `cost` in data/heroes.js).
// `icon` is an effects sprite, or 'category:key' for any other skin sprite.
export const META_UPGRADES = {
    might:     { name: 'Might',     icon: 'spell_buff',     stat: 'might',  per: 0.05,  max: 5, base: 60,  text: v => `Damage +${Math.round(v * 100)}%` },
    vitality:  { name: 'Vitality',  icon: 'health_regen',   stat: 'maxHp',  per: 0.1,   max: 5, base: 50,  text: v => `Max HP +${Math.round(v * 100)}%` },
    swiftness: { name: 'Swiftness', icon: 'spell_teleport', stat: 'move',   per: 0.05,  max: 3, base: 70,  text: v => `Move speed +${Math.round(v * 100)}%` },
    greed:     { name: 'Greed',     icon: 'materials:gold', stat: 'greed',  per: 0.1,   max: 5, base: 40,  text: v => `Gold +${Math.round(v * 100)}%` },
    plating:   { name: 'Plating',   icon: 'shield_block',   stat: 'armor',  per: 1,     max: 3, base: 90,  text: v => `Armor +${v}` },
    recovery:  { name: 'Recovery',  icon: 'heal_tick',      stat: 'regen',  per: 0.2,   max: 3, base: 70,  text: v => `Heal ${v.toFixed(1)} HP a second` },
    haste:     { name: 'Haste',     icon: 'speed_trail',    stat: 'haste',  per: -0.03, max: 3, base: 90,  text: v => `Cooldowns ${Math.round(v * 100)}%` },
    magnet:    { name: 'Magnet',    icon: 'loot_drop',      stat: 'magnet', per: 0.15,  max: 3, base: 40,  text: v => `Pickup range +${Math.round(v * 100)}%` },
    growth:    { name: 'Growth',    icon: 'xp_gain',        stat: 'growth', per: 0.05,  max: 5, base: 60,  text: v => `XP +${Math.round(v * 100)}%` },
    luck:      { name: 'Luck',      icon: 'items:hagglers_coin', stat: 'crit', per: 0.02, max: 3, base: 60, text: v => `Critical hit chance +${Math.round(v * 100)}%` },
    reroll:    { name: 'Reroll',    icon: 'spell_teleport', stat: 'reroll', per: 1,     max: 3, base: 100, text: v => `${v} reroll${v === 1 ? '' : 's'} of the level-up cards each run` },
    revive:    { name: 'Second Wind', icon: 'spell_heal',   stat: 'revive', per: 1,     max: 1, base: 300, text: () => 'Once a run, rise again at half health when you fall' },
    banish:    { name: 'Banish',    icon: 'danger',         stat: 'banish', per: 1,     max: 2, base: 120, text: v => `Banish ${v} card${v === 1 ? '' : 's'} each run: it never comes up again` },
};

export const META_IDS = Object.keys(META_UPGRADES);

/** What the next rank of `id` costs, given the ranks owned ({ id: rank }). */
export function upgradeCost(id, owned = {}) {
    const def = META_UPGRADES[id];
    const rank = owned[id] ?? 0;
    const total = Object.values(owned).reduce((s, r) => s + r, 0);
    return Math.round(def.base * (rank + 1) * (1 + 0.1 * total));
}
