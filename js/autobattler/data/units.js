// Rift Arena roster: every unit the arena shop can sell. Kept apart from js/content so the
// side game never touches the main game's content tables.
//
// Fields:
//   id         unique key
//   name       shown name (stars are added on top: "Gray Wolf ★★")
//   cost       shop tier, 1-5 (also its gold price)
//   faction    trait id (data/traits.js)
//   role       trait id (data/traits.js)
//   job        an existing JOB_STATS key: an enemy job (fixed kit) or a class job (a hero,
//              whose skills grow with its stars through scaledLoadout)
//   sprite     entity sprite key for a creature (drawn the same on both sides)
//   hero       fixed composited look for a class job:
//              { race, body, hair, shirt, color, armor, helmet, weapon, tool }
//   extraAbilities  abilities on top of the job's own
//   statMods   flat stat changes at 1 star
//   stance     tactics stance for a hero (ai/default-scripts.js STANCES)
//   power      balance knob, multiplies HP and attack power (default 1)

const H = (race, body, hair, shirt, color, armor, helmet, weapon, tool = null) =>
    ({ race, body, hair, shirt, color, armor, helmet, weapon, tool });

export const UNITS = [
    // ---- Kingdom: knights, guards and court casters (human heroes) ----
    { id: 'squire',          name: 'Squire',          cost: 1, faction: 'kingdom', role: 'guardian',   job: 'novice',              sprite: 'enemy_squire', statMods: { def: 2 }, power: 0.86 },
    { id: 'crossbowman',     name: 'Crossbowman',     cost: 1, faction: 'kingdom', role: 'marksman',   job: 'raider_archer',       sprite: 'enemy_crossbowman', power: 0.98 },
    { id: 'kingdom_guard',   name: 'Kingdom Guard',   cost: 2, faction: 'kingdom', role: 'guardian',   job: 'kingdom_guard',       sprite: 'kingdom_guard', power: 1.11 },
    { id: 'court_mage',      name: 'Court Mage',      cost: 2, faction: 'kingdom', role: 'arcanist',   job: 'evoker',              hero: H('human', 2, 4, 2, '#4488ff', 'mana_weave_robe', 'mages_circlet', 'runic_wand'), power: 0.59 },
    { id: 'shieldbearer',    name: 'Shieldbearer',    cost: 3, faction: 'kingdom', role: 'guardian',   job: 'palace_shieldbearer', sprite: 'enemy_shieldbearer', power: 0.90 },
    { id: 'royal_cleric',    name: 'Royal Cleric',    cost: 3, faction: 'kingdom', role: 'mystic',     job: 'sanctifier',          hero: H('human', 4, 9, 3, '#ffcc44', 'sages_robe', 'runic_hood', 'oak_staff', 'prayer_beads'), stance: 'support', power: 0.62 },
    { id: 'crusader',        name: 'Crusader',        cost: 4, faction: 'kingdom', role: 'brawler',    job: 'paladin',             hero: H('human', 1, 2, 1, '#ffcc44', 'steel_brigandine', 'barbute', 'runic_blade', 'warded_kite_shield'), power: 0.88 },
    { id: 'high_king',       name: 'The High King',   cost: 5, faction: 'kingdom', role: 'brawler',    job: 'orc_captain',         sprite: 'boss_high_king', extraAbilities: ['royal_cleave'], power: 1.06 },

    // ---- Raiders: bandits and goblins (kobalos heroes) ----
    { id: 'raider',          name: 'Raider',          cost: 1, faction: 'raiders', role: 'brawler',    job: 'raider',              sprite: 'raider', power: 1.02 },
    { id: 'goblin',          name: 'Goblin',          cost: 1, faction: 'raiders', role: 'skirmisher', job: 'goblin',              sprite: 'enemy_goblin', power: 1.28 },
    { id: 'bandit_archer',   name: 'Bandit Archer',   cost: 1, faction: 'raiders', role: 'marksman',   job: 'raider_archer',       sprite: 'enemy_bandit_archer', power: 0.93 },
    { id: 'cutthroat',       name: 'Cutthroat',       cost: 2, faction: 'raiders', role: 'skirmisher', job: 'bandit_cutthroat',    sprite: 'enemy_cutthroat', power: 1.20 },
    { id: 'bandit_hexer',    name: 'Bandit Hexer',    cost: 2, faction: 'raiders', role: 'arcanist',   job: 'raider_hexer',        sprite: 'raider_hexer', power: 1.71 },
    { id: 'poisoner',        name: 'Poisoner',        cost: 3, faction: 'raiders', role: 'mystic',     job: 'alchemist',           hero: H('kobalos', 2, 6, 4, '#88dd44', 'padded_scout_vest', 'scouts_hood', 'poison_tipped_spear'), stance: 'support', power: 0.93 },
    { id: 'raider_brute',    name: 'Raider Brute',    cost: 3, faction: 'raiders', role: 'guardian',   job: 'orc_captain',         sprite: 'raider_brute', power: 0.73 },
    { id: 'bandit_king',     name: 'Bandit King',     cost: 5, faction: 'raiders', role: 'skirmisher', job: 'bandit_cutthroat',    sprite: 'enemy_bandit_king', extraAbilities: ['rending_maul'], statMods: { maxHp: 20, def: 3 }, power: 0.81 },

    // ---- Wildwood: beasts, plants and grove keepers (nymph heroes) ----
    { id: 'gray_wolf',       name: 'Gray Wolf',       cost: 1, faction: 'wildwood', role: 'skirmisher', job: 'wolf',               sprite: 'enemy_gray_wolf', power: 0.96 },
    { id: 'wild_boar',       name: 'Wild Boar',       cost: 1, faction: 'wildwood', role: 'brawler',    job: 'boar',               sprite: 'enemy_wild_boar', power: 0.80 },
    { id: 'grove_warden',    name: 'Grove Warden',    cost: 2, faction: 'wildwood', role: 'mystic',     job: 'warden',             hero: H('nymph', 1, 12, 3, '#44cc66', 'living_bark_armor', 'ironbark_hat', 'heartwood_staff', 'iron_shield'), stance: 'support', power: 0.99 },
    { id: 'wood_ranger',     name: 'Wood Ranger',     cost: 2, faction: 'wildwood', role: 'marksman',   job: 'runebow',            hero: H('nymph', 3, 7, 2, '#44cc66', 'huntsmans_leathers', 'rangers_hood', 'hunting_bow', 'hunters_quiver'), power: 0.80 },
    { id: 'stag',            name: 'Great Stag',      cost: 2, faction: 'wildwood', role: 'brawler',    job: 'boar',               sprite: 'deer', statMods: { spd: 1, move: 1 }, power: 1.09 },
    { id: 'thorn_beast',     name: 'Thorn Beast',     cost: 3, faction: 'wildwood', role: 'arcanist',   job: 'thorn_beast',        sprite: 'thorn_beast', power: 1.07 },
    { id: 'spore_mother',    name: 'Spore Mother',    cost: 3, faction: 'wildwood', role: 'mystic',     job: 'spore_mother',       sprite: 'enemy_spore_mother', power: 1.16 },
    { id: 'worldsinger',     name: 'Worldsinger',     cost: 4, faction: 'wildwood', role: 'arcanist',   job: 'worldsinger',        hero: H('nymph', 4, 15, 5, '#88dd44', 'thornweave_vest', 'mycelium_crown', 'staff_of_regrowth'), power: 0.60 },
    { id: 'ancient_treant',  name: 'Ancient Treant',  cost: 5, faction: 'wildwood', role: 'guardian',   job: 'orc_captain',        sprite: 'boss_ancient_treant', extraAbilities: ['bramble_lash'], statMods: { spd: -1 }, power: 0.87 },

    // ---- Crystal: golems and cave creatures (bufos heroes) ----
    { id: 'crystal_bat',     name: 'Crystal Bat',     cost: 1, faction: 'crystal', role: 'skirmisher', job: 'wolf',                sprite: 'crystal_bat', statMods: { maxHp: -4, def: 1 }, power: 1.08 },
    { id: 'shard_spider',    name: 'Shard Spider',    cost: 1, faction: 'crystal', role: 'brawler',    job: 'shard_spider',        sprite: 'shard_spider', statMods: { maxHp: 6 }, power: 1.11 },
    { id: 'crystal_golem',   name: 'Crystal Golem',   cost: 2, faction: 'crystal', role: 'guardian',   job: 'kingdom_guard',       sprite: 'crystal_golem', statMods: { spd: -1, mdf: 2 }, power: 1.21 },
    { id: 'geomancer',       name: 'Geomancer',       cost: 2, faction: 'crystal', role: 'brawler',    job: 'stoneshaper',         hero: H('bufos', 2, 3, 4, '#44ccdd', 'runic_scale_mail', 'runic_coif', 'crystalline_hammer', 'stone_hammer'), power: 0.44 },
    { id: 'prism_golem',     name: 'Prism Golem',     cost: 3, faction: 'crystal', role: 'guardian',   job: 'prism_golem',         sprite: 'enemy_prism_golem', power: 0.99 },
    { id: 'crystal_beast',   name: 'Crystal Beast',   cost: 3, faction: 'crystal', role: 'skirmisher', job: 'canopy_stalker',      sprite: 'crystal_beast', power: 0.78 },
    { id: 'runite_elemental',name: 'Runite Elemental',cost: 4, faction: 'crystal', role: 'arcanist',   job: 'shadow_mage',         sprite: 'runite_elemental', statMods: { maxHp: 14, mdf: 3 }, power: 1.51 },
    { id: 'earthshaker',     name: 'Earthshaker',     cost: 4, faction: 'crystal', role: 'brawler',    job: 'earthshaker',         hero: H('bufos', 4, 10, 1, '#44ccdd', 'runic_plate', 'horned_helm', 'runite_hammer', 'crystal_aegis'), power: 0.78 },
    { id: 'crystal_colossus',name: 'Crystal Colossus',cost: 5, faction: 'crystal', role: 'guardian',   job: 'prism_golem',         sprite: 'boss_crystal_colossus', extraAbilities: ['crystal_slam'], power: 1.12 },

    // ---- Void: things from the deep (ferin heroes) ----
    { id: 'void_walker',     name: 'Void Walker',     cost: 1, faction: 'void', role: 'arcanist',   job: 'void_walker',            sprite: 'void_walker', power: 0.71 },
    { id: 'shadow_archer',   name: 'Shadow Archer',   cost: 1, faction: 'void', role: 'marksman',   job: 'raider_archer',          sprite: 'enemy_shadow_archer', power: 0.89 },
    { id: 'void_stalker',    name: 'Void Stalker',    cost: 2, faction: 'void', role: 'brawler',    job: 'void_stalker',           sprite: 'void_stalker', power: 1.03 },
    { id: 'void_martyr',     name: 'Void Martyr',     cost: 2, faction: 'void', role: 'guardian',   job: 'void_martyr',            sprite: 'enemy_void_martyr', statMods: { def: 3 }, power: 1.20 },
    { id: 'abyssal_leech',   name: 'Abyssal Leech',   cost: 3, faction: 'void', role: 'skirmisher', job: 'abyssal_leech',          sprite: 'enemy_abyssal_leech', power: 0.82 },
    { id: 'voidblade',       name: 'Voidblade',       cost: 3, faction: 'void', role: 'brawler',    job: 'spellblade',             hero: H('ferin', 3, 5, 3, '#cc44ff', 'shadow_wraps', 'void_hunters_cowl', 'void_blade'), power: 0.51 },
    { id: 'riftcaller',      name: 'Riftcaller',      cost: 4, faction: 'void', role: 'arcanist',   job: 'riftcaller',             hero: H('ferin', 6, 11, 2, '#bb88ff', 'voidweave_robes', 'voidpulse_circlet', 'void_staff'), power: 0.55 },
    { id: 'void_horror',     name: 'Void Horror',     cost: 4, faction: 'void', role: 'guardian',   job: 'orc_captain',            sprite: 'void_horror', extraAbilities: ['abyssal_grasp'], power: 1.42 },
    { id: 'void_sovereign',  name: 'Void Sovereign',  cost: 5, faction: 'void', role: 'arcanist',   job: 'shadow_mage',            sprite: 'boss_void_sovereign', extraAbilities: ['void_burst'], statMods: { maxHp: 30, def: 4, mdf: 4 }, power: 0.96 },

    // ---- Undead: bones, shades and grave magic (pale human heroes) ----
    { id: 'bone_sentinel',   name: 'Bone Sentinel',   cost: 1, faction: 'undead', role: 'guardian',   job: 'skeleton',             sprite: 'bone_sentinel', statMods: { def: 2 }, power: 1.01 },
    { id: 'lost_soul',       name: 'Lost Soul',       cost: 1, faction: 'undead', role: 'arcanist',   job: 'spectral_wisp',        sprite: 'enemy_lost_soul', statMods: { maxHp: 8 }, power: 0.73 },
    { id: 'shade',           name: 'Shade',           cost: 2, faction: 'undead', role: 'skirmisher', job: 'bandit_cutthroat',     sprite: 'shade', power: 1.23 },
    { id: 'gravecaller',     name: 'Gravecaller',     cost: 2, faction: 'undead', role: 'mystic',     job: 'gravecaller',          hero: H('human', 5, 18, 5, '#66aaff', 'mourning_shroud', 'shadowweave_cowl', 'bone_wand', 'lantern'), power: 0.74 },
    { id: 'crypt_warden',    name: 'Crypt Warden',    cost: 3, faction: 'undead', role: 'guardian',   job: 'kingdom_guard',        sprite: 'crypt_warden', statMods: { mdf: 3 }, power: 0.88 },
    { id: 'spell_wraith',    name: 'Spell Wraith',    cost: 3, faction: 'undead', role: 'arcanist',   job: 'shadow_mage',          sprite: 'spell_wraith', statMods: { maxHp: 6 }, power: 0.87 },
    { id: 'mourner',         name: 'Mourner',         cost: 3, faction: 'undead', role: 'mystic',     job: 'lifeseer',             hero: H('human', 3, 20, 4, '#88aacc', 'spiritcloth_vestments', 'spiritweave_hat', 'soulbond_scepter', 'seers_eye'), stance: 'support', power: 1.56 },
    { id: 'lich',            name: 'Lich',            cost: 4, faction: 'undead', role: 'arcanist',   job: 'lich',                 hero: H('human', 5, 21, 5, '#66aaff', 'mourning_shroud', 'void_crown', 'bone_wand', 'summoners_focus'), power: 0.63 },
    { id: 'revenant',        name: 'Revenant Knight', cost: 5, faction: 'undead', role: 'brawler',    job: 'orc_captain',          sprite: 'revenant_knight', extraAbilities: ['soul_drain'], extraPassives: ['enemy_leeching'], power: 1.10 },

    // ---- Rift: imps, echoes and things that should not be (ferin heroes) ----
    { id: 'shadow_imp',      name: 'Shadow Imp',      cost: 1, faction: 'rift', role: 'skirmisher', job: 'goblin',                 sprite: 'shadow_imp', power: 1.28 },
    { id: 'reality_shred',   name: 'Reality Shred',   cost: 1, faction: 'rift', role: 'arcanist',   job: 'spectral_wisp',          sprite: 'reality_shred', statMods: { maxHp: 8 }, power: 0.74 },
    { id: 'fracture_imp',    name: 'Fracture Imp',    cost: 2, faction: 'rift', role: 'arcanist',   job: 'raider_hexer',           sprite: 'fracture_imp', power: 1.68 },
    { id: 'mirror_archer',   name: 'Mirror Archer',   cost: 2, faction: 'rift', role: 'marksman',   job: 'raider_archer',          sprite: 'mirror_shade', statMods: { eva: 6 }, power: 1.32 },
    { id: 'illusionist',     name: 'Illusionist',     cost: 2, faction: 'rift', role: 'mystic',     job: 'illusionist',            hero: H('ferin', 8, 14, 1, '#ff6688', 'duelists_silks', 'void_dancers_mask', 'staff_of_distortion'), stance: 'support', power: 0.49 },
    { id: 'echo_mimic',      name: 'Echo Mimic',      cost: 3, faction: 'rift', role: 'brawler',    job: 'echo_mimic',             sprite: 'enemy_echo_mimic', power: 0.77 },
    { id: 'glitch_beast',    name: 'Glitch Beast',    cost: 3, faction: 'rift', role: 'skirmisher', job: 'canopy_stalker',         sprite: 'glitch_beast', power: 0.72 },
    { id: 'mirage_oracle',   name: 'Mirage Oracle',   cost: 4, faction: 'rift', role: 'mystic',     job: 'mirage_oracle',          hero: H('ferin', 9, 16, 3, '#ff6688', 'aether_mantle', 'unravelers_eye', 'staff_of_distortion', 'dimensional_orb'), stance: 'support', power: 1.55 },
    { id: 'fracture_horror', name: 'Fracture Horror', cost: 5, faction: 'rift', role: 'brawler',    job: 'abyssal_leech',          sprite: 'fracture_horror', extraAbilities: ['rending_maul'], statMods: { maxHp: 16, def: 3 }, power: 0.84 },
];

export const UNIT_BY_ID = Object.fromEntries(UNITS.map(u => [u.id, u]));

export function unitDef(id) {
    return UNIT_BY_ID[id] ?? null;
}

// A hero's look as a SkinManager appearance (see tactical/data/characters.js).
export function heroAppearance(def) {
    const h = def?.hero;
    if (!h) return null;
    return {
        race: h.race, bodyVariant: h.body, hairVariant: h.hair, shirtVariant: h.shirt,
        nameColor: h.color, armorKey: h.armor ?? null, helmetKey: h.helmet ?? null,
        weaponKey: h.weapon ?? null, toolKey: h.tool ?? null, clothesKey: null,
    };
}

export const STAR_GLYPH = '★';
export function starName(def, star) {
    return star > 1 ? `${def.name} ${STAR_GLYPH.repeat(star)}` : def.name;
}
