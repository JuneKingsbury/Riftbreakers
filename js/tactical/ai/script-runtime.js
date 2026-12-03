// Interpreter for per-character battle scripts. Pure: it reads the battle and
// returns an *intent* describing what the unit should do, and mutates nothing.
// executor.js turns the intent into real moves, animations and CT cost.
//
// Turn model (mirrors the manual game): any number of free actions (one move,
// pivots) followed by at most one ending action (ability, defend, wait). Rules
// are scanned in order. A rule fires when its condition holds and its action is
// feasible. A free action fires and scanning continues from the next rule (with
// the unit at its new tile). An ending action fires and stops the scan.
import { columnCells, settleZ, posKey, parseKey } from '../battle-map.js';
import { ABILITIES } from '../data-registry.js';
import { isConscious, isDead, faceToward } from '../units.js';
import { estimateAbilityEffect } from './estimate.js';
import { NEGATIVE_STATUSES, isHelpful } from '../abilities.js';
import * as Q from './queries.js';
import { predictShove, edgeRisk, nearEdge, hitShove } from '../forced-move.js';
import { evalCond, describeCond, ACTION_KINDS, MOVE_MODES } from './blocks.js';
import { RANGED_ROLES } from './default-scripts.js';
import { JOB_DATA } from '../../content/jobs.js';

export const MAX_RULES = 16;
// With the Tactician's Codex unlock a script holds more rules; this is the most any script can.
export const CODEX_RULES = 24;

const DEFAULT_TARGET = { side: 'enemy', pick: 'nearest' };

// Charged spells land later on whoever is on the tile, so rate them lower.
const CHARGE_PENALTY = 0.6;
// Enemies a harmful splash must catch before it's worth also catching one healthy ally.
const SPLASH_CROWD = 3;
// Only rally an ally whose speed gauge is below this.
const RALLY_BELOW_CT = 70;
const KILL_BONUS = 1000;
// A damaging skill that also lowers the target's stats (Hunter's Mark, Sunder, Acid Flask) is
// worth this much more on a target that doesn't carry its debuff yet and won't die from the hit.
const DEBUFF_BONUS = 1.5;
// Poison's damage over time, as a share of max HP per turn it lasts (battle.js ticks ~6%).
// Counted when picking the best damage, so a weak hit that poisons a group isn't passed over.
const POISON_TICK = 0.06;

function passesFilter(f, cand, ctx) {
    switch (f.kind) {
        case 'status':   return Q.hasStatus(cand, f.status) === (f.has !== false);
        case 'hp_below': return Q.hpPct(cand) < f.value;
        case 'hp_above': return Q.hpPct(cand) > f.value;
        case 'job':      return cand.job === f.job;
        case 'within':   return Q.distance(ctx.self, cand) <= f.range;
        default:         return true;
    }
}

function pickFrom(pick, cands, ctx) {
    const me = ctx.self;
    switch (pick) {
        case 'farthest':       return Q.farthest(me, cands);
        case 'lowest_hp':      return Q.lowestHp(cands);
        case 'lowest_hp_pct':  return Q.lowestHpPct(cands);
        case 'highest_hp':     return Q.pickMin(cands, c => -c.hp);
        case 'lowest_def':     return Q.pickMin(cands, c => c.def);
        case 'lowest_mdf':     return Q.pickMin(cands, c => c.mdf);
        // The best of ATK and MAT. Someone else first: speeding up or buffing oneself is
        // rarely what a rule picking "the strongest" means.
        case 'strongest':      return Q.pickMin(cands, c => (c === me ? 1000 : 0) - Math.max(c.atk ?? 0, c.mat ?? 0));
        case 'most_clustered': {
            const near = c => cands.filter(o => Q.distance(c, o) <= 2).length;
            return Q.pickMin(cands, c => -near(c) * 1000 + Q.distance(me, c));
        }
        case 'last_target':
            return cands.find(c => c.id === me._lastTargetId) ?? Q.nearest(me, cands);
        // Someone a shove would send over: the nearest of those, else just the nearest.
        case 'near_edge': {
            const risky = cands.filter(c => nearEdge(ctx.map, ctx.units.filter(u => u !== c), c));
            return Q.nearest(me, risky.length ? risky : cands);
        }
        default:               return Q.nearest(me, cands);
    }
}

