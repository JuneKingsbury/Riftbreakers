// Rift Arena abilities: the few the arena needs that the main game has no use for. They are
// added to the battle engine's ability table when this module loads (registerAbilities), so
// arena units can carry them like any other. Keys start with arena_.
import { registerAbilities, ABILITIES, JOB_STATS } from '../../tactical/data-registry.js';
import { ARENA_SKILL_POWER } from './economy.js';

export const ARENA_ABILITIES = {
    // The basic attack of casters and healers: a short-range bolt that needs no MP, so a
    // caster keeps filling its mana from the back row. Weak on purpose (a third of a spell's
    // power): a caster's strength is its skill, not its basic attack.
    arena_bolt: {
        name: 'Arcane Bolt', type: 'magic', range: 3, aoe: 0, mpCost: 0, actionCost: 40,
        targetType: 'enemy', basePower: 0.35, animType: 'cast', projectileColor: '#99bbff',
        chargeTime: 0, requiresLos: false,
        desc: 'A quick, weak bolt of magic at an enemy up to 3 tiles away. It builds mana.',
    },
    // A battery for spellcasters: it fills its allies' mana so they cast more often.
    arena_mana_hymn: {
        name: 'Mana Hymn', type: 'magic', range: 3, aoe: 1, mpCost: 0, actionCost: 50,
        targetType: 'ally', mpGain: 25, animType: 'cast', projectileColor: '#66ccff',
        chargeTime: 0, requiresLos: false,
        desc: 'A rising hymn. The target ally and every ally beside it gain {mpGain} MP.',
    },
    // Spore Aura without its MP upkeep: in the arena MP is mana, and only the skill spends it.
    arena_spore_aura: {
        extends: 'enemy_spore_aura', passiveMpCost: 0,
        desc: 'Heals 4 HP at the start of each of its turns.',
    },
};

registerAbilities(ARENA_ABILITIES);

/**
 * A unit's own copy of its skill (`arena_skill_<unit id>`): the same ability, ARENA_SKILL_POWER
 * times as strong (a skill is the payoff for a full mana bar, so it should beat a basic attack
 * by a lot; a unit's skillPower overrides it), and dealing the kind of damage the unit is built for: a damaging skill on a unit
 * with little MAT hits physically, and one on a unit with little ATK hits magically, unless
 * the unit says otherwise (skillType). Returns the copy's key. The main game's ability is
 * never changed.
 */
export function registerSkill(def) {
    const key = `arena_skill_${def.id}`;
    const ab = ABILITIES[def.skill];
    if (!ab) throw new Error(`arena: ${def.id} has unknown skill ${def.skill}`);
    const job = JOB_STATS[def.job] ?? {};
    const mods = {};
    if (ab.basePower) {
        mods.basePower = Math.round(ab.basePower * (def.skillPower ?? ARENA_SKILL_POWER) * 100) / 100;
        if (!ab.isHeal) {
            const atk = job.atk ?? 0, mat = job.mat ?? 0;
            const type = def.skillType ?? (mat < atk * 0.6 ? 'physical' : atk < mat * 0.6 ? 'magic' : ab.type);
            if (type !== ab.type) mods.type = type;
        }
    }
    registerAbilities({ [key]: { extends: def.skill, ...mods } });
    return key;
}
