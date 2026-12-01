// Default behavior for player characters. autoScriptFor() builds a script from the
// abilities a character actually has, so a newly learned or equipped skill gets used
// without the player writing any rules; players can still write their own (see
// script-store.js). defaultScriptFor(job) is the simpler per-job starter. Each call
// returns a fresh copy so callers may mutate the result.
// Enemies do not use these: they keep the scoring AI in enemy-ai.js.
import { ABILITIES, baseKey } from '../data-registry.js';
import { POSITIVE_STATUSES, isHelpful } from '../abilities.js';
import { JOB_DATA } from '../../content/jobs.js';

const always = () => ({ test: 'always', params: {} });
const test = (name, params = {}) => ({ test: name, params });
const enemy = (pick, filters) => ({ side: 'enemy', pick, ...(filters ? { filters } : {}) });
const ally = (pick, filters) => ({ side: 'ally', pick, ...(filters ? { filters } : {}) });

const rule = (id, label, when, then) => ({ id, label, enabled: true, when, then });
const attack = (id, label, pick) =>
    rule(id, label, always(), { do: 'ability', ability: 'best_damage', target: enemy(pick), approach: true });
const heal = (id, below) =>
    rule(id, 'Heal the most wounded ally', test('ally_hp_below', { value: below }),
        { do: 'ability', ability: 'best_heal', target: ally('lowest_hp_pct'), approach: true });
const revive = (id) =>
    rule(id, 'Revive a fallen ally', test('ally_unconscious'),
        { do: 'ability', ability: 'best_heal', approach: true,
          target: ally('nearest', [{ kind: 'status', status: 'unconscious', has: true }]) });
// Calls a creature while the team is not clearly ahead, and not when nearly dead.
const summon = (id) =>
    rule(id, 'Call a creature while not clearly ahead',
        { op: 'and', args: [test('team_advantage', { cmp: '<', value: 2 }), test('self_hp_pct', { cmp: '>=', value: 25 })] },
        { do: 'ability', ability: 'best_summon' });

const brace = (id) =>
    rule(id, 'Brace when badly hurt and an enemy is close',
        { op: 'and', args: [test('self_hp_pct', { cmp: '<', value: 25 }), test('enemy_within', { range: 2 })] },
        { do: 'defend' });
// Steps to `range` tiles from the nearest enemy when one gets close, so the unit
// can still use its attack from the new tile. A plain "move away" would run a
// caster out of its own spell range.
const kite = (id, range) =>
    rule(id, 'Back off to attack range when enemies get close', test('enemy_within', { range: 2 }),
        { do: 'move', mode: 'keep_range', range, target: enemy('nearest') });

const GENERIC = () => ({ version: 1, rules: [attack('r1', 'Attack the weakest enemy', 'lowest_hp')] });
const MELEE = () => ({ version: 1, rules: [brace('r1'), attack('r2', 'Attack the nearest enemy', 'nearest')] });
const MELEE_HEALER = () => ({ version: 1, rules: [brace('r1'), heal('r2', 45), attack('r3', 'Attack the nearest enemy', 'nearest')] });
const MELEE_SUMMONER = () => ({ version: 1, rules: [summon('r1'), brace('r2'), attack('r3', 'Attack the nearest enemy', 'nearest')] });
const RANGED = (range = 3) => () => ({ version: 1, rules: [kite('r1', range), attack('r2', 'Hit the weakest enemy with the best attack', 'lowest_hp')] });
const RANGED_SUMMONER = () => ({ version: 1, rules: [summon('r1'), kite('r2', 3), attack('r3', 'Hit the weakest enemy with the best attack', 'lowest_hp')] });
const HEALER = () => ({
    version: 1,
    rules: [revive('r1'), heal('r2', 60), attack('r3', 'Attack the nearest enemy', 'nearest')],
});

// Each class's starter script, from its ai.script (js/content/classes/).
const SCRIPTS = {
    melee: MELEE, melee_healer: MELEE_HEALER, melee_summoner: MELEE_SUMMONER,
    ranged: (job) => RANGED(JOB_DATA[job].ai.scriptRange ?? 3), ranged_summoner: RANGED_SUMMONER, healer: HEALER,
};
const BY_JOB = Object.fromEntries(Object.entries(JOB_DATA).filter(([, j]) => j.ai?.script)
    .map(([key, j]) => [key, j.ai.script === 'ranged' ? SCRIPTS.ranged(key) : SCRIPTS[j.ai.script]]));