// Resolves a target selector { side, pick, filters } to a unit, or null.
export function resolveTarget(sel, ctx) {
    const s = sel ?? DEFAULT_TARGET;
    const filters = s.filters || [];
    let cands;
    if (s.side === 'self') {
        cands = [ctx.self];
    } else if (s.side === 'ally') {
        // Copies (Mirror Image) are illusions: never worth a heal, a buff or a rescue.
        cands = Q.alliesOf(ctx.self, ctx.units).filter(u => !JOB_DATA[u.job]?.inert);
        // Unconscious allies are only candidates when the selector asks for them (revive).
        const wantsDown = filters.some(f => f.kind === 'status' && f.status === 'unconscious' && f.has !== false);
        if (!wantsDown) cands = cands.filter(isConscious);
    } else {
        // Knocked-out enemies are only candidates when the selector asks for them (corpse rites).
        const wantsDown = filters.some(f => f.kind === 'status' && f.status === 'unconscious' && f.has !== false);
        cands = wantsDown
            ? ctx.units.filter(u => u.team !== ctx.self.team && Q.hasStatus(u, 'unconscious'))
            : Q.enemiesOf(ctx.self, ctx.units);
        // A taunted unit must go after its taunter.
        if (!wantsDown && Q.hasStatus(ctx.self, 'taunted')) {
            const taunter = cands.find(c => c.id === ctx.self._tauntedBy);
            if (taunter) cands = [taunter];
        }
    }
    for (const f of filters) cands = cands.filter(c => passesFilter(f, c, ctx));
    if (cands.length === 0) return null;
    return pickFrom(s.pick, cands, ctx);
}

// ---- Positioning ----
// How a rule moves the unit around enemies and allies (action.position):
//   careful  avoid tiles an enemy could hit next turn, attack from near max range, and
//            don't get more than LEAD_LIMIT tiles ahead of the group
//   group    advance normally, but don't walk into enemy reach far ahead of everyone else
//   bold     go straight for it (the old behavior)
//   auto     (default) careful for ranged attackers, bold for everyone else. (Holding melee
//            units and healers back measurably lost fights: they need to reach the action.)
const LEAD_LIMIT = 3;           // careful units stay within this many tiles of the group's front
const GROUP_LEAD_LIMIT = 4;     // group units only enter enemy reach this far ahead

export function positionStyle(action, unit) {
    const style = action?.position ?? 'auto';
    if (style !== 'auto') return style;
    // Party jobs go by their role; anything else (enemy jobs, summons) by its reach.
    if (JOB_DATA[unit.job]?.tier) return RANGED_ROLES.has(unit.job) ? 'careful' : 'bold';
    const reach = Math.max(0, ...unit.abilities.map(k => ABILITIES[k])
        .filter(ab => ab && !ab.passive && ab.targetType === 'enemy' && !ab.isSummon).map(ab => ab.range ?? 1));
    return reach >= 3 ? 'careful' : 'bold';
}

// Per-decision facts about the field, computed once: how many enemies could hit each
// tile next turn, and where the conscious allies are.
function positionInfo(ctx) {
    if (ctx._pos) return ctx._pos;
    const threat = new Map();
    for (const e of Q.enemiesOf(ctx.self, ctx.units).filter(isConscious)) {
        for (const key of Q.threatTiles(e, ctx.map, ctx.units)) threat.set(key, (threat.get(key) || 0) + 1);
    }
    const allies = Q.alliesOf(ctx.self, ctx.units).filter(a => a.id !== ctx.self.id && isConscious(a));
    ctx._pos = { threat, allies };
    return ctx._pos;
}

const threatAt = (t, pos) => pos.threat.get(posKey(t)) || 0;

// How many tiles closer to `target` than the nearest-to-it ally a unit on `t` would be
// (0 when it isn't ahead, or has no allies).
function leadAt(t, target, pos) {
    if (!target || pos.allies.length === 0) return 0;
    const front = Math.min(...pos.allies.map(a => Q.distance(a, target)));
    return Math.max(0, front - Q.distance(t, target));
}

