// Rift Arena items: picked from a pop-up every few rounds (economy.js ITEM_*), then equipped
// on one unit each (up to MAX_ITEMS_PER_UNIT on a unit). Kept apart from the main game's
// equipment: these are battle-effect blocks, like trait bonuses.
//
// Fields:
//   id      unique key, saved in runs (don't rename)
//   name    shown name
//   tier    1 basic (offered early), 2 major (offered from ITEM_MAJOR_ROUND)
//   icon    an item sprite in the skin (skins/*/manifest.json items), for the look only
//   suits   roles it is meant for: the AI equips opponents by it, and the shop UI hints with it
//   desc    what it does, shown to the player
//   fx      the effect block, the same vocabulary as a trait breakpoint (data/traits.js):
//           statMods, statPct, statuses, passives, triggers, ct, mana
//           (statMods.mpRegen is mana gained each turn; mana is mana at the start)
//
// Order matters: offers are rolled from this list with the run's seeded Rng. Append.

const PHYS = ['brawler', 'skirmisher', 'marksman'];
const MAGIC = ['arcanist', 'mystic'];
const FRONT = ['guardian', 'brawler'];
const ANY = ['guardian', 'brawler', 'skirmisher', 'marksman', 'arcanist', 'mystic'];

export const ITEMS = [
    // ---- Tier 1: basics ----
    { id: 'hearthstone_pendant', name: 'Hearthstone Pendant', tier: 1, icon: 'hearthstone_pendant', suits: FRONT,
      desc: '+20% max HP.', fx: { statPct: { maxHp: 0.2 } } },
    { id: 'tempered_blade', name: 'Tempered Blade', tier: 1, icon: 'tempered_blade', suits: PHYS,
      desc: '+20% ATK.', fx: { statPct: { atk: 0.2 } } },
    { id: 'arcane_amplifier', name: 'Arcane Amplifier', tier: 1, icon: 'arcane_amplifier', suits: MAGIC,
      desc: '+20% MAT and +3 mana each turn.', fx: { statPct: { mat: 0.2 }, statMods: { mpRegen: 3 } } },
    { id: 'iron_brigandine', name: 'Iron Brigandine', tier: 1, icon: 'iron_brigandine', suits: FRONT,
      desc: '+4 DEF.', fx: { statMods: { def: 4 } } },
    { id: 'blight_ward', name: 'Blight Ward', tier: 1, icon: 'blight_ward', suits: ANY,
      desc: '+8 MDF, and immune to Silence, Sleep and Charm.', fx: { statMods: { mdf: 8 }, passives: ['enemy_unhushed'] } },
    { id: 'boots_of_haste', name: 'Boots of Haste', tier: 1, icon: 'boots_of_haste', suits: ANY,
      desc: '+2 SPD and +1 Move.', fx: { statMods: { spd: 2, move: 1 } } },
    { id: 'strikers_band', name: "Striker's Band", tier: 1, icon: 'strikers_band', suits: PHYS,
      desc: '+20% crit.', fx: { statMods: { crit: 20 } } },
    { id: 'ghost_step_charm', name: 'Ghost-Step Charm', tier: 1, icon: 'ghost_step_charm', suits: ANY,
      desc: 'Starts Veiled (3 turns): the first attack against it misses.',
      fx: { statuses: [{ status: 'slipped', duration: 3 }] } },
    { id: 'seedkeepers_locket', name: "Seedkeeper's Locket", tier: 1, icon: 'seedkeepers_locket', suits: FRONT,
      desc: 'Starts with Regen (4 turns).', fx: { statuses: [{ status: 'regen', duration: 4 }] } },
    { id: 'rally_brew', name: 'Rally Brew', tier: 1, icon: 'rally_brew', suits: ANY,
      desc: 'A 50 CT head start and Haste (2 turns): it opens the fight.', fx: { ct: 50, statuses: [{ status: 'haste', duration: 2 }] } },

    // ---- Tier 2: build-defining ----
    { id: 'sanguine_fang', name: 'Sanguine Fang', tier: 2, icon: 'sanguine_fang', suits: PHYS,
      desc: 'Heals for 30% of the damage it deals.', fx: { passives: ['enemy_leeching'] } },
    { id: 'ember_sigil', name: 'Ember Sigil', tier: 2, icon: 'ember_sigil', suits: ANY,
      desc: 'Starts Undying: the first killing blow leaves it at 1 HP.', fx: { statuses: [{ status: 'reraise', duration: 99 }] } },
    { id: 'thornweave_vest', name: 'Thornweave Vest', tier: 2, icon: 'thornweave_vest', suits: ['guardian'],
      desc: '+2 DEF. Melee attackers take 25% of their damage back.',
      fx: { statMods: { def: 2 }, passives: ['relic_thorns'] } },
    { id: 'warlords_banner', name: "Warlord's Banner", tier: 2, icon: 'warlords_banner', suits: ['brawler', 'skirmisher'],
      desc: '+10% ATK. A takedown gives it a full turn and heals it 20%.',
      fx: { statPct: { atk: 0.1 }, triggers: [{ on: 'kill', ct: 100, healPct: 0.2, text: 'Onward!' }] } },
    { id: 'crystal_aegis', name: 'Crystal Aegis', tier: 2, icon: 'crystal_aegis', suits: ANY,
      desc: '+6 MDF, and starts with Reflect (3 turns): spells bounce back at their caster.',
      fx: { statMods: { mdf: 6 }, statuses: [{ status: 'reflect', duration: 3 }] } },
    { id: 'tower_shield', name: 'Tower Shield', tier: 2, icon: 'tower_shield', suits: ['guardian'],
      desc: 'Starts with Protect (6 turns), and often steps in to take blows meant for adjacent allies.',
      fx: { statuses: [{ status: 'protect', duration: 6 }], passives: ['enemy_shield_ally'] } },
    { id: 'hawkeye_visor', name: 'Hawkeye Visor', tier: 2, icon: 'hawkeye_visor', suits: ['marksman', 'skirmisher'],
      desc: '+20% physical damage, and its attacks are much harder to dodge.',
      fx: { passives: ['eagle_eye', 'concentrate'] } },
    { id: 'ley_battery', name: 'Ley Battery', tier: 2, icon: 'ley_battery', suits: ['arcanist'],
      desc: '+10% MAT. Its spells charge twice as fast, and it gains 15 mana whenever a foe falls.',
      fx: { statPct: { mat: 0.1 }, passives: ['swiftcast'], triggers: [{ on: 'enemyDown', mp: 15 }] } },
    { id: 'bloodstone_pendant', name: 'Bloodstone Pendant', tier: 2, icon: 'bloodstone_pendant', suits: FRONT,
      desc: 'The first time it drops below half HP, it heals 15% and gains Protect (3 turns).',
      fx: { triggers: [{ on: 'hpBelow', pct: 0.5, healPct: 0.15, status: { status: 'protect', duration: 3 }, text: 'Bloodstone!' }] } },
    { id: 'berserkers_wraps', name: "Berserker's Wraps", tier: 2, icon: 'berserkers_wraps', suits: ['brawler'],
      desc: '+10% ATK, +30% physical damage below half HP, and Haste (2 turns) the first time it drops below a quarter.',
      fx: { statPct: { atk: 0.1 }, passives: ['bloodlust'], triggers: [{ on: 'hpBelow', pct: 0.25, status: { status: 'haste', duration: 2 }, text: 'Berserk!' }] } },
    { id: 'healers_pendant', name: "Healer's Pendant", tier: 2, icon: 'healers_pendant', suits: ['mystic'],
      desc: '+15% max HP. Its healing is 30% stronger, and it is immune to Silence, Sleep and Charm.',
      fx: { statPct: { maxHp: 0.15 }, passives: ['benediction', 'enemy_unhushed'] } },
    { id: 'venom_vial', name: 'Venom Vial', tier: 2, icon: 'venom_vial', suits: ANY,
      desc: 'Melee attackers may be poisoned (3 turns), and the statuses it inflicts last 1 turn longer.',
      fx: { passives: ['toxic_blood', 'virulence'] } },
    { id: 'rams_horn_maul', name: "Ram's Horn Maul", tier: 2, icon: 'rams_horn_maul', suits: FRONT,
      desc: 'Its melee hits may shove the target back a tile.',
      fx: { passives: ['rams_horn'] } },
    { id: 'riftwalker_boots', name: 'Riftwalker Boots', tier: 2, icon: 'riftwalker_boots', suits: ['marksman', 'arcanist', 'mystic'],
      desc: '+1 Move. When hit, it may slip away up to 3 tiles from the attacker.',
      fx: { statMods: { move: 1 }, passives: ['phase_shift'] } },

    // ---- Mana (added with skills, Dec 2026) ----
    { id: 'mana_draught', name: 'Mana Draught', tier: 1, icon: 'mana_potion', suits: ANY,
      desc: 'Starts each fight with 40 mana: its skill comes sooner.', fx: { mana: 40 } },
    { id: 'crystal_capacitor', name: 'Crystal Capacitor', tier: 2, icon: 'crystal_capacitor', suits: ['arcanist', 'mystic', 'marksman'],
      desc: 'Starts with 30 mana and gains 6 mana each turn.', fx: { mana: 30, statMods: { mpRegen: 6 } } },
];

export const ITEM_BY_ID = Object.fromEntries(ITEMS.map(i => [i.id, i]));