export function defaultScriptFor(job) {
    return (BY_JOB[job] ?? GENERIC)();
}

// ---- Automatic behavior from a character's abilities ----

// Jobs that fight from range and should keep out of harm's way (see positionStyle in
// script-runtime.js). Healers aren't listed: holding them back lost fights.
// (Each class's ai hints in js/content/classes/; see SCHEMAS.job.ai in content/vocab.js.)
const jobsWhere = (test) => Object.keys(JOB_DATA).filter(j => JOB_DATA[j].ai && test(JOB_DATA[j].ai));
export const RANGED_ROLES = new Set(jobsWhere(ai => ai.ranged));

const RANGED_KEEP = Object.fromEntries(jobsWhere(ai => ai.keep != null).map(j => [j, JOB_DATA[j].ai.keep]));
const MELEE_JOBS = new Set(jobsWhere(ai => ai.melee));
const HEALER_JOBS = new Set(jobsWhere(ai => ai.healer));

const statusFilter = (status) => [{ kind: 'status', status, has: false }];

// Order of control spells in automatic behavior (higher first); unlisted statuses count 1.
const CONTROL_VALUE = { charm: 6, stun: 5, silence: 4, slow: 3, poison: 2, sleep: 0 };

// A script that uses every kind of ability in `abilities` (unit ability keys, any rank),
// in priority order: revive and heal, cure, summon, ally support (status, then stat buffs), self buffs, control
// spells on healthy enemies, then the best attack. Ranged jobs regroup when cut off and keep
// their distance; melee jobs brace when nearly dead. Every rule uses 'auto' positioning
// (see positionStyle in script-runtime.js): careful for ranged attackers, bold otherwise.
// Rules that have nothing useful to do fall through to the next.
export function autoScriptFor(job, abilities = [], stance = 'auto') {
    return applyStance(baseAutoScript(job, abilities), stance, job);
}

// ---- Stances ----
// One setting per member that reshapes their automatic behavior, for players who don't write
// tactics. 'auto' is the behavior as built above. A custom script ignores the stance.
export const STANCES = {
    auto:       { name: 'Balanced',   desc: 'Plays to the class: ranged members keep their distance, fighters close in.' },
    aggressive: { name: 'Aggressive', desc: 'Goes straight for the enemy. Attacks and hinders before helping, never braces or backs off.' },
    guardian:   { name: 'Guardian',   desc: 'Stays with the group and protects it. Taunts and wards first, braces early, rescues allies sooner.' },
    support:    { name: 'Support',    desc: 'Keeps the party standing. Heals and buffs sooner and first, stays out of reach, attacks last.' },
    skirmisher: { name: 'Skirmisher', desc: 'Picks off the weakest enemy from a safe distance, then steps back out of reach.' },
};
export const STANCE_KEYS = Object.keys(STANCES);

const isBrace = r => r.then?.do === 'defend';
const isRetreat = r => r.then?.do === 'move' && (r.then.mode === 'keep_range' || r.then.mode === 'regroup');
const isHealRule = r => r.then?.ability === 'best_heal' && r.when?.test === 'ally_hp_below';
const isRevive = r => r.then?.ability === 'best_heal' && r.when?.test === 'ally_unconscious';
const sideOf = r => r.then?.target?.side ?? (r.then?.do === 'ability' ? 'enemy' : null);
const helpsAllies = r => !isRevive(r) && (sideOf(r) === 'ally' || sideOf(r) === 'self') && r.then?.do === 'ability';
const isFinalAttack = r => r.then?.ability === 'best_damage' && r.when?.test === 'always';
const isTaunt = r => ABILITIES[r.then?.ability]?.applyStatus === 'taunted'
    || (ABILITIES[r.then?.ability]?.applyStatus === 'protect' && sideOf(r) !== 'enemy');

function setPositioning(rules, position) {
    for (const r of rules) if (r.then?.do === 'ability' || (r.then?.do === 'move' && r.then.mode === 'toward')) r.then.position = position;
}
function setThreshold(r, value) {
    r.when = { ...r.when, params: { ...r.when.params, value } };
    if (r.then.target?.filters) r.then.target.filters = r.then.target.filters.map(f => f.kind === 'hp_below' ? { ...f, value } : f);
}
// Stable reorder: rules passing `first` move ahead of the rest, but behind the revive rule.
function promote(rules, first) {
    const head = rules.filter(isRevive);
    const rest = rules.filter(r => !isRevive(r));
    return [...head, ...rest.filter(first), ...rest.filter(r => !first(r))];
}

