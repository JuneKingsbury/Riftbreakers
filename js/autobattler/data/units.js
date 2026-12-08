// Rift Arena roster: every unit the arena shop can sell. Kept apart from js/content so the
// side game never touches the main game's content tables.
//
// Every unit fights like an auto-battler unit: a basic attack, one signature skill and a few
// passives, so it plays the same whatever its job knows in the main game.
//
// Fields:
//   id         unique key
//   name       shown name (stars are added on top: "Gray Wolf ★★")
//   cost       shop tier, 1-5 (also its gold price)
//   faction    trait id (data/traits.js)
//   role       trait id (data/traits.js)
//   job        an existing JOB_STATS key: its stats (and look, for a creature). A class job
//              (a hero) also takes its level from the unit's stars (HERO_LEVEL)
//   sprite     entity sprite key for a creature (drawn the same on both sides)
//   hero       fixed composited look for a class job:
//              { race, body, hair, shirt, color, armor, helmet, weapon, tool }
//   basic      basic attack, no MP (default 'attack', melee; 'long_shot' for archers,
//              'arena_bolt' for casters)
//   skill      the unit's one skill, cast as soon as its mana is full (ai/mana-turn.js); its
//              rank is the unit's star (rank II at 2 stars, III at 3). The unit fights with its
//              own stronger copy of it (abilities.js registerSkill)
//   skillType  'physical' | 'magic': the damage the skill deals, when the ATK/MAT rule picks wrong
//   skillPower how much stronger than the main game's version its skill is (default
//              economy.js ARENA_SKILL_POWER), for skills that are weak for their mana
//   mana       MP needed to cast the skill. Basic attacks and hits taken fill it
//              (economy.js MANA_PER_ATTACK, MANA_PER_HIT)
//   startMana  MP it starts each fight with (default 0)
//   passives   reactions and supports it always has, and nothing else (the job's own don't
//              apply). None may cost MP: mana is only for the skill
//   statMods   flat stat changes at 1 star
//   power      balance knob, multiplies HP and attack power (default 1)

import { registerSkill } from './abilities.js';   // also registers the arena_ abilities

const H = (race, body, hair, shirt, color, armor, helmet, weapon, tool = null) =>
    ({ race, body, hair, shirt, color, armor, helmet, weapon, tool });