// Lower is better: for careful units, fewest enemies able to hit the tile, then not far
// ahead of the group, then far from the target (near max range), then a short walk.
function fireScore(t, target, style, ctx) {
    const d = Q.distance(t, target);
    if (style !== 'careful') return -d * 1000 + Q.distance(t, ctx.self);
    const pos = positionInfo(ctx);
    // A tile one shove from a pit is as bad as one more enemy in reach.
    const edge = edgeRisk(ctx.map, ctx.units, ctx.self, t);
    return (threatAt(t, pos) + edge) * 1e6 + Math.max(0, leadAt(t, target, pos) - LEAD_LIMIT) * 1e4 - d * 1000 + Q.distance(t, ctx.self);
}

// Fire tile for an ability that can hit `target` from any of `keys` this turn.
function chooseFireTile(keys, target, style, ctx) {
    if (style === 'bold') return bestTile(keys, target, 'far', ctx);
    let best = null, bestScore = Infinity;
    for (const key of keys) {
        const t = parseKey(key);
        const score = fireScore(t, target, style, ctx);
        if (score < bestScore) { best = t; bestScore = score; }
    }
    return best;
}

// Chooses a tile out of `keys`. mode 'far' maximizes distance to target, 'near'
// minimizes it. Ties go to the shorter walk, then to the earlier tile.
function bestTile(keys, target, mode, ctx) {
    let best = null;
    let bestScore = Infinity;
    for (const key of keys) {
        const t = parseKey(key);
        const d = Q.distance(t, target);
        const score = edgeRisk(ctx.map, ctx.units, ctx.self, t) * 1e5 + (mode === 'far' ? -d : d) * 1000 + Q.distance(t, ctx.self);
        if (score < bestScore) { best = t; bestScore = score; }
    }
    return best;
}

const CATEGORY_FILTERS = {
    // A harmful splash ('all') counts as damage; usefulOn keeps it off allies.
    best_damage: ab => (ab.targetType === 'enemy' || (ab.targetType === 'all' && !isHelpful(ab))) && !ab.isHeal && !ab.isCure && !!ab.basePower,
    best_heal:   ab => !!ab.isHeal,
    best_cure:   ab => !!ab.isCure,
    best_status: ab => ab.targetType === 'enemy' && !!ab.applyStatus,
    best_buff:   ab => ab.targetType === 'self' && !ab.isHeal && !ab.isCure && !ab.isSummon,
    best_support: ab => ab.targetType === 'ally' && !ab.isHeal && !ab.isCure && (!!ab.applyStatus || isAllyBuff(ab)),
    best_summon: ab => !!ab.isSummon,
};


// Stat buffs cast on allies (Rallying Beat), as opposed to status buffs like haste.
function isAllyBuff(ab) {
    return ab.targetType === 'ally' && !!ab.buffs && !ab.basePower && !ab.isHeal && !ab.applyStatus;
}

// Whether using the ability on this target could accomplish anything, so a
// script never wastes a turn healing a full-HP ally or curing a clean one.
function usefulOn(ab, key, target, ctx) {
    // Copies (inert summons): only make more once the ones out there are gone.
    if (ab.isSummon && JOB_DATA[ab.summonJob]?.inert) {
        const mine = ctx.units.filter(u => u.summonerId === ctx.self.id && isConscious(u)).length;
        return mine < (ab.summonCount ?? 1);
    }
    if (ab.targetType === 'all') return splashWorthIt(ab, key, target, ctx);
    if (ab.targetType === 'corpse') return corpseWorthIt(ab, key, target, ctx);
    // Orders: rally an ally (not oneself), delay an enemy whose gauge is worth setting back,
    // swap with someone else.
    if (ab.swapPlaces) return target !== ctx.self && isConscious(target);
    // A rally is wasted on an ally whose gauge is nearly full already.
    if (ab.ctGain != null && !ab.basePower) return ab.ctGain > 0 ? target !== ctx.self && (target.ct ?? 0) < RALLY_BELOW_CT : (target.ct ?? 0) > 15;
    if (ab.isHeal) return target.hp < target.maxHp || Q.hasStatus(target, 'unconscious');
    if (ab.isCure) return target.status.some(s => NEGATIVE_STATUSES.includes(s));
    if (ab.targetType === 'ally' && ab.applyStatus) return !Q.hasStatus(target, ab.applyStatus);
    // Buffs from the same ability don't stack usefully: skip a target that still has it.
    if (isAllyBuff(ab)) return !Q.hasBuff(target, key);
    if (ab.targetType === 'self' && !ab.isSummon) {
        if (Q.hasBuff(ctx.self, key)) return false;
        if (ab.applyStatus && Q.hasStatus(ctx.self, ab.applyStatus)) return false;
    }
    return true;
}

