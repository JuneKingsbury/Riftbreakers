// Rift Horde passives: items picked at level-ups that raise a hero stat. Each level adds
// `per` to `stat` (see heroMods in sim/hero.js). `max` is its top level.
// `icon` is an effects sprite, or 'category:key' for any other skin sprite.
export const PASSIVES = {
    might:     { name: 'Might',     icon: 'spell_buff',        stat: 'might',    per: 0.1,   max: 5, text: v => `Damage +${Math.round(v * 100)}%` },
    haste:     { name: 'Haste',     icon: 'speed_trail',       stat: 'haste',    per: -0.07, max: 5, text: v => `Cooldowns ${Math.round(v * 100)}%` },
    swiftness: { name: 'Swiftness', icon: 'spell_teleport',    stat: 'move',     per: 0.08,  max: 5, text: v => `Move speed +${Math.round(v * 100)}%` },
    vigor:     { name: 'Vigor',     icon: 'health_regen',      stat: 'maxHp',    per: 0.15,  max: 5, text: v => `Max HP +${Math.round(v * 100)}%` },
    plating:   { name: 'Plating',   icon: 'shield_block',      stat: 'armor',    per: 1,     max: 5, text: v => `Armor +${v}` },
    reach:     { name: 'Reach',     icon: 'spell_cast',        stat: 'area',     per: 0.1,   max: 5, text: v => `Area +${Math.round(v * 100)}%` },
    multishot: { name: 'Multishot', icon: 'projectile_arcane', stat: 'count',    per: 1,     max: 2, text: v => `+${v} shot to every weapon` },
    magnet:    { name: 'Magnet',    icon: 'loot_drop',         stat: 'magnet',   per: 0.3,   max: 5, text: v => `Pickup range +${Math.round(v * 100)}%` },
    recovery:  { name: 'Recovery',  icon: 'heal_tick',         stat: 'regen',    per: 0.3,   max: 5, text: v => `Heal ${v.toFixed(1)} HP a second` },
    focus:     { name: 'Focus',     icon: 'mana_regen',        stat: 'duration', per: 0.1,   max: 5, text: v => `Effects last +${Math.round(v * 100)}%` },
    velocity:  { name: 'Velocity',  icon: 'turret_shot',       stat: 'speed',    per: 0.12,  max: 5, text: v => `Projectile speed +${Math.round(v * 100)}%` },
    growth:    { name: 'Growth',    icon: 'xp_gain',           stat: 'growth',   per: 0.08,  max: 5, text: v => `XP +${Math.round(v * 100)}%` },
    greed:     { name: 'Greed',     icon: 'materials:gold',    stat: 'greed',    per: 0.1,   max: 5, text: v => `Gold +${Math.round(v * 100)}%` },
    luck:      { name: 'Luck',      icon: 'items:hagglers_coin', stat: 'crit',   per: 0.04,  max: 5, text: v => `Critical hit chance +${Math.round(v * 100)}%` },
};

export const PASSIVE_IDS = Object.keys(PASSIVES);
