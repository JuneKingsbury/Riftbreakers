// Arena boards to battle units: the job's stats scaled by cost and stars, a hero's gear and
// skills, and the board's trait bonuses. Pure (no DOM), so headless fights use it too.
import { createUnit, faceToward } from '../tactical/units.js';
import { inflictStatus } from '../tactical/abilities.js';
import { equipmentStatBonuses } from '../tactical/data/equipment.js';
import { autoScriptFor } from '../tactical/ai/default-scripts.js';
import { UNIT_BY_ID, heroAppearance, starName } from './data/units.js';
import { TRAITS } from './data/traits.js';
import { ARENA_HP_MULT, COST_POWER, STAR_POWER, HERO_LEVEL, ARENA_W, ARENA_H } from './data/economy.js';
import { activeTraits, traitEffectsFor } from './synergy.js';

function addMods(...mods) {
    const out = {};
    for (const m of mods) for (const [k, v] of Object.entries(m || {})) out[k] = (out[k] || 0) + v;
    return out;
}

/** One arena unit ({ unitId, star }) as a battle unit at (x, y), before traits. */
export function makeUnit(entry, team, x, y) {
    const def = UNIT_BY_ID[entry.unitId];
    const star = entry.star ?? 1;
    const appearance = heroAppearance(def);
    const unit = createUnit(starName(def, star), def.job, team, x, y, {
        statMods: addMods(def.statMods, equipmentStatBonuses(appearance)),
        extraAbilities: def.extraAbilities ?? [],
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
    if (def.extraPassives?.length) unit.bonusPassives = [...unit.bonusPassives, ...def.extraPassives];
    // The same sprite on both sides (not the enemy_<name> look the main game picks for foes).
    unit.fixedSprite = true;
    unit.arena = { uid: entry.uid ?? null, unitId: def.id, star };
    // Heroes fight from their class's automatic tactics; creatures use the scoring AI.
    if (def.hero) unit.script = autoScriptFor(def.job, unit.abilities, def.stance ?? 'auto');
    return unit;
}

const STAT_FIELDS = ['atk', 'def', 'mat', 'mdf', 'spd', 'move', 'eva', 'crit', 'mpRegen'];

/** Applies trait effect blocks ([{ traitId, fx }]) to a battle unit. */
export function applyTraitEffects(unit, effects) {
    for (const { traitId, fx } of effects) {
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
            (unit.triggers ??= []).push({ ...t, id: `arena:${traitId}:${i}:${unit.triggers.length}`, label: TRAITS[traitId].name });
        });
        if (fx.ct) unit.ct = (unit.ct ?? 0) + fx.ct;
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