// Whether a splash that reaches both sides (an Alchemist's flask) does more good than harm
// where it would land. Helpful ones need more allies who'd benefit than enemies. Harmful ones
// need an enemy to hit and no ally in the way, or a big payoff: at least SPLASH_CROWD enemies
// for one healthy ally (above half HP) caught in it.
function splashWorthIt(ab, key, center, ctx) {
    const reached = Q.unitsAffected(ctx.self, key, center, ctx.units, ctx.map);
    const mine = reached.filter(u => u.team === ctx.self.team), theirs = reached.filter(u => u.team !== ctx.self.team);
    if (!isHelpful(ab)) {
        const hurtable = theirs.filter(u => isConscious(u));
        if (hurtable.length === 0) return false;
        if (mine.length === 0) return true;
        return hurtable.length >= SPLASH_CROWD && mine.length === 1 && mine[0] !== ctx.self && Q.hpPct(mine[0]) > 50;
    }
    const gains = (u) => {
        if (ab.isHeal) return u.hp < u.maxHp || Q.hasStatus(u, 'unconscious');
        if (ab.isCure) return u.status.some(s => NEGATIVE_STATUSES.includes(s));
        if (!isConscious(u)) return false;
        if (ab.applyStatus) return !Q.hasStatus(u, ab.applyStatus);
        return true;
    };
    const good = mine.filter(gains).length, bad = theirs.filter(gains).length;
    return good > 0 && good > bad;
}

// Whether a corpse rite has a body to use at `target`, and something to do with it.
function corpseWorthIt(ab, key, target, ctx) {
    if (target.team === ctx.self.team || !Q.hasStatus(target, 'unconscious')) return false;
    const near = (u) => Q.distance(u, target) <= Math.max(1, ab.aoe ?? 0) && isConscious(u);
    if (ab.corpseEffect === 'burst') return ctx.units.some(u => u.team !== ctx.self.team && u !== target && near(u));
    if (ab.corpseEffect === 'ward') return ctx.units.some(u => u.team === ctx.self.team && near(u));
    return true;
}

function sideAllows(ab, side) {
    if (ab.isSummon) return true;
    // A splash can be aimed at anyone; corpse rites aim at fallen enemies.
    if (ab.targetType === 'all') return true;
    if (ab.targetType === 'corpse') return side === 'enemy';
    // A heal or other ally-targeted ability may be aimed at oneself.
    return ab.targetType === side || (side === 'self' && ab.targetType === 'ally');
}

function abilityCandidates(choice, target, side, ctx) {
    const usable = (ab, key) => sideAllows(ab, side) && usefulOn(ab, key, target, ctx);
    if (CATEGORY_FILTERS[choice]) {
        return Q.usableAbilities(ctx.self, (ab, key) => {
            if (!CATEGORY_FILTERS[choice](ab) || !usable(ab, key)) return false;
            return choice !== 'best_status' || !Q.hasStatus(target, ab.applyStatus);
        });
    }
    // A script naming 'fire' uses whatever rank of Fire the unit has.
    const key = Q.ownKey(ctx.self, choice);
    const ab = ABILITIES[key];
    if (!ab || !Q.canUse(ctx.self, key)) return [];
    // Tile-targeted abilities other than summons need terrain handling the AI path does not provide.
    if (ab.targetType === 'tile' && !ab.isSummon) return [];
    return usable(ab, key) ? [key] : [];
}