/** `script` (from the automatic behavior) reshaped for `stance`. Returns a new script. */
export function applyStance(script, stance, job) {
    if (!stance || stance === 'auto' || !STANCES[stance]) return script;
    let rules = script.rules.map(r => structuredClone(r));
    if (stance === 'aggressive') {
        rules = rules.filter(r => !isBrace(r) && !isRetreat(r));
        for (const r of rules) if (isHealRule(r)) setThreshold(r, 30);
        rules = promote(rules, r => !helpsAllies(r) && sideOf(r) === 'enemy' && !isFinalAttack(r));
        setPositioning(rules, 'bold');
    } else if (stance === 'guardian') {
        for (const r of rules) {
            if (isBrace(r)) r.when = { op: 'and', args: [test('self_hp_pct', { cmp: '<', value: 40 }), test('enemy_within', { range: 2 })] };
            if (isHealRule(r)) setThreshold(r, Math.max(50, r.when.params.value));
            if (ABILITIES[r.then?.ability]?.swapPlaces) setThreshold(r, 50);
        }
        if (!rules.some(isBrace)) rules.push(brace('g_brace'));
        rules = promote(rules, isTaunt);
        // Brace stays ahead of the final attack, right after the protective rules.
        rules = [...rules.filter(r => !isFinalAttack(r)), ...rules.filter(isFinalAttack)];
        setPositioning(rules, 'group');
        for (const r of rules) if (isFinalAttack(r)) r.then.target = enemy('nearest');
    } else if (stance === 'support') {
        for (const r of rules) if (isHealRule(r)) setThreshold(r, Math.max(70, r.when.params.value));
        rules = promote(rules, helpsAllies);
        setPositioning(rules, 'careful');
    } else if (stance === 'skirmisher') {
        rules = rules.filter(r => !isBrace(r));
        setPositioning(rules, 'careful');
        for (const r of rules) if (isFinalAttack(r)) r.then.target = enemy('lowest_hp_pct');
        // Fighters can't hit from range, so only ranged members step back.
        if (!rules.some(isRetreat) && !MELEE_JOBS.has(job)) {
            const finalAt = rules.findIndex(isFinalAttack);
            rules.splice(finalAt < 0 ? rules.length : finalAt, 0, kite('s_kite', RANGED_KEEP[job] ?? 3));
        }
    }
    return { ...script, rules };
}

