// Rift Arena traits: factions and roles. Fielding enough different units of a trait on the
// board turns on its bonus (TFT style: copies of the same unit count once).
//
// Each breakpoint is written out in full (the highest one reached applies, they don't stack):
//   count       distinct units of the trait needed
//   own         effects on the units with the trait
//   team        effects on every unit of the side
// An effect block may hold (all existing battle mechanics):
//   statMods    flat stats { atk: 2, def: 3, ... }
//   statPct     stats in fractions of the unit's own { maxHp: 0.15 }
//   statuses    [{ status, duration }] at battle start (protect, regen, haste, reflect, reraise)
//   passives    passive ability keys (support and reaction passives, as relics grant)
//   triggers    unit triggers (tactical/triggers.js): kill, allyDown, enemyDown, hpBelow
//   ct          head start on the turn gauge
//   mana        mana at the start of the fight (statMods.mpRegen: mana each turn)

import './abilities.js';   // registers the arena_ passives used below

export const FACTIONS = {
    kingdom: {
        name: 'Kingdom', color: '#ffcc44', theme: 'kingdom_outskirts',
        desc: 'Knights and court casters who hold the line.',
        breakpoints: [
            { count: 2, text: 'Kingdom units start with Protect (3 turns).',
              own: { statuses: [{ status: 'protect', duration: 3 }] } },
            { count: 4, text: 'Kingdom units start with Protect (5 turns) and gain +3 DEF and MDF and +2 ATK.',
              own: { statuses: [{ status: 'protect', duration: 5 }], statMods: { def: 3, mdf: 3, atk: 2 } } },
            { count: 6, text: 'Every ally starts with Protect (4 turns). Kingdom units gain +5 DEF and MDF.',
              own: { statMods: { def: 5, mdf: 5 } }, team: { statuses: [{ status: 'protect', duration: 4 }] } },
        ],
    },
    raiders: {
        name: 'Raiders', color: '#dd6633', theme: 'wild_frontiers',
        desc: 'Cutthroats who snowball off every kill.',
        breakpoints: [
            { count: 2, text: 'Raiders gain +2 ATK. When a Raider takes down a foe, it gains 50 CT and heals 10% max HP.',
              own: { statMods: { atk: 2 }, triggers: [{ on: 'kill', ct: 50, healPct: 0.1, text: 'Plunder!' }] } },
            { count: 4, text: 'Raiders gain +4 ATK and 10% crit. When a Raider takes down a foe, it gets a full turn and heals 25% max HP.',
              own: { statMods: { atk: 4, crit: 10 }, triggers: [{ on: 'kill', ct: 100, healPct: 0.25, text: 'Plunder!' }] } },
            { count: 6, text: 'Raiders gain +6 ATK and 15% crit; a kill gives a full turn and heals 30%. Every ally gains Haste (2 turns) on a kill.',
              own: { statMods: { atk: 6, crit: 15 }, triggers: [{ on: 'kill', ct: 100, healPct: 0.3, text: 'Plunder!' }] },
              team: { triggers: [{ on: 'kill', status: { status: 'haste', duration: 2 } }] } },
        ],
    },
    wildwood: {
        name: 'Wildwood', color: '#44cc66', theme: 'primeval_canopy',
        desc: 'Beasts and growing things that mend as they fight.',
        breakpoints: [
            { count: 2, text: 'Wildwood units start with Regen (3 turns).',
              own: { statuses: [{ status: 'regen', duration: 3 }] } },
            { count: 4, text: 'Wildwood units gain +15% max HP, start with Regen (5 turns) and heal 4 HP every turn (Spore Aura).',
              own: { statPct: { maxHp: 0.15 }, statuses: [{ status: 'regen', duration: 5 }], passives: ['arena_spore_aura'] } },
            { count: 6, text: 'Every ally starts with Regen (4 turns). Wildwood units heal each turn and return 25% of melee damage (Bramble Crown).',
              own: { passives: ['arena_spore_aura', 'relic_thorns'] }, team: { statuses: [{ status: 'regen', duration: 4 }] } },
        ],
    },
    crystal: {
        name: 'Crystal', color: '#44ccdd', theme: 'crystal_caves',
        desc: 'Living stone: hard to crack, harder to enchant.',
        breakpoints: [
            { count: 2, text: 'Crystal units gain +4 DEF and MDF.',
              own: { statMods: { def: 4, mdf: 4 } } },
            { count: 4, text: 'Crystal units gain +5 DEF and MDF and start with Reflect (2 turns).',
              own: { statMods: { def: 5, mdf: 5 }, statuses: [{ status: 'reflect', duration: 2 }] } },
            { count: 6, text: 'Crystal units gain +9 DEF and MDF and Reflect. Every ally gains +20% max HP.',
              own: { statMods: { def: 9, mdf: 9 }, statuses: [{ status: 'reflect', duration: 3 }] }, team: { statPct: { maxHp: 0.2 } } },
        ],
    },
    void: {
        name: 'Void', color: '#cc44ff', theme: 'void_abyss',
        desc: 'Hungry things that feed on what they wound.',
        breakpoints: [
            { count: 2, text: 'Void units heal for 10% of the damage they deal (Leech Fang).',
              own: { passives: ['relic_lifesteal'] } },
            { count: 4, text: 'Void units heal for 10% of the damage they deal and gain +2 ATK and MAT.',
              own: { passives: ['relic_lifesteal'], statMods: { atk: 2, mat: 2 } } },
            { count: 6, text: 'Void units heal for 30% of the damage they deal (Leeching) and gain +5 ATK and MAT. Every ally heals for 10% of the damage it deals.',
              own: { passives: ['enemy_leeching'], statMods: { atk: 5, mat: 5 } }, team: { passives: ['relic_lifesteal'] } },
        ],
    },
    undead: {
        name: 'Undead', color: '#88aacc', theme: 'shadow_realm',
        desc: 'The dead do not stay down, and their fall fuels the rest.',
        breakpoints: [
            { count: 2, text: 'When an ally falls, Undead units gain Haste (2 turns).',
              own: { triggers: [{ on: 'allyDown', status: { status: 'haste', duration: 2 } }] } },
            { count: 4, text: 'Undead units start with Undying (survive one killing blow).',
              own: { statuses: [{ status: 'reraise', duration: 99 }] } },
            { count: 6, text: 'Undead start with Undying. When an ally falls, every ally heals 15% and gains +4 ATK and MAT.',
              own: { statuses: [{ status: 'reraise', duration: 99 }] },
              team: { triggers: [{ on: 'allyDown', healPct: 0.15, buffs: [{ stat: 'atk', value: 4, duration: 3 }, { stat: 'mat', value: 4, duration: 3 }], text: 'Oath of the Fallen' }] } },
        ],
    },
    rift: {
        name: 'Rift', color: '#ff6688', theme: 'fracture_gate',
        desc: 'Fast, slippery and hard to pin down.',
        breakpoints: [
            { count: 2, text: 'Rift units start with Haste (2 turns).',
              own: { statuses: [{ status: 'haste', duration: 2 }] } },
            { count: 4, text: 'Rift units start with Haste (3 turns), dodge more (Slippery) and get a 30 CT head start.',
              own: { statuses: [{ status: 'haste', duration: 3 }], passives: ['enemy_slippery'], ct: 30 } },
            { count: 6, text: 'Every ally starts with Haste (3 turns). Rift units are Slippery and gain +15% crit.',
              own: { passives: ['enemy_slippery'], statMods: { crit: 15 }, ct: 30 }, team: { statuses: [{ status: 'haste', duration: 3 }] } },
        ],
    },
};