function scoreAbility(key, choice, target, ctx) {
    if (choice !== 'best_damage' && choice !== 'best_heal') return 0;
    const ab = ABILITIES[key];
    const { damage, healing } = estimateAbilityEffect(ctx.self, target, key, ctx.map);
    const amount = choice === 'best_heal' ? healing : damage;
    const hits = Math.max(1, Q.unitsAffected(ctx.self, key, target, ctx.units, ctx.map).length);
    let score = amount * hits;
    if (choice === 'best_damage' && ab.applyStatus === 'poison' && !Q.hasStatus(target, 'poison')) {
        score += hits * Math.round(target.maxHp * POISON_TICK) * (ab.statusDuration ?? 3);
    }
    // A shove into a pit ends the target as surely as a kill (gear's shove: as often as it fires).
    const push = choice === 'best_damage' ? hitShove(ctx.self, ab) : null;
    const fell = push && predictShove(ctx.map, ctx.units, target, push.dist, ab.shoveFrom === 'center' ? target : ctx.self).fell;
    if (choice === 'best_damage' && damage >= target.hp) score += KILL_BONUS;
    else if (fell) score += KILL_BONUS * push.chance;
    else if (choice === 'best_damage' && ab.buffs?.some(b => b.value < 0) && !Q.hasBuff(target, key)) score *= DEBUFF_BONUS;
    if (ab.chargeTime > 0) score *= CHARGE_PENALTY;
    return score;
}

// Places a summon on a free passable tile within the ability's range of the
// caster, as close as possible to the nearest enemy (same rule as the enemy AI).
function planSummon(key, ctx) {
    const ab = ABILITIES[key];
    const foe = Q.nearest(ctx.self, Q.enemiesOf(ctx.self, ctx.units));
    if (!foe) return null;
    const occupied = new Set(ctx.units.filter(u => !isDead(u)).map(posKey));
    const reach = ab.range ?? 2;
    let best = null;
    let bestDist = Infinity;
    for (let dx = -reach; dx <= reach; dx++) {
        for (let dy = -reach; dy <= reach; dy++) {
            if (Math.abs(dx) + Math.abs(dy) > reach || (dx === 0 && dy === 0)) continue;
            const x = ctx.self.x + dx;
            const y = ctx.self.y + dy;
            for (const cell of columnCells(ctx.map, x, y)) {
                if (!cell.passable || occupied.has(posKey(cell))) continue;
                const d = Math.abs(x - foe.x) + Math.abs(y - foe.y) + Math.abs(cell.z - ctx.self.z) * 0.1;
                if (d < bestDist) { best = cell; bestDist = d; }
            }
        }
    }
    return best && { kind: 'ability', ability: key, dest: null, x: best.x, y: best.y, z: best.z, target: null };
}

// Plans { kind: 'ability', ... } or, when the target can't be reached this
// turn but `approach` is set, a { kind: 'move', approach: true } closing in.
function planAbility(action, target, ctx) {
    const choice = action.ability;
    // Summons need no target unit, only somewhere to put the creature.
    if (choice === 'best_summon' || ABILITIES[choice]?.isSummon) {
        const key = abilityCandidates(choice, ctx.self, 'self', ctx)[0];
        return key ? planSummon(key, ctx) : null;
    }
    if (!target) return null;
    const side = action.target?.side ?? DEFAULT_TARGET.side;
    const approach = action.approach !== false;
    const cands = abilityCandidates(choice, target, side, ctx);
    if (cands.length === 0) return null;

    const style = positionStyle(action, ctx.self);
    let best = null;
    let fallback = null;
    for (const key of cands) {
        let dest = null;
        if (!Q.inAbilityRange(ctx.self, target, key, ctx.map)) {
            if (!approach || ctx.hasMoved) continue;
            const tiles = Q.tilesToUseFrom(ctx.self, target, key, ctx.map, ctx.units);
            if (tiles.size === 0) continue;
            dest = chooseFireTile(tiles, target, style, ctx);
        } else if (style === 'careful' && approach && !ctx.hasMoved && ABILITIES[key].targetType !== 'self') {
            // Already in range: step to a safer tile it can still attack from, or back out
            // to max range, if that beats where it stands.
            const tiles = Q.tilesToUseFrom(ctx.self, target, key, ctx.map, ctx.units);
            const better = chooseFireTile(tiles, target, style, ctx);
            if (better && posKey(better) !== posKey(ctx.self)
                && fireScore(better, target, style, ctx) < fireScore(ctx.self, target, style, ctx)) dest = better;
        }
        // Careful units treat close-range strikes (e.g. the basic Attack) as a last resort:
        // used only when no longer-reach option works, and never by walking into the reach
        // of enemies other than the target.
        const melee = (ABILITIES[key].range ?? 1) <= 1 && ABILITIES[key].targetType === 'enemy';
        if (style === 'careful' && melee) {
            if (dest && threatAt(dest, positionInfo(ctx)) > 1) continue;
            const score = scoreAbility(key, choice, target, ctx);
            if (!fallback || score > fallback.score) fallback = { key, dest, score };
            continue;
        }
        const score = scoreAbility(key, choice, target, ctx);
        if (!best || score > best.score) best = { key, dest, score };
    }
    if (!best && fallback) best = fallback;

    if (best) {
        return { kind: 'ability', ability: best.key, dest: best.dest, x: target.x, y: target.y, z: target.z, target };
    }
    if (approach && !ctx.hasMoved) {
        // Walking to an ally to heal or buff them: go straight there.
        const toAlly = target.team === ctx.self.team;
        return planMove({ mode: 'toward', position: toAlly ? 'bold' : action.position }, target, ctx, true);
    }
    return null;
}