function baseAutoScript(job, abilities = []) {
    const abs = [...new Set(abilities.map(baseKey))].filter(k => k !== 'attack' && ABILITIES[k] && !ABILITIES[k].passive);
    const of = (pred) => abs.filter(k => pred(ABILITIES[k]));
    const rules = [];
    let n = 0;
    const id = () => `a${++n}`;

    const heals = of(a => a.isHeal);
    if (heals.length) {
        rules.push(revive(id()));
        rules.push(heal(id(), HEALER_JOBS.has(job) ? 60 : 40));
    }
    if (of(a => a.isCure && !a.isHeal).length) {
        rules.push(rule(id(), 'Cure an afflicted ally', always(),
            { do: 'ability', ability: 'best_cure', target: ally('lowest_hp_pct'), approach: true }));
    }
    // Corpse rites (the Gravecaller line) go to work on knocked-out enemies. Each only fires where
    // it has something to do (a burst needs enemies by the body, a ward needs allies), so the
    // situational ones come first and plain raising is the fallback.
    const CORPSE_ORDER = { burst: 0, ward: 1, raise: 2 };
    const rites = of(a => a.targetType === 'corpse')
        .sort((a, b) => CORPSE_ORDER[ABILITIES[a].corpseEffect] - CORPSE_ORDER[ABILITIES[b].corpseEffect]
            || (ABILITIES[b].corpseCount ?? 1) - (ABILITIES[a].corpseCount ?? 1));
    for (const k of rites) {
        rules.push(rule(id(), `${ABILITIES[k].name} on a fallen enemy`, always(),
            { do: 'ability', ability: k, target: enemy('nearest', [{ kind: 'status', status: 'unconscious', has: true }]), approach: true }));
    }
    // Reposition: swap into danger to pull out a badly hurt ally.
    for (const k of of(a => a.swapPlaces)) {
        rules.push(rule(id(), `${ABILITIES[k].name} to rescue a badly hurt ally`, test('ally_hp_below', { value: 35 }),
            { do: 'ability', ability: k, target: ally('lowest_hp_pct', [{ kind: 'hp_below', value: 35 }]), approach: true }));
    }
    if (MELEE_JOBS.has(job)) rules.push(brace(id()));
    const summons = of(a => a.isSummon);
    if (summons.length && summons.every(k => JOB_DATA[ABILITIES[k].summonJob]?.inert)) {
        // Copies (Mirror Image) are a shield, not an army: make one once enemies close in.
        rules.push(rule(id(), 'Make a copy once enemies close in',
            { op: 'and', args: [test('enemy_within', { range: 4 }), test('self_hp_pct', { cmp: '>=', value: 25 })] },
            { do: 'ability', ability: 'best_summon' }));
    } else if (summons.length) rules.push(summon(id()));
    // Delaying an enemy who is charging a spell is worth more than anything but healing.
    const orders = of(a => a.ctGain != null && !a.basePower && !a.swapPlaces && a.targetType !== 'all');
    for (const k of orders.filter(k => ABILITIES[k].ctGain < 0)) {
        rules.push(rule(id(), `${ABILITIES[k].name} an enemy who is charging a spell`, always(),
            { do: 'ability', ability: k, target: enemy('nearest', [{ kind: 'status', status: 'charging', has: true }]), approach: true }));
    }
    // Helpful splashes that reach both sides (Smoke Bomb, Quicksilver, Stimulant) go on the
    // thickest group of allies once the party is taking hits; they are only thrown where they
    // do more good than harm. The rest of the time the Alchemist attacks.
    for (const k of of(a => a.targetType === 'all' && isHelpful(a) && !a.isHeal && !a.isCure)) {
        rules.push(rule(id(), `${ABILITIES[k].name} on the group once it is taking hits`, test('ally_hp_below', { value: 80 }),
            { do: 'ability', ability: k, target: ally('most_clustered'), approach: true }));
    }
    // Haste is always worth it; protective buffs go on allies who are getting hurt;
    // anything else (reflect, reraise) is cast once at the start.
    for (const k of of(a => a.targetType === 'ally' && !a.isHeal && !a.isCure && a.applyStatus && a.ctGain == null)) {
        const ab = ABILITIES[k];
        // Shield Wall and the like only reach the caster and those beside it.
        // Not again while the caster still has its status.
        if (ab.range === 0) {
            rules.push(rule(id(), `${ab.name} when enemies are close`, test('enemy_within', { range: 2 }),
                { do: 'ability', ability: k, target: { side: 'self', pick: 'nearest', filters: statusFilter(ab.applyStatus) } }));
            continue;
        }
        const target = (pick, extra = []) => ally(pick, [...statusFilter(ab.applyStatus), ...extra]);
        const [when, label, tgt] = ab.applyStatus === 'haste'
            ? [test('enemy_within', { range: 7 }), `${ab.name} on an ally without haste`, target('nearest')]
            : ab.applyStatus === 'slipped'
                // Veiling (Vanish, Temporal Slip) saves an ally from a blow: only for one in real trouble.
                ? [test('ally_hp_below', { value: 40 }), `${ab.name} on a badly hurt ally`, target('lowest_hp_pct', [{ kind: 'hp_below', value: 40 }])]
            : ['protect', 'regen'].includes(ab.applyStatus)
                ? [test('ally_hp_below', { value: 70 }), `${ab.name} on a hurt ally`, target('lowest_hp_pct', [{ kind: 'hp_below', value: 70 }])]
                : [test('first_turn'), `${ab.name} on an ally at the start`, target('nearest')];
        rules.push(rule(id(), label, when, { do: 'ability', ability: k, target: tgt, approach: true }));
    }
    // Stat buffs for allies. Offensive ones (Rallying Beat) go on the thickest group once the
    // fight is close; defensive ones (Blur) wait until someone is taking hits, then go on them.
    const DEFENSIVE = new Set(['def', 'mdf', 'eva']);
    for (const k of of(a => a.targetType === 'ally' && a.buffs && !a.basePower && !a.isHeal && !a.applyStatus)) {
        const ab = ABILITIES[k];
        const defensive = ab.buffs.every(b => DEFENSIVE.has(b.stat));
        rules.push(defensive
            ? rule(id(), `${ab.name} on an ally taking hits`, test('ally_hp_below', { value: 60 }),
                { do: 'ability', ability: k, target: ab.aoe ? ally('most_clustered') : ally('lowest_hp_pct', [{ kind: 'hp_below', value: 60 }]), approach: true })
            : rule(id(), `${ab.name} on the main group when enemies are near`, test('enemy_within', { range: 5 }),
                { do: 'ability', ability: k, target: ally('most_clustered'), approach: true }));
    }
    for (const k of of(a => a.targetType === 'self' && !a.isHeal && !a.isSummon)) {
        rules.push(rule(id(), `${ABILITIES[k].name} when enemies are close`, test('enemy_within', { range: 2 }),
            { do: 'ability', ability: k }));
    }
    // Shoves (Stone Fist, Bulwark Bash) go to an enemy standing one push from a pit or a drop.
    for (const k of of(a => a.basePower > 0 && a.shove > 0)) {
        rules.push(rule(id(), `${ABILITIES[k].name} an enemy off the edge`, test('target_near_edge'),
            { do: 'ability', ability: k, target: enemy('near_edge'), approach: true }));
    }
    // Skills that hit a status harder (Nightmare on sleepers) go after an enemy that has it.
    for (const k of of(a => a.basePower > 0 && a.bonusVsStatus)) {
        for (const status of Object.keys(ABILITIES[k].bonusVsStatus)) {
            rules.push(rule(id(), `${ABILITIES[k].name} an enemy with ${status}`, always(),
                { do: 'ability', ability: k, target: enemy('lowest_hp', [{ kind: 'status', status, has: true }]), approach: true }));
        }
    }
    // Control spells are saved for healthy enemies; weakened ones just get finished off. The most
    // telling go first. Sleep comes last: in a running fight, the next blow wakes the sleeper.
    const controlValue = (k) => CONTROL_VALUE[ABILITIES[k].applyStatus] ?? 1;
    const control = of(a => a.targetType === 'enemy' && a.applyStatus && !a.basePower && !POSITIVE_STATUSES.includes(a.applyStatus));
    for (const k of control.sort((a, b) => controlValue(b) - controlValue(a))) {
        const ab = ABILITIES[k];
        // A taunter only draws blows while it can take them; once badly hurt it fights instead.
        const when = ab.applyStatus === 'taunted'
            ? { op: 'and', args: [test('target_hp_pct', { cmp: '>=', value: 60 }), test('self_hp_pct', { cmp: '>=', value: 50 })] }
            : test('target_hp_pct', { cmp: '>=', value: 60 });
        rules.push(rule(id(), `${ab.name} on a healthy enemy without ${ab.applyStatus}`, when,
            { do: 'ability', ability: k, target: enemy('nearest', statusFilter(ab.applyStatus)), approach: true }));
    }
    // Orders that move speed gauges come after control (so a Warlord taunts before it rallies):
    // the biggest rally first, then delaying the nearest enemy.
    for (const k of orders.sort((a, b) => ABILITIES[b].ctGain - ABILITIES[a].ctGain)) {
        const ab = ABILITIES[k];
        rules.push(ab.ctGain > 0
            ? rule(id(), `${ab.name} the strongest ally when enemies are near`, test('enemy_within', { range: 6 }),
                { do: 'ability', ability: k, target: ally('strongest'), approach: true })
            : rule(id(), `${ab.name} the nearest enemy`, test('enemy_within', { range: 6 }),
                { do: 'ability', ability: k, target: enemy('nearest'), approach: true }));
    }
    const keep = RANGED_KEEP[job];
    if (keep && !MELEE_JOBS.has(job)) {
        // Cut off from the group and in reach of enemies: fall back to the others first.
        if (RANGED_ROLES.has(job)) rules.push(rule(id(), 'Regroup when cut off and threatened',
            { op: 'and', args: [test('self_isolated', { range: 5 }), test('self_threatened')] },
            { do: 'move', mode: 'regroup' }));
        rules.push(kite(id(), keep));
    }
    rules.push(MELEE_JOBS.has(job)
        ? attack(id(), 'Attack the nearest enemy', 'nearest')
        : attack(id(), 'Hit the weakest enemy with the best attack', 'lowest_hp'));
    return { version: 1, rules };
}