export const ROLES = {
    guardian: {
        name: 'Guardian', color: '#88aaff', desc: 'Front-liners that soak hits.',
        breakpoints: [
            { count: 2, text: 'Guardians gain +15% max HP.', own: { statPct: { maxHp: 0.15 } } },
            { count: 4, text: 'Guardians gain +30% max HP and step in to take blows for adjacent allies. Every ally gains +2 DEF.',
              own: { statPct: { maxHp: 0.3 }, passives: ['enemy_shield_ally'] }, team: { statMods: { def: 2 } } },
        ],
    },
    brawler: {
        name: 'Brawler', color: '#ff8844', desc: 'Heavy hitters that get tougher when hurt.',
        breakpoints: [
            { count: 2, text: 'Brawlers gain +3 ATK.', own: { statMods: { atk: 3 } } },
            { count: 4, text: 'Brawlers gain +6 ATK, and gain Protect (3 turns) the first time they fall below half HP.',
              own: { statMods: { atk: 6 }, triggers: [{ on: 'hpBelow', pct: 0.5, status: { status: 'protect', duration: 3 }, text: 'Second Wind' }] } },
        ],
    },
    skirmisher: {
        name: 'Skirmisher', color: '#ffdd66', desc: 'Quick killers that crit.',
        breakpoints: [
            { count: 2, text: 'Skirmishers gain +12% crit.', own: { statMods: { crit: 12 } } },
            { count: 4, text: 'Skirmishers gain +25% crit and +1 Move, and gain Haste (2 turns) on a kill.',
              own: { statMods: { crit: 25, move: 1 }, triggers: [{ on: 'kill', status: { status: 'haste', duration: 2 } }] } },
        ],
    },
    marksman: {
        name: 'Marksman', color: '#aadd66', desc: 'Ranged attackers that love high ground.',
        breakpoints: [
            { count: 2, text: 'Marksmen gain +3 ATK and deal 50% more damage from high ground.',
              own: { statMods: { atk: 3 }, passives: ['relic_high_ground'] } },
            { count: 4, text: 'Marksmen gain +7 ATK, +10% crit and the high-ground bonus.',
              own: { statMods: { atk: 7, crit: 10 }, passives: ['relic_high_ground'] } },
        ],
    },
    arcanist: {
        name: 'Arcanist', color: '#66aaff', desc: 'Spellcasters fed by fallen foes.',
        breakpoints: [
            { count: 2, text: 'Arcanists gain +4 MAT.', own: { statMods: { mat: 4 } } },
            { count: 4, text: 'Arcanists gain +8 MAT and +3 mana each turn, and 10 mana when a foe falls.',
              own: { statMods: { mat: 8, mpRegen: 3 }, triggers: [{ on: 'enemyDown', mp: 10 }] } },
        ],
    },
    mystic: {
        name: 'Mystic', color: '#cc99ff', desc: 'Healers and protectors who quicken their allies\' spells.',
        breakpoints: [
            { count: 2, text: 'Every ally starts with Regen (2 turns) and 10 mana.', team: { statuses: [{ status: 'regen', duration: 2 }], mana: 10 } },
            { count: 4, text: 'Every ally starts with Regen (4 turns) and 10 mana, and gains 2 mana each turn. Mystics are immune to Silence, Sleep and Charm.',
              own: { passives: ['enemy_unhushed'] }, team: { statuses: [{ status: 'regen', duration: 4 }], mana: 10, statMods: { mpRegen: 2 } } },
        ],
    },
};

export const TRAITS = Object.fromEntries([
    ...Object.entries(FACTIONS).map(([id, t]) => [id, { ...t, id, kind: 'faction' }]),
    ...Object.entries(ROLES).map(([id, t]) => [id, { ...t, id, kind: 'role' }]),
]);