export const UNITS = [
    // ---- Kingdom: knights, guards and court casters (human heroes) ----
    { id: 'squire', name: 'Squire', cost: 1, faction: 'kingdom', role: 'guardian', job: 'novice', sprite: 'enemy_squire', skill: 'shield_wall', mana: 60, statMods: { def: 2 }, power: 1.14 },
    { id: 'crossbowman', name: 'Crossbowman', cost: 1, faction: 'kingdom', role: 'marksman', job: 'raider_archer', sprite: 'enemy_crossbowman', basic: 'long_shot', skill: 'piercing_shot', mana: 50, power: 0.78 },
    { id: 'kingdom_guard', name: 'Kingdom Guard', cost: 2, faction: 'kingdom', role: 'guardian', job: 'kingdom_guard', sprite: 'kingdom_guard', skill: 'shield_bash', mana: 50, passives: ['interpose'], power: 0.88 },
    { id: 'court_mage', name: 'Court Mage', cost: 2, faction: 'kingdom', role: 'arcanist', job: 'evoker', hero: H('human', 2, 4, 2, '#4488ff', 'mana_weave_robe', 'mages_circlet', 'runic_wand'), basic: 'arena_bolt', skill: 'fire', mana: 60, power: 0.72 },
    { id: 'shieldbearer', name: 'Shieldbearer', cost: 3, faction: 'kingdom', role: 'guardian', job: 'palace_shieldbearer', sprite: 'enemy_shieldbearer', skill: 'bulwark_bash', mana: 50, passives: ['enemy_shield_ally'], power: 0.87 },
    { id: 'royal_cleric', name: 'Royal Cleric', cost: 3, faction: 'kingdom', role: 'mystic', job: 'sanctifier', hero: H('human', 4, 9, 3, '#ffcc44', 'sages_robe', 'runic_hood', 'oak_staff', 'prayer_beads'), basic: 'arena_bolt', skill: 'radiant_heal', mana: 70, startMana: 20, passives: ['purifying_light'], power: 0.80 },
    { id: 'crusader', name: 'Crusader', cost: 4, faction: 'kingdom', role: 'brawler', job: 'paladin', hero: H('human', 1, 2, 1, '#ffcc44', 'steel_brigandine', 'barbute', 'runic_blade', 'warded_kite_shield'), skill: 'smite', mana: 60, skillType: 'physical', passives: ['iron_will'], power: 0.59 },
    { id: 'royal_skyhunter', name: 'Royal Skyhunter', cost: 4, faction: 'kingdom', role: 'marksman', job: 'skyhunter', hero: H('human', 3, 8, 2, '#ffcc44', 'huntsmans_leathers', 'windrunner_hood', 'gale_longbow', 'bottomless_quiver'), basic: 'long_shot', skill: 'starfall', mana: 60, skillPower: 2.2, startMana: 10, passives: ['eagle_eye'], power: 0.66 },
    { id: 'high_king', name: 'The High King', cost: 5, faction: 'kingdom', role: 'brawler', job: 'orc_captain', sprite: 'boss_high_king', skill: 'royal_cleave', mana: 50, passives: ['iron_discipline'], power: 0.69 },

    // ---- Raiders: bandits and goblins (kobalos heroes) ----
    { id: 'raider', name: 'Raider', cost: 1, faction: 'raiders', role: 'brawler', job: 'raider', sprite: 'raider', skill: 'rush', mana: 30, power: 0.80 },
    { id: 'goblin', name: 'Goblin', cost: 1, faction: 'raiders', role: 'skirmisher', job: 'goblin', sprite: 'enemy_goblin', skill: 'venom_strike', mana: 40, power: 1.09 },
    { id: 'bandit_archer', name: 'Bandit Archer', cost: 1, faction: 'raiders', role: 'marksman', job: 'raider_archer', sprite: 'enemy_bandit_archer', basic: 'long_shot', skill: 'arrow_rain', mana: 60, power: 0.74 },
    { id: 'cutthroat', name: 'Cutthroat', cost: 2, faction: 'raiders', role: 'skirmisher', job: 'bandit_cutthroat', sprite: 'enemy_cutthroat', skill: 'cutthroat_stab', mana: 40, passives: ['enemy_slippery'], power: 1.24 },
    { id: 'bandit_hexer', name: 'Bandit Hexer', cost: 2, faction: 'raiders', role: 'arcanist', job: 'raider_hexer', sprite: 'raider_hexer', basic: 'arena_bolt', skill: 'enfeeble', mana: 50, power: 1.53 },
    { id: 'poisoner', name: 'Poisoner', cost: 3, faction: 'raiders', role: 'mystic', job: 'alchemist', hero: H('kobalos', 2, 6, 4, '#88dd44', 'padded_scout_vest', 'scouts_hood', 'poison_tipped_spear'), basic: 'arena_bolt', skill: 'elixir', mana: 60, startMana: 20, passives: ['toxic_blood'], power: 0.78 },
    { id: 'raider_brute', name: 'Raider Brute', cost: 3, faction: 'raiders', role: 'guardian', job: 'orc_captain', sprite: 'raider_brute', skill: 'challenge', mana: 60, startMana: 20, passives: ['counter'], power: 0.58 },
    { id: 'harpooner', name: 'Harpooner', cost: 3, faction: 'raiders', role: 'marksman', job: 'raider_archer', sprite: 'enemy_harpooner', basic: 'long_shot', skill: 'hook_and_haul', mana: 50, passives: ['concentrate'], statMods: { maxHp: 10 }, power: 1.04 },
    { id: 'bandit_king', name: 'Bandit King', cost: 5, faction: 'raiders', role: 'skirmisher', job: 'bandit_cutthroat', sprite: 'enemy_bandit_king', skill: 'rending_maul', mana: 50, passives: ['enemy_slippery', 'bloodlust'], statMods: { maxHp: 20, def: 3 }, power: 0.98 },

    // ---- Wildwood: beasts, plants and grove keepers (nymph heroes) ----
    { id: 'gray_wolf', name: 'Gray Wolf', cost: 1, faction: 'wildwood', role: 'skirmisher', job: 'wolf', sprite: 'enemy_gray_wolf', skill: 'wolf_bite', mana: 30, passives: ['call_of_the_pack'], power: 0.85 },
    { id: 'wild_boar', name: 'Wild Boar', cost: 1, faction: 'wildwood', role: 'brawler', job: 'boar', sprite: 'enemy_wild_boar', skill: 'boar_charge', mana: 50, skillPower: 2.2, passives: ['bloodlust'], power: 0.71 },
    { id: 'grove_warden', name: 'Grove Warden', cost: 2, faction: 'wildwood', role: 'mystic', job: 'warden', hero: H('nymph', 1, 12, 3, '#44cc66', 'living_bark_armor', 'ironbark_hat', 'heartwood_staff', 'iron_shield'), basic: 'arena_bolt', skill: 'stone_aegis', mana: 50, passives: ['thorn_hide'], power: 0.76 },
    { id: 'wood_ranger', name: 'Wood Ranger', cost: 2, faction: 'wildwood', role: 'marksman', job: 'runebow', hero: H('nymph', 3, 7, 2, '#44cc66', 'huntsmans_leathers', 'rangers_hood', 'hunting_bow', 'hunters_quiver'), basic: 'long_shot', skill: 'pinning_shot', mana: 40, skillPower: 2.2, passives: ['gale_arrows'], power: 0.52 },
    { id: 'stag', name: 'Great Stag', cost: 2, faction: 'wildwood', role: 'brawler', job: 'boar', sprite: 'deer', skill: 'savage_howl', mana: 60, passives: ['feral_counter'], statMods: { spd: 1, move: 1 }, power: 0.87 },
    { id: 'thorn_beast', name: 'Thorn Beast', cost: 3, faction: 'wildwood', role: 'arcanist', job: 'thorn_beast', sprite: 'thorn_beast', basic: 'arena_bolt', skill: 'thorn_volley', mana: 50, power: 1.50 },
    { id: 'spore_mother', name: 'Spore Mother', cost: 3, faction: 'wildwood', role: 'mystic', job: 'spore_mother', sprite: 'enemy_spore_mother', basic: 'arena_bolt', skill: 'mending_spores', mana: 50, passives: ['arena_spore_aura'], power: 1.43 },
    { id: 'worldsinger', name: 'Worldsinger', cost: 4, faction: 'wildwood', role: 'arcanist', job: 'worldsinger', hero: H('nymph', 4, 15, 5, '#88dd44', 'thornweave_vest', 'mycelium_crown', 'staff_of_regrowth'), basic: 'arena_bolt', skill: 'call_thorn_beast', mana: 70, startMana: 30, power: 1.02 },
    { id: 'ancient_treant', name: 'Ancient Treant', cost: 5, faction: 'wildwood', role: 'guardian', job: 'orc_captain', sprite: 'boss_ancient_treant', skill: 'bramble_lash', mana: 50, passives: ['thorn_hide', 'arena_spore_aura'], statMods: { spd: -1 }, power: 0.82 },

    // ---- Crystal: golems and cave creatures (bufos heroes) ----
    { id: 'crystal_bat', name: 'Crystal Bat', cost: 1, faction: 'crystal', role: 'skirmisher', job: 'wolf', sprite: 'crystal_bat', skill: 'draining_edge', mana: 40, passives: ['premonition'], statMods: { maxHp: -4, def: 1 }, power: 1.10 },
    { id: 'shard_spider', name: 'Shard Spider', cost: 1, faction: 'crystal', role: 'brawler', job: 'shard_spider', sprite: 'shard_spider', skill: 'spider_bite', mana: 40, statMods: { maxHp: 6 }, power: 1.08 },
    { id: 'crystal_golem', name: 'Crystal Golem', cost: 2, faction: 'crystal', role: 'guardian', job: 'kingdom_guard', sprite: 'crystal_golem', skill: 'earth_skin', mana: 40, passives: ['stone_reflex'], statMods: { spd: -1, mdf: 2 }, power: 1.08 },
    { id: 'geomancer', name: 'Geomancer', cost: 2, faction: 'crystal', role: 'brawler', job: 'stoneshaper', hero: H('bufos', 2, 3, 4, '#44ccdd', 'runic_scale_mail', 'runic_coif', 'crystalline_hammer', 'stone_hammer'), skill: 'stone_fist', mana: 40, passives: ['earthen_footing'], power: 0.40 },
    { id: 'prism_golem', name: 'Prism Golem', cost: 3, faction: 'crystal', role: 'guardian', job: 'prism_golem', sprite: 'enemy_prism_golem', skill: 'mirror_ward', mana: 60, passives: ['mana_shell'], power: 0.98 },
    { id: 'crystal_beast', name: 'Crystal Beast', cost: 3, faction: 'crystal', role: 'skirmisher', job: 'canopy_stalker', sprite: 'crystal_beast', skill: 'sunder', mana: 40, passives: ['rune_edge'], power: 0.93 },
    { id: 'runite_elemental', name: 'Runite Elemental', cost: 4, faction: 'crystal', role: 'arcanist', job: 'shadow_mage', sprite: 'runite_elemental', basic: 'arena_bolt', skill: 'stone_spike', mana: 70, passives: ['void_siphon'], statMods: { maxHp: 14, mdf: 3 }, power: 1.30 },
    { id: 'earthshaker', name: 'Earthshaker', cost: 4, faction: 'crystal', role: 'brawler', job: 'earthshaker', hero: H('bufos', 4, 10, 1, '#44ccdd', 'runic_plate', 'horned_helm', 'runite_hammer', 'crystal_aegis'), skill: 'tremor', mana: 70, skillPower: 2.2, passives: ['aftershock'], power: 0.61 },
    { id: 'crystal_colossus', name: 'Crystal Colossus', cost: 5, faction: 'crystal', role: 'guardian', job: 'prism_golem', sprite: 'boss_crystal_colossus', skill: 'crystal_slam', mana: 60, passives: ['unbreakable'], power: 1.10 },

    // ---- Void: things from the deep (ferin heroes) ----
    { id: 'void_walker', name: 'Void Walker', cost: 1, faction: 'void', role: 'arcanist', job: 'void_walker', sprite: 'void_walker', basic: 'arena_bolt', skill: 'shadow_bolt', mana: 60, power: 1.18 },
    { id: 'shadow_archer', name: 'Shadow Archer', cost: 1, faction: 'void', role: 'marksman', job: 'raider_archer', sprite: 'enemy_shadow_archer', basic: 'long_shot', skill: 'hunters_mark', mana: 50, power: 0.76 },
    { id: 'void_stalker', name: 'Void Stalker', cost: 2, faction: 'void', role: 'brawler', job: 'void_stalker', sprite: 'void_stalker', skill: 'void_strike', mana: 30, power: 0.89 },
    { id: 'void_martyr', name: 'Void Martyr', cost: 2, faction: 'void', role: 'guardian', job: 'void_martyr', sprite: 'enemy_void_martyr', skill: 'taunt', mana: 50, startMana: 20, passives: ['enemy_martyrdom'], statMods: { def: 3 }, power: 1.28 },
    { id: 'abyssal_leech', name: 'Abyssal Leech', cost: 3, faction: 'void', role: 'skirmisher', job: 'abyssal_leech', sprite: 'enemy_abyssal_leech', skill: 'abyssal_grasp', mana: 40, skillPower: 2.2, passives: ['enemy_leeching'], power: 0.82 },
    { id: 'voidblade', name: 'Voidblade', cost: 3, faction: 'void', role: 'brawler', job: 'spellblade', hero: H('ferin', 3, 5, 3, '#cc44ff', 'shadow_wraps', 'void_hunters_cowl', 'void_blade'), skill: 'blade_storm', mana: 50, passives: ['arcane_rebuke'], power: 0.46 },
    { id: 'riftcaller', name: 'Riftcaller', cost: 4, faction: 'void', role: 'arcanist', job: 'riftcaller', hero: H('ferin', 6, 11, 2, '#bb88ff', 'voidweave_robes', 'voidpulse_circlet', 'void_staff'), basic: 'arena_bolt', skill: 'void_burst', mana: 70, startMana: 30, passives: ['phase_shift'], power: 0.82 },
    { id: 'void_horror', name: 'Void Horror', cost: 4, faction: 'void', role: 'guardian', job: 'orc_captain', sprite: 'void_horror', skill: 'gravity_well', mana: 60, passives: ['karmic_rebound'], power: 0.84 },
    { id: 'void_sovereign', name: 'Void Sovereign', cost: 5, faction: 'void', role: 'arcanist', job: 'shadow_mage', sprite: 'boss_void_sovereign', basic: 'arena_bolt', skill: 'flare', mana: 70, startMana: 20, passives: ['void_siphon', 'iron_will'], statMods: { maxHp: 30, def: 4, mdf: 4 }, power: 1.04 },

    // ---- Undead: bones, shades and grave magic (pale human heroes) ----
    { id: 'bone_sentinel', name: 'Bone Sentinel', cost: 1, faction: 'undead', role: 'guardian', job: 'skeleton', sprite: 'bone_sentinel', skill: 'soul_tether', mana: 50, passives: ['brace'], statMods: { def: 2 }, power: 1.00 },
    { id: 'lost_soul', name: 'Lost Soul', cost: 1, faction: 'undead', role: 'arcanist', job: 'spectral_wisp', sprite: 'enemy_lost_soul', basic: 'arena_bolt', skill: 'soul_drain', mana: 40, passives: ['lingering_spite'], statMods: { maxHp: 8 }, power: 0.82 },
    { id: 'shade', name: 'Shade', cost: 2, faction: 'undead', role: 'skirmisher', job: 'bandit_cutthroat', sprite: 'shade', skill: 'spellbreaker', mana: 40, passives: ['displacement'], power: 1.38 },
    { id: 'gravecaller', name: 'Gravecaller', cost: 2, faction: 'undead', role: 'mystic', job: 'gravecaller', hero: H('human', 5, 18, 5, '#66aaff', 'mourning_shroud', 'shadowweave_cowl', 'bone_wand', 'lantern'), basic: 'arena_bolt', skill: 'life_drain', mana: 50, passives: ['soul_harvest'], power: 0.84 },
    { id: 'crypt_warden', name: 'Crypt Warden', cost: 3, faction: 'undead', role: 'guardian', job: 'kingdom_guard', sprite: 'crypt_warden', skill: 'haunting', mana: 60, passives: ['death_ward'], statMods: { mdf: 3 }, power: 0.88 },
    { id: 'spell_wraith', name: 'Spell Wraith', cost: 3, faction: 'undead', role: 'arcanist', job: 'shadow_mage', sprite: 'spell_wraith', basic: 'arena_bolt', skill: 'spirit_lash', mana: 40, passives: ['spirit_hush'], statMods: { maxHp: 6 }, power: 0.95 },
    { id: 'mourner', name: 'Mourner', cost: 3, faction: 'undead', role: 'mystic', job: 'lifeseer', hero: H('human', 3, 20, 4, '#88aacc', 'spiritcloth_vestments', 'spiritweave_hat', 'soulbond_scepter', 'seers_eye'), basic: 'arena_bolt', skill: 'foresight_heal', mana: 60, startMana: 20, passives: ['benediction'], power: 0.55 },
    { id: 'lich', name: 'Lich', cost: 4, faction: 'undead', role: 'arcanist', job: 'lich', hero: H('human', 5, 21, 5, '#66aaff', 'mourning_shroud', 'void_crown', 'bone_wand', 'summoners_focus'), basic: 'arena_bolt', skill: 'soul_nova', mana: 60, startMana: 20, passives: ['phylactery'], power: 0.92 },
    { id: 'revenant', name: 'Revenant Knight', cost: 5, faction: 'undead', role: 'brawler', job: 'orc_captain', sprite: 'revenant_knight', skill: 'soul_siphon', mana: 50, passives: ['enemy_leeching'], power: 0.74 },

    // ---- Rift: imps, echoes and things that should not be (ferin heroes) ----
    { id: 'shadow_imp', name: 'Shadow Imp', cost: 1, faction: 'rift', role: 'skirmisher', job: 'goblin', sprite: 'shadow_imp', skill: 'exploit_opening', mana: 30, passives: ['displacement'], power: 1.19 },
    { id: 'reality_shred', name: 'Reality Shred', cost: 1, faction: 'rift', role: 'arcanist', job: 'spectral_wisp', sprite: 'reality_shred', basic: 'arena_bolt', skill: 'time_lapse', mana: 50, statMods: { maxHp: 8 }, power: 1.21 },
    { id: 'fracture_imp', name: 'Fracture Imp', cost: 2, faction: 'rift', role: 'arcanist', job: 'raider_hexer', sprite: 'fracture_imp', basic: 'arena_bolt', skill: 'doom_hex', mana: 50, power: 1.41 },
    { id: 'mirror_archer', name: 'Mirror Archer', cost: 2, faction: 'rift', role: 'marksman', job: 'raider_archer', sprite: 'mirror_shade', basic: 'long_shot', skill: 'mirror_image', mana: 60, passives: ['return_fire'], statMods: { eva: 6 }, power: 0.96 },
    { id: 'illusionist', name: 'Illusionist', cost: 2, faction: 'rift', role: 'mystic', job: 'illusionist', hero: H('ferin', 8, 14, 1, '#ff6688', 'duelists_silks', 'void_dancers_mask', 'staff_of_distortion'), basic: 'arena_bolt', skill: 'arena_mana_hymn', mana: 50, startMana: 10, passives: ['lull'], power: 0.76 },
    { id: 'echo_mimic', name: 'Echo Mimic', cost: 3, faction: 'rift', role: 'brawler', job: 'echo_mimic', sprite: 'enemy_echo_mimic', skill: 'arcane_strike', mana: 40, skillPower: 2.2, passives: ['enemy_mirror_strike'], power: 0.68 },
    { id: 'glitch_beast', name: 'Glitch Beast', cost: 3, faction: 'rift', role: 'skirmisher', job: 'canopy_stalker', sprite: 'glitch_beast', skill: 'pounce', mana: 30, passives: ['phase_shift'], power: 0.90 },
    { id: 'mirage_oracle', name: 'Mirage Oracle', cost: 4, faction: 'rift', role: 'mystic', job: 'mirage_oracle', hero: H('ferin', 9, 16, 3, '#ff6688', 'aether_mantle', 'unravelers_eye', 'staff_of_distortion', 'dimensional_orb'), basic: 'arena_bolt', skill: 'hall_of_mirrors', mana: 60, startMana: 30, passives: ['shattered_image'], power: 0.62 },
    { id: 'fracture_horror', name: 'Fracture Horror', cost: 5, faction: 'rift', role: 'brawler', job: 'abyssal_leech', sprite: 'fracture_horror', skill: 'cleave', mana: 40, passives: ['enemy_leeching'], statMods: { maxHp: 16, def: 3 }, power: 0.90 },
];

// Each unit fights with its own copy of its skill (see registerSkill).
for (const u of UNITS) u.skillKey = registerSkill(u);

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