function planMove(action, target, ctx, approach = false) {
    if (ctx.hasMoved) return null;
    const mode = action.mode ?? 'toward';
    const here = ctx.self;
    const tiles = [...Q.reachableTiles(here, ctx.map, ctx.units)].map(parseKey);
    const hereElev = here.z ?? 0;
    let best = null;
    let bestScore = Infinity;
    let hereScore;

    const consider = (t, score) => {
        if (score < bestScore) { best = t; bestScore = score; }
    };

    if (mode === 'high_ground') {
        hereScore = -hereElev * 1000;
        for (const t of tiles) {
            consider(t, -t.z * 1000 + (target ? Q.distance(t, target) : Q.distance(t, here)));
        }
        if (!best || best.z <= hereElev) return null;
    } else if (mode === 'regroup') {
        // Walk toward the nearest ally, preferring tiles enemies can't reach.
        const pos = positionInfo(ctx);
        const friend = Q.nearest(here, pos.allies);
        if (!friend || Q.distance(here, friend) <= 2) return null;
        const field = Q.walkCostField(ctx.map, friend);
        const walk = t => field.get(posKey(t)) ?? 1000 + Q.distance(t, friend);
        hereScore = threatAt(here, pos) * 1e6 + walk(here) * 1000;
        for (const t of tiles) consider(t, threatAt(t, pos) * 1e6 + walk(t) * 1000 + Q.distance(t, here));
        if (!best || bestScore >= hereScore) return null;
    } else {
        if (!target) return null;
        const wanted = action.range ?? 3;
        const style = positionStyle(action, here);
        const pos = style === 'bold' ? null : positionInfo(ctx);
        // Walking distance (not straight-line) so a pond or cliff in the way doesn't trap the unit.
        const field = Q.walkCostField(ctx.map, target);
        const walk = t => field.get(posKey(t)) ?? 1000 + Q.distance(t, target);
        const base = {
            toward:     walk,
            away:       t => -walk(t),
            keep_range: t => Math.abs(Q.distance(t, target) - wanted) * 10 - Q.distance(t, target),
        }[mode];
        if (!base) return null;
        // Careful: stay out of enemy reach and within LEAD_LIMIT of the group's front.
        // Group: only avoid enemy reach when that far ahead of everyone else.
        const nearAlly = t => pos.allies.length ? Math.min(...pos.allies.map(a => Q.distance(a, t))) : 0;
        // Behind the front line enemy reach is only a mild concern (allies are taking the
        // heat); ahead of it, or alone, it is something to avoid.
        const exposed = t => pos.allies.length === 0 || leadAt(t, target, pos) > 0;
        const score = style === 'careful'
            ? t => threatAt(t, pos) * (exposed(t) ? 1e4 : 3) + Math.max(0, leadAt(t, target, pos) - LEAD_LIMIT) * 100
                + (mode === 'keep_range' ? Math.max(0, nearAlly(t) - 3) * 5 : 0) + base(t)
            : style === 'group' && mode === 'toward'
                ? t => (threatAt(t, pos) > 0 && leadAt(t, target, pos) > GROUP_LEAD_LIMIT ? 1e4 : 0) + base(t)
                : base;
        hereScore = score(here);
        for (const t of tiles) consider(t, score(t) * 1000 + Q.distance(t, here));
        // Strictly better than staying put, otherwise the move would be a no-op.
        if (!best || bestScore / 1000 >= hereScore) return null;
    }
    if (!best || posKey(best) === posKey(here)) return null;
    return { kind: 'move', dest: best, approach };
}

