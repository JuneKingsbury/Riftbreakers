// Arena boards to battle units: the job's stats scaled by cost and stars, a hero's gear and
// skills, and the board's trait bonuses. Pure (no DOM), so headless fights use it too.
import { createUnit, faceToward } from '../tactical/units.js';
import { inflictStatus } from '../tactical/abilities.js';
import { equipmentStatBonuses } from '../tactical/data/equipment.js';
import { ABILITIES, rankedKey } from '../tactical/data-registry.js';
import { UNIT_BY_ID, heroAppearance, starName } from './data/units.js';
import { TRAITS } from './data/traits.js';
import { ARENA_HP_MULT, COST_POWER, STAR_POWER, HERO_LEVEL, ARENA_W, ARENA_H, MANA_PER_ATTACK, MANA_PER_HIT } from './data/economy.js';
import { activeTraits, traitEffectsFor } from './synergy.js';
import { ITEM_BY_ID } from './data/items.js';

function addMods(...mods) {
    const out = {};
    for (const m of mods) for (const [k, v] of Object.entries(m || {})) out[k] = (out[k] || 0) + v;
    return out;
}

/** One arena unit ({ unitId, star, items? }) as a battle unit at (x, y), with its items, before traits. */
export function makeUnit(entry, team, x, y) {
    const def = UNIT_BY_ID[entry.unitId];
    const star = entry.star ?? 1;
    const appearance = heroAppearance(def);
    const unit = createUnit(starName(def, star), def.job, team, x, y, {
        statMods: addMods(def.statMods, equipmentStatBonuses(appearance)),
        level: def.hero ? HERO_LEVEL[star] : 1,
        appearance,
        spriteKey: def.sprite ?? null,
    });
    const [hpCost, atkCost] = COST_POWER[def.cost];
    const sp = STAR_POWER[star];
    const power = def.power ?? 1;
    unit.maxHp = Math.max(1, Math.round(unit.maxHp * ARENA_HP_MULT * hpCost * sp.hp * power));
    unit.hp = unit.maxHp;
    unit.atk = Math.round(unit.atk * atkCost * sp.atk * power);
    unit.mat = Math.round(unit.mat * atkCost * sp.atk * power);
    unit.def += sp.def;
    unit.mdf += sp.def;
    unit.spd += sp.spd;
    setKit(unit, def, star);
    // The same sprite on both sides (not the enemy_<name> look the main game picks for foes).
    unit.fixedSprite = true;
    unit.arena = { uid: entry.uid ?? null, unitId: def.id, star, items: [...(entry.items ?? [])] };
    applyItems(unit, entry.items);
    return unit;
}

/** The unit's skill at a star: rank II at 2 stars, III at 3, when the skill has ranks. */
export function skillAt(def, star) {
    const ranked = rankedKey(def.skillKey, star);
    return ABILITIES[ranked] ? ranked : def.skillKey;
}

// The auto-battler kit: the basic attack, the one skill and the listed passives replace
// whatever the job (or a hero's class) knows; mana replaces its MP.
function setKit(unit, def, star) {
    const basic = def.basic ?? 'attack';
    const skill = skillAt(def, star);
    unit.abilities = [basic, skill];
    unit.skillsets = [];
    unit.reaction = unit.support = unit.movement = null;
    unit.bonusPassives = [...(def.passives ?? [])];
    unit.maxMp = def.mana;
    unit.mp = Math.min(def.mana, def.startMana ?? 0);
    unit.mpRegen = 0;
    unit.script = null;
    unit.mana = { basic, skill, perAttack: MANA_PER_ATTACK, perHit: MANA_PER_HIT };
}

const STAT_FIELDS = ['atk', 'def', 'mat', 'mdf', 'spd', 'move', 'eva', 'crit', 'mpRegen'];

/** Applies trait effect blocks ([{ traitId, fx }]) to a battle unit. */
export function applyTraitEffects(unit, effects) {
    applyEffects(unit, effects.map(({ traitId, fx }) => ({ key: traitId, label: TRAITS[traitId].name, fx })));
}

/** Applies a unit's items (ids, data/items.js) to its battle unit. */
export function applyItems(unit, itemIds) {
    const items = (itemIds ?? []).map(id => ITEM_BY_ID[id]).filter(Boolean);
    // Shown over the unit's name, on the board and in the fight.
    unit.tagIcons = items.map(it => it.icon);
    applyEffects(unit, items.map(it => ({ key: `item:${it.id}`, label: it.name, fx: it.fx })));
}

// Effect blocks ([{ key, label, fx }]) on a battle unit: see data/traits.js for the fields.
function applyEffects(unit, effects) {
    for (const { key, label, fx } of effects) {
        for (const [k, v] of Object.entries(fx.statMods ?? {})) {
            if (k === 'maxHp') { unit.maxHp += v; unit.hp += v; }
            else if (STAT_FIELDS.includes(k)) unit[k] = (unit[k] ?? 0) + v;
        }
        for (const [k, v] of Object.entries(fx.statPct ?? {})) {
            if (k === 'maxHp') { const add = Math.round(unit.maxHp * v); unit.maxHp += add; unit.hp += add; }
            else if (STAT_FIELDS.includes(k)) unit[k] = Math.round(unit[k] * (1 + v));
        }
        for (const st of fx.statuses ?? []) inflictStatus(unit, st.status, st.duration ?? 3);
        for (const p of fx.passives ?? []) if (!unit.bonusPassives.includes(p)) unit.bonusPassives.push(p);
        (fx.triggers ?? []).forEach((t, i) => {
            (unit.triggers ??= []).push({ ...t, id: `arena:${key}:${i}:${unit.triggers.length}`, label });
        });
        // The fight's clock starts everyone ready; this puts the unit ahead (tactical/realtime.js).
        if (fx.mana) unit.mp = Math.min(unit.maxMp, unit.mp + fx.mana);
        if (fx.ct) unit.ctHeadStart = (unit.ctHeadStart ?? 0) + fx.ct;
    }
}

/**
 * A board ([{ uid?, unitId, star, x, y }] on the player-side rows) as battle units for
 * `team`. The enemy's board is turned around into the top half (x and y mirrored).
 */
export function boardToUnits(board, team) {
    const traits = activeTraits(board);
    return board.map(entry => {
        const flip = team === 'enemy';
        const x = flip ? ARENA_W - 1 - entry.x : entry.x;
        const y = flip ? ARENA_H - 1 - entry.y : entry.y;
        const unit = makeUnit(entry, team, x, y);
        applyTraitEffects(unit, traitEffectsFor(UNIT_BY_ID[entry.unitId], traits));
        return unit;
    });
}

/**
 * Both sides' units, facing each other. Everyone opens with a full turn gauge and ties go
 * in list order, so the sides are interleaved, the first pick going to a random side
 * (random() in [0, 1)): otherwise whichever side is listed first gets the opening volley.
 */
export function buildFight(playerBoard, enemyBoard, random = Math.random) {
    const players = boardToUnits(playerBoard, 'player');
    const enemies = boardToUnits(enemyBoard, 'enemy');
    for (const u of players) faceToward(u, u.x, 0);
    for (const u of enemies) faceToward(u, u.x, ARENA_H - 1);
    const [first, second] = random() < 0.5 ? [players, enemies] : [enemies, players];
    const out = [];
    for (let i = 0; i < Math.max(first.length, second.length); i++) {
        if (first[i]) out.push(first[i]);
        if (second[i]) out.push(second[i]);
    }
    return out;
}