function planAction(action, target, ctx) {
    switch (action.do) {
        case 'ability': return planAbility(action, target, ctx);
        case 'move':    return planMove(action, target, ctx);
        case 'defend':  return { kind: 'defend' };
        case 'wait':    return { kind: 'wait' };
        default:        return null;
    }
}

export function describeAction(action) {
    if (!action) return '';
    const who = action.target ? `${action.target.pick ?? 'nearest'} ${action.target.side ?? 'enemy'}` : '';
    switch (action.do) {
        case 'ability': return `${ABILITIES[action.ability]?.name ?? action.ability ?? '?'} on ${who || 'nearest enemy'}`;
        case 'move':    return `${MOVE_MODES[action.mode] ?? 'Move'}${who ? ` (${who})` : ''}`;
        default:        return ACTION_KINDS[action.do] ?? String(action.do);
    }
}

function withPosition(unit, x, y, z, facing) {
    return { ...unit, x, y, z, facing };
}

// Runs a script for `unit` and returns the intent:
//   { move: {x,y,z}|null, pivot: facing|null, act: ability|defend|wait|null, trace: [...] }
// `units` is the list of non-dead units, `map` the battle map.
// A rule's name as the trace, log and rule editor show it.
export function ruleLabel(rule) {
    return rule.label || `${describeCond(rule.when)} → ${describeAction(rule.then)}`;
}

export function runScript(script, unit, units, map) {
    const intent = { move: null, pivot: null, act: null, trace: [] };
    settleZ(map, units);
    const rules = (script?.rules ?? []).slice(0, CODEX_RULES);

    let self = unit;
    let list = units;
    let hasMoved = false;
    const moveSelf = (x, y, z, facing) => {
        self = withPosition(unit, x, y, z, facing);
        list = units.map(u => (u === unit ? self : u));
    };

    for (const rule of rules) {
        if (rule.enabled === false || !rule.then) continue;
        const ctx = { self, units: list, map, hasMoved, target: null };
        if (rule.then.target) ctx.target = resolveTarget(rule.then.target, ctx);
        else if (rule.then.do === 'ability' || rule.then.do === 'move') {
            ctx.target = resolveTarget(DEFAULT_TARGET, ctx);
        }
        if (!evalCond(rule.when, ctx)) continue;
        const plan = planAction(rule.then, ctx.target, ctx);
        if (!plan) continue;

        const entry = {
            ruleId: rule.id,
            label: ruleLabel(rule),
            kind: plan.kind,
        };

        if (plan.kind === 'move') {
            intent.move = { x: plan.dest.x, y: plan.dest.y, z: plan.dest.z };
            hasMoved = true;
            moveSelf(plan.dest.x, plan.dest.y, plan.dest.z, self.facing);
            intent.trace.push(entry);
            continue;
        }

        if (plan.kind === 'ability') {
            if (plan.dest && !hasMoved) {
                intent.move = { x: plan.dest.x, y: plan.dest.y, z: plan.dest.z };
                hasMoved = true;
            }
            intent.act = {
                kind: 'ability', ability: plan.ability, x: plan.x, y: plan.y, z: plan.z,
                targetId: plan.target?.id ?? null, targetName: plan.target?.name ?? null,
            };
        } else {
            intent.act = { kind: plan.kind };
        }
        intent.trace.push(entry);
        break;
    }

    if (!intent.act) intent.act = { kind: 'wait' };
    intent.moved = !!intent.move;
    return intent;
}
