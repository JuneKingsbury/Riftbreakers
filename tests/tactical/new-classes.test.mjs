// The four added starting classes (Illusionist, Gravecaller, Alchemist, Warlord) and their
// promotions: their mechanics as battles play them, and the automatic tactics using them.
//   - splashes that reach both sides, and Steady Hands keeping them to one
//   - corpse rites on knocked-out enemies (raise, burst, ward)
//   - lures (Mirror Image), taunts and hiding (Vanish), as enemies see them
//   - orders: speed gauges (Rally, Delay), swapping places, undodgeable commands
//   - knockout and charge triggers, and the new supports
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { gridMap } from '../map-fixtures.mjs';
import { createUnit } from '../../js/tactical/units.js';
import { standZ } from '../../js/tactical/battle-map.js';
import { TacticalBattle } from '../../js/tactical/battle.js';
import { resolveAbility, getEffectiveStat } from '../../js/tactical/abilities.js';
import { ABILITIES, JOB_STATS, jobsOfTier } from '../../js/tactical/data-registry.js';
import { JOB_DATA } from '../../js/content/jobs.js';
import { planEnemyTurn } from '../../js/tactical/enemy-ai.js';
import { planTurn, intentCost, COST_ACTION_MIN } from '../../js/tactical/ai/executor.js';
import { runScript } from '../../js/tactical/ai/script-runtime.js';
import { autoScriptFor } from '../../js/tactical/ai/default-scripts.js';
import { buildUnits } from '../../js/tactical/build-units.js';
import { UNLOCKS, runOptions, newProfile } from '../../js/run/profile.js';
import { STARTING_GEAR } from '../../js/run/data/recruits.js';

const NEW_CLASSES = ['illusionist', 'gravecaller', 'alchemist', 'warlord'];
const map = gridMap(Array.from({ length: 7 }, () => '.'.repeat(14)));

// A unit on the fixture map with exactly these abilities and passives, never dodging by luck.
function mk(name, job, team, x, y, { abilities = ['attack'], reaction = null, support = null, movement = null, ...extra } = {}) {
    const u = createUnit(name, job, team, x, y, { z: standZ(map, x, y) });
    return Object.assign(u, { abilities, reaction, support, movement, eva: 0 }, extra);
}
const knockOut = (u) => { u.hp = 0; u.status.push('unconscious'); u.deathTimer = 3; return u; };
const withRandom = (value, fn) => {
    const orig = Math.random;
    Math.random = () => value;
    try { return fn(); } finally { Math.random = orig; }
};

// ---- The classes ----------------------------------------------------------------------

test('ten starting classes, the four new ones unlocked with renown and dressed when they join', () => {
    const starters = jobsOfTier(1);
    assert.equal(starters.length, 10);
    for (const job of NEW_CLASSES) {
        assert.ok(starters.includes(job), job);
        const unlock = Object.values(UNLOCKS).find(u => u.job === job);
        assert.ok(unlock, `${job} unlock`);
        assert.equal(JOB_DATA[job].promotions.length, 2);
    }
    for (const job of starters) assert.ok(STARTING_GEAR[job], `${job} has starting gear`);
    assert.ok(!runOptions(newProfile()).jobs.includes('warlord'), 'locked at first');
    const profile = { ...newProfile(), unlocked: ['job_warlord', 'job_gravecaller'] };
    assert.ok(runOptions(profile).jobs.includes('warlord') && runOptions(profile).jobs.includes('gravecaller'));
});

test('the Alchemist line has no MP and its flasks cost none', () => {
    for (const job of ['alchemist', 'plaguewright', 'field_surgeon']) {
        assert.equal(JOB_STATS[job].maxMp, 0, job);
        for (const k of Object.keys(JOB_DATA[job].learnable)) {
            const ab = ABILITIES[k];
            assert.equal(ab.mpCost ?? 0, 0, `${k} costs MP`);
            if (ab.slot === 'support') assert.equal(ab.passiveMpCost ?? 0, 0, `${k} drains MP`);
        }
    }
});

// ---- Splashes ---------------------------------------------------------------------------

test('a splash reaches both sides: Healing Draught heals the enemy too, and Acid Flask burns allies', () => {
    const alch = mk('Alch', 'alchemist', 'player', 1, 3, { abilities: ['healing_draught', 'acid_flask'] });
    const friend = mk('Friend', 'novice', 'player', 5, 3, { hp: 10 });
    const foe = mk('Foe', 'goblin', 'enemy', 6, 3, { hp: 10 });
    const battle = new TacticalBattle(map, [alch, friend, foe]);
    battle.applyEnemyAbility(alch, 'healing_draught', 5, 3);
    assert.ok(friend.hp > 10 && foe.hp > 10, 'both healed');

    const before = [friend.hp, foe.hp];
    withRandom(0.5, () => battle.applyEnemyAbility(alch, 'acid_flask', 5, 3));
    assert.ok(friend.hp < before[0] && foe.hp < before[1], 'both burned');
    assert.ok(getEffectiveStat(friend, 'def') < friend.def, 'and both lose DEF');
});

test('Steady Hands keeps a splash on the side it was meant for', () => {
    const alch = mk('Alch', 'field_surgeon', 'player', 1, 3, { abilities: ['healing_draught', 'acid_flask'], support: 'steady_hands' });
    const friend = mk('Friend', 'novice', 'player', 5, 3, { hp: 10 });
    const foe = mk('Foe', 'goblin', 'enemy', 6, 3, { hp: 10 });
    const battle = new TacticalBattle(map, [alch, friend, foe]);
    battle.applyEnemyAbility(alch, 'healing_draught', 5, 3);
    assert.ok(friend.hp > 10);
    assert.equal(foe.hp, 10, 'the heal skips the enemy');
    const hp = friend.hp;
    withRandom(0.5, () => battle.applyEnemyAbility(alch, 'acid_flask', 5, 3));
    assert.equal(friend.hp, hp, 'the acid skips the ally');
    assert.ok(foe.hp < 10);
});

test('the automatic Alchemist heals the group but never throws acid into its own side', () => {
    const alch = mk('Alch', 'alchemist', 'player', 1, 3, { abilities: ['attack', 'healing_draught', 'acid_flask'], mp: 0 });
    const hurt = mk('Hurt', 'novice', 'player', 3, 3, { hp: 8 });
    const foe = mk('Foe', 'goblin', 'enemy', 4, 3);
    const script = autoScriptFor('alchemist', alch.abilities);
    const units = [alch, hurt, foe];

    const healTurn = runScript(script, alch, units, map);
    assert.equal(healTurn.act.ability, 'healing_draught');

    hurt.hp = hurt.maxHp;
    const turn = runScript(script, alch, units, map);
    if (turn.act.ability === 'acid_flask') {
        const cx = turn.act.x, cy = turn.act.y;
        assert.ok(Math.abs(cx - hurt.x) + Math.abs(cy - hurt.y) > 1, 'no ally inside the splash');
    }
});

// ---- Corpse rites -----------------------------------------------------------------------

test('Raise Dead turns a knocked-out enemy into a skeleton for the caster, using up the body', () => {
    const gc = mk('Grave', 'gravecaller', 'player', 1, 3, { abilities: ['raise_dead'] });
    const body = knockOut(mk('Body', 'goblin', 'enemy', 3, 3));
    const other = mk('Other', 'goblin', 'enemy', 10, 3);
    const battle = new TacticalBattle(map, [gc, body, other]);
    battle.applyEnemyAbility(gc, 'raise_dead', 3, 3);
    gc._charging.ct = gc._charging.needed;
    battle.checkAndFireCharges();
    assert.ok(body.status.includes('dead'), 'the body is gone for good');
    const skeleton = battle.units.find(u => u.job === 'skeleton');
    assert.ok(skeleton, 'a skeleton rose');
    assert.equal(skeleton.team, 'player');
    assert.deepEqual([skeleton.x, skeleton.y], [3, 3]);
    assert.equal(skeleton.summonerId, gc.id);
});

test('a corpse rite with no body there fizzles, and does nothing', () => {
    const gc = mk('Grave', 'gravecaller', 'player', 1, 3, { abilities: ['corpse_burst'] });
    const foe = mk('Foe', 'goblin', 'enemy', 3, 3);
    const battle = new TacticalBattle(map, [gc, foe]);
    const hp = foe.hp;
    battle.applyEnemyAbility(gc, 'corpse_burst', 3, 3);
    assert.equal(foe.hp, hp, 'a standing enemy is not a body');
    assert.equal(battle.units.length, 2);
    assert.match(battle.log[0], /fizzles/);
});

test('Corpse Burst hits the enemies around the body and spares the caster\'s side', () => {
    const gc = mk('Grave', 'gravecaller', 'player', 1, 3, { abilities: ['corpse_burst'] });
    const body = knockOut(mk('Body', 'goblin', 'enemy', 5, 3));
    const nearFoe = mk('Near', 'goblin', 'enemy', 6, 3);
    const farFoe = mk('Far', 'goblin', 'enemy', 10, 3);
    const friend = mk('Friend', 'novice', 'player', 5, 4);
    const battle = new TacticalBattle(map, [gc, body, nearFoe, farFoe, friend]);
    const hp = [nearFoe.hp, farFoe.hp, friend.hp];
    withRandom(0.5, () => battle.applyEnemyAbility(gc, 'corpse_burst', 5, 3));
    assert.ok(nearFoe.hp < hp[0]);
    assert.equal(farFoe.hp, hp[1]);
    assert.equal(friend.hp, hp[2]);
    assert.ok(body.status.includes('dead'));
});

test('Bone Ward shields the allies around a body', () => {
    const gw = mk('Warden', 'gravewarden', 'player', 1, 3, { abilities: ['bone_ward'] });
    const body = knockOut(mk('Body', 'goblin', 'enemy', 4, 3));
    const friend = mk('Friend', 'novice', 'player', 4, 4);
    const battle = new TacticalBattle(map, [gw, body, friend]);
    battle.applyEnemyAbility(gw, 'bone_ward', 4, 3);
    assert.ok(friend.status.includes('protect'));
});

test('the automatic Gravecaller raises a fallen enemy in reach', () => {
    const gc = mk('Grave', 'gravecaller', 'player', 1, 3, { abilities: ['attack', 'life_drain', 'raise_dead'] });
    const body = knockOut(mk('Body', 'goblin', 'enemy', 3, 3));
    const foe = mk('Foe', 'goblin', 'enemy', 8, 3);
    const turn = runScript(autoScriptFor('gravecaller', gc.abilities), gc, [gc, body, foe], map);
    assert.equal(turn.act.ability, 'raise_dead');
    assert.equal(turn.act.targetId, body.id);
});

// ---- Lures, taunts and hiding -----------------------------------------------------------

test('enemies would rather strike a Mirror Image than the real Illusionist, and the copy never acts', () => {
    const ill = mk('Ill', 'illusionist', 'player', 4, 3, { abilities: ['mirror_image'] });
    const foe = mk('Foe', 'goblin', 'enemy', 6, 3, { abilities: ['attack'] });
    const battle = new TacticalBattle(map, [ill, foe]);
    battle.applyEnemyAbility(ill, 'mirror_image', 5, 3);
    const copy = battle.units.find(u => u.job === 'decoy');
    assert.ok(copy, 'a copy appeared');
    const plan = planEnemyTurn(foe, battle);
    assert.equal(plan.act.targetId, copy.id);
    assert.deepEqual(planTurn(copy, battle).act, { kind: 'wait' });
});

test('a taunted enemy goes after its taunter', () => {
    const lord = mk('Lord', 'warlord', 'player', 3, 1, { abilities: ['taunt'] });
    const mage = mk('Mage', 'evoker', 'player', 6, 4, { hp: 5 });
    const foe = mk('Foe', 'goblin', 'enemy', 6, 3, { abilities: ['attack'] });
    const battle = new TacticalBattle(map, [lord, mage, foe]);
    assert.equal(planEnemyTurn(foe, battle).act.targetId, mage.id, 'goes for the weak mage first');
    withRandom(0.99, () => battle.applyEnemyAbility(lord, 'taunt', 5, 3));
    assert.ok(foe.status.includes('taunted'), 'orders can\'t be dodged');
    assert.equal(planEnemyTurn(foe, battle).act.targetId ?? null, planEnemyTurn(foe, battle).act.kind === 'ability' ? lord.id : null);
    assert.notEqual(planEnemyTurn(foe, battle).act.targetId, mage.id);
});

test('a veiled unit makes the next attack miss, physical or magic, then the veil is gone', () => {
    const ill = mk('Ill', 'illusionist', 'player', 1, 3, { abilities: ['vanish'] });
    const pal = mk('Pal', 'novice', 'player', 2, 3);
    const foe = mk('Foe', 'shadow_mage', 'enemy', 4, 3, { mp: 999 });
    const battle = new TacticalBattle(map, [ill, pal, foe]);
    battle.applyEnemyAbility(ill, 'vanish', pal.x, pal.y);
    assert.ok(pal.status.includes('slipped'), 'Vanish veils');
    const hp = pal.hp;
    const first = withRandom(0.5, () => resolveAbility(foe, pal, 'rune_arrow', map));
    assert.ok(first.missed && pal.hp === hp, 'the spell misses');
    assert.ok(!pal.status.includes('slipped'));
    const second = withRandom(0.5, () => resolveAbility(foe, pal, 'rune_arrow', map));
    assert.ok(!second.missed && pal.hp < hp, 'the next one lands');
});

test('a saved script naming a merged status or the retired "turn to face" action still loads', async () => {
    const { sanitizeScript } = await import('../../js/tactical/ai/script-validate.js');
    const old = { version: 1, rules: [
        { id: 'r1', when: { test: 'always', params: {} }, then: { do: 'pivot', facing: 'toward_target' } },
        { id: 'r2', when: { test: 'target_lacks_status', params: { status: 'shell' } },
          then: { do: 'ability', ability: 'best_support', target: { side: 'ally', pick: 'nearest', filters: [{ kind: 'status', status: 'hidden', has: false }] } } },
    ] };
    const clean = sanitizeScript(old);
    assert.ok(clean, 'not thrown out');
    assert.deepEqual(clean.rules.map(r => r.id), ['r2']);
    assert.equal(clean.rules[0].when.params.status, 'protect');
    assert.equal(clean.rules[0].then.target.filters[0].status, 'slipped');
});

// ---- Orders -----------------------------------------------------------------------------

test('Rally speeds an ally\'s gauge, Pinning Strike hurts, slows and sets an enemy\'s back, and Reposition swaps places', () => {
    const lord = mk('Lord', 'warlord', 'player', 1, 3, { abilities: ['rally', 'reposition'] });
    const tac = mk('Tac', 'tactician', 'player', 2, 1, { abilities: ['delay'] });
    const ally = mk('Ally', 'novice', 'player', 3, 3, { ct: 10 });
    const foe = mk('Foe', 'goblin', 'enemy', 6, 3, { ct: 30, eva: 0, hp: 500, maxHp: 500 });
    const battle = new TacticalBattle(map, [lord, tac, ally, foe]);
    battle.applyEnemyAbility(lord, 'rally', 3, 3);
    assert.equal(ally.ct, 55);
    withRandom(0.5, () => battle.applyEnemyAbility(tac, 'delay', 6, 3));
    assert.ok(foe.hp < 500, 'Pinning Strike deals damage');
    assert.ok(foe.status.includes('slow'), 'and slows');
    assert.equal(foe.ct, 0, 'a gauge never goes below empty');
    // A miss moves no gauge.
    const dodger = mk('Dodger', 'goblin', 'enemy', 6, 5, { ct: 80, eva: 100, hp: 500, maxHp: 500 });
    battle.units.push(dodger);
    withRandom(0.5, () => battle.applyEnemyAbility(tac, 'delay', 6, 5));
    if (dodger.hp === 500) assert.equal(dodger.ct, 80, 'missed: its turn comes when it would have');
    battle.applyEnemyAbility(lord, 'reposition', 3, 3);
    assert.deepEqual([lord.x, ally.x], [3, 1]);
});

test('orders cost the commander less of their gauge than a strike does', () => {
    const lord = mk('Lord', 'warlord', 'player', 1, 3, { abilities: ['attack', 'rally', 'cleave'] });
    const cost = (ability) => intentCost(lord, { act: { kind: 'ability', ability } });
    assert.equal(cost('rally'), 40, 'an order costs its own actionCost, at least 40');
    assert.equal(cost('cleave'), COST_ACTION_MIN, 'a strike still costs the full action');
    assert.ok(cost('rally') + ABILITIES.rally.ctGain > 0 && ABILITIES.rally.ctGain > cost('rally'),
        'rallying gives the ally more gauge than it costs the commander');
});

test('the automatic Warlord rallies an ally once the fight is near', () => {
    const lord = mk('Lord', 'warlord', 'player', 1, 3, { abilities: ['attack', 'rally'] });
    const ally = mk('Ally', 'novice', 'player', 2, 3);
    const foe = mk('Foe', 'goblin', 'enemy', 6, 3);
    const turn = runScript(autoScriptFor('warlord', lord.abilities), lord, [lord, ally, foe], map);
    assert.equal(turn.act.ability, 'rally');
    assert.equal(turn.act.targetId, ally.id);
});

// ---- Triggers ---------------------------------------------------------------------------

test('Lingering Spite bursts at adjacent enemies when the Gravecaller is knocked out', () => {
    const gc = mk('Grave', 'gravecaller', 'player', 3, 3, { reaction: 'lingering_spite', hp: 1 });
    const foe = mk('Foe', 'orc_captain', 'enemy', 4, 3, { atk: 60 });
    const battle = new TacticalBattle(map, [gc, foe]);
    const hp = foe.hp;
    withRandom(0.5, () => battle.applyEnemyAbility(foe, 'attack', 3, 3));
    assert.ok(gc.status.includes('unconscious'));
    assert.ok(foe.hp < hp, 'the spite burst hit back');
});

test('Phylactery brings the Lich back once, and only once', () => {
    const lich = mk('Lich', 'lich', 'player', 3, 3, { reaction: 'phylactery', hp: 1 });
    const foe = mk('Foe', 'orc_captain', 'enemy', 4, 3, { atk: 60 });
    const battle = new TacticalBattle(map, [lich, foe]);
    withRandom(0.5, () => battle.applyEnemyAbility(foe, 'attack', 3, 3));
    assert.ok(!lich.status.includes('unconscious') && lich.hp === Math.round(lich.maxHp * 0.3));
    withRandom(0.5, () => battle.applyEnemyAbility(foe, 'attack', 3, 3));
    assert.ok(lich.status.includes('unconscious'), 'the second fall sticks');
});

test('Soul Harvest refills MP when anyone falls; Death Ward can save an adjacent ally from a knockout', () => {
    const gc = mk('Grave', 'gravewarden', 'player', 1, 3, { support: 'soul_harvest', reaction: 'death_ward', mp: 0 });
    const ally = mk('Ally', 'novice', 'player', 2, 3, { hp: 1 });
    const foe = mk('Foe', 'orc_captain', 'enemy', 3, 3, { atk: 60 });
    const battle = new TacticalBattle(map, [gc, ally, foe]);
    withRandom(0.1, () => battle.applyEnemyAbility(foe, 'attack', 2, 3));
    assert.equal(gc.mp, 8, 'Soul Harvest');
    assert.equal(ally.hp, 1);
    assert.ok(!ally.status.includes('unconscious'), 'Death Ward held them up');
});

test('Hold the Line strikes back for an adjacent ally; Triage patches up one left badly hurt', () => {
    const lord = mk('Lord', 'warlord', 'player', 4, 2, { reaction: 'hold_the_line' });
    const surgeon = mk('Surgeon', 'field_surgeon', 'player', 4, 4, { reaction: 'triage', mp: 0 });
    const ally = mk('Ally', 'novice', 'player', 4, 3, { hp: 30, maxHp: 40 });
    const foe = mk('Foe', 'goblin', 'enemy', 5, 3, { atk: 14 });
    const battle = new TacticalBattle(map, [lord, surgeon, ally, foe]);
    const foeHp = foe.hp;
    withRandom(0.1, () => battle.applyEnemyAbility(foe, 'attack', 4, 3));
    assert.ok(foe.hp < foeHp, 'Hold the Line counterattacked');
    // Triage: an ally left below 35% gets patched up at once.
    lord.reaction = null;
    ally.hp = 27;   // the hit leaves them below 35%, still standing
    withRandom(0.1, () => battle.applyEnemyAbility(foe, 'attack', 4, 3));
    assert.ok(surgeon._reactionsUsed?.triage, 'Triage fired');
    assert.ok(ally.hp > 0 && !ally.status.includes('unconscious'));
});

test('Reflex Tonic heals once below 30% HP', () => {
    const alch = mk('Alch', 'alchemist', 'player', 3, 3, { reaction: 'reflex_tonic', mp: 0, hp: 20 });
    const foe = mk('Foe', 'goblin', 'enemy', 4, 3, { atk: 8 });   // leaves it hurt, not knocked out
    const battle = new TacticalBattle(map, [alch, foe]);
    withRandom(0.5, () => battle.applyEnemyAbility(foe, 'attack', 3, 3));
    assert.ok(alch._reactionsUsed?.reflex_tonic, 'drank');
    assert.ok(alch.hp > alch.maxHp * 0.3, 'and is back above the line');
    const hp = alch.hp;
    alch.hp = 5;
    withRandom(0.5, () => battle.applyEnemyAbility(foe, 'attack', 3, 3));
    assert.ok(alch.hp < 5 || alch.status.includes('unconscious'), 'only once per battle');
    assert.ok(hp > 5);
});

test('Read the Battle disrupts an enemy who starts charging a spell nearby', () => {
    const tac = mk('Tac', 'tactician', 'player', 2, 3, { reaction: 'read_the_battle' });
    const mage = mk('Mage', 'evoker', 'enemy', 5, 3, { abilities: ['fire'] });
    const battle = new TacticalBattle(map, [tac, mage]);
    withRandom(0.1, () => battle.applyEnemyAbility(mage, 'fire', 2, 3));
    assert.ok(mage._charging.needed > battle._chargeTime(mage, ABILITIES.fire), 'the charge takes longer');
});

test('Shattered Image slows whoever breaks a copy', () => {
    const oracle = mk('Oracle', 'mirage_oracle', 'player', 2, 3, { abilities: ['mirror_image'], reaction: 'shattered_image' });
    const foe = mk('Foe', 'orc_captain', 'enemy', 4, 3, { atk: 60 });
    const battle = new TacticalBattle(map, [oracle, foe]);
    battle.applyEnemyAbility(oracle, 'mirror_image', 3, 3);
    withRandom(0.5, () => battle.applyEnemyAbility(foe, 'attack', 3, 3));
    assert.ok(foe.status.includes('slow'));
});

test('Shattered Image ignores a Stitched Poppet dummy: it isn\'t a mirror copy', () => {
    // GIVEN: an Oracle with Shattered Image who has stitched a dummy, beside a hard-hitting enemy
    const oracle = mk('Oracle', 'mirage_oracle', 'player', 2, 3, { abilities: ['stitch_dummy'], reaction: 'shattered_image', mp: 99, maxMp: 99 });
    const foe = mk('Foe', 'orc_captain', 'enemy', 4, 3, { atk: 200 });
    const battle = new TacticalBattle(map, [oracle, foe]);
    battle.applyEnemyAbility(oracle, 'stitch_dummy', 3, 3);
    const dummy = battle.units.find(u => u.job === 'stitched_dummy');

    // WHEN: the enemy breaks it
    withRandom(0.5, () => battle.applyEnemyAbility(foe, 'attack', 3, 3));

    // THEN: the dummy is gone, and the enemy wasn't slowed
    assert.ok(dummy.status.includes('dead'), 'broken');
    assert.ok(!foe.status.includes('slow'));
});

// ---- Supports and damage modifiers ------------------------------------------------------

test('Field Command gives the whole party a head start, and the best of several counts once', () => {
    const party = ['warlord', 'tactician', 'evoker'].map((job, i) => ({
        name: `M${i}`, job, team: 'player', level: 6, learned: [], ranks: {}, appearance: {},
        loadout: { support: job === 'warlord' ? 'field_command' : job === 'tactician' ? 'initiative' : null },
    }));
    party[0].learned = ['cleave', 'rally', 'field_command'];
    party[1] = { ...party[1], job: 'tactician', origin: 'warlord', learned: ['cleave', 'rally', 'field_command', 'seize_the_moment', 'delay', 'initiative'] };
    const units = buildUnits({ party, encounter: { roster: [{ job: 'goblin', name: 'G', ct: 0 }] } },
        [{ x: 1, y: 1 }, { x: 1, y: 2 }, { x: 1, y: 3 }], [{ x: 10, y: 3 }]);
    const players = units.filter(u => u.team === 'player');
    assert.ok(players.every(u => u.ct === 30), JSON.stringify(players.map(u => [u.support, u.ct])));
    assert.equal(units.find(u => u.team === 'enemy').ct, 0);
});

test('Nightmare hits a sleeper twice as hard; Necrotic Power drains more', () => {
    const dw = mk('Dream', 'dreamweaver', 'player', 1, 3);
    const awake = mk('Awake', 'orc_captain', 'enemy', 3, 3, { hp: 999, maxHp: 999 });
    const asleep = mk('Asleep', 'orc_captain', 'enemy', 3, 4, { hp: 999, maxHp: 999 });
    asleep.status.push('sleep');
    const a = withRandom(0.5, () => resolveAbility(dw, awake, 'nightmare', map)).damage;
    const b = withRandom(0.5, () => resolveAbility(dw, asleep, 'nightmare', map)).damage;
    assert.ok(Math.abs(b - 2 * a) <= 1, `${a} vs ${b}`);

    const plain = mk('Plain', 'lich', 'player', 1, 3, { hp: 1 });
    const strong = mk('Strong', 'lich', 'player', 1, 4, { hp: 1, support: 'necrotic_power' });
    const target = () => mk('T', 'orc_captain', 'enemy', 3, 3, { hp: 999, maxHp: 999 });
    const d1 = withRandom(0.5, () => resolveAbility(plain, target(), 'wither', map)).drained;
    const d2 = withRandom(0.5, () => resolveAbility(strong, target(), 'wither', map)).drained;
    assert.ok(d2 > d1, `${d1} vs ${d2}`);
});

// ---- Whole battles ----------------------------------------------------------------------

test('parties of the new classes and their promotions play whole battles to the end, using their new skills', async () => {
    const { MAP_DATA } = await import('../../js/tactical/data/maps/index.js');
    const { loadMapData } = await import('../../js/tactical/battle-map.js');
    const { runRealtimeBattle } = await import('../../js/tactical/realtime.js');
    const { createMember } = await import('../../js/run/data/recruits.js');
    const { Rng } = await import('../../js/run/rng.js');
    const { learnAbility, promote } = await import('../../js/tactical/loadout.js');
    const { ENCOUNTERS, buildEncounter } = await import('../../js/run/data/encounters.js');

    const used = new Set();
    const lines = [['illusionist', 'gravecaller', 'alchemist', 'warlord', 'warden', 'evoker'], [0, 1]];
    let battles = 0;
    MAP_DATA.forEach((mapDef, i) => {
        const promo = lines[1][i % 2];
        const rng = new Rng(100 + i);
        const party = [];
        for (const job of lines[0]) {
            const m = createMember(rng, job, party.map(p => p.name), { level: 7 });
            promote(m, JOB_DATA[job].promotions[promo]);
            m.sp = 99;   // enough to learn both kits
            for (let pass = 0; pass < 3; pass++) for (const j of [m.origin, m.job]) for (const k of Object.keys(JOB_DATA[j].learnable)) learnAbility(m, k);
            party.push(m);
        }
        const encounter = buildEncounter(ENCOUNTERS.crystal_caves.elite[0], 'elite', 2, party.length, false, 'crystal_caves');
        const map = loadMapData(mapDef);
        const battle = new TacticalBattle(map, buildUnits({ party, encounter }, map.playerSpawns, map.enemySpawns));
        const orig = battle.applyEnemyAbility.bind(battle);
        battle.applyEnemyAbility = (u, key, ...rest) => { if (u.team === 'player') used.add(key.split('@')[0]); return orig(u, key, ...rest); };
        const rt = runRealtimeBattle(battle, {});
        assert.ok(rt.over, `${mapDef.id}: the battle ended`);
        battles++;
    });
    const newSkills = NEW_CLASSES.flatMap(j => [j, ...JOB_DATA[j].promotions])
        .flatMap(j => Object.keys(JOB_DATA[j].learnable)).filter(k => (ABILITIES[k].slot ?? 'action') === 'action');
    const usedNew = newSkills.filter(k => used.has(k));
    console.log(`${battles} battles; new action skills used: ${usedNew.length}/${newSkills.length}; unused: ${newSkills.filter(k => !used.has(k)).join(', ')}`);
    // Some are situational by design (Panacea Mist needs afflicted allies, Bone Ward a body beside one).
    assert.ok(usedNew.length >= newSkills.length * 0.6, 'most of the new skills see use');
});

test('Hall of Mirrors makes two copies, and the automatic Illusionist only makes more once they are gone', () => {
    const oracle = mk('Oracle', 'mirage_oracle', 'player', 4, 3, { abilities: ['attack', 'phantasm', 'hall_of_mirrors'] });
    const foe = mk('Foe', 'goblin', 'enemy', 8, 3);
    const battle = new TacticalBattle(map, [oracle, foe]);
    battle.applyEnemyAbility(oracle, 'hall_of_mirrors', 5, 3);
    const copies = battle.units.filter(u => u.job === 'decoy');
    assert.equal(copies.length, 2);
    assert.ok(copies.every(c => c.summonerId === oracle.id && c.team === 'player'));
    assert.notDeepEqual([copies[0].x, copies[0].y], [copies[1].x, copies[1].y]);

    const script = autoScriptFor('mirage_oracle', oracle.abilities);
    assert.notEqual(runScript(script, oracle, battle.livingUnits, map).act.ability, 'hall_of_mirrors', 'copies still standing');
    for (const c of copies) { c.hp = 0; c.status.push('dead'); }
    assert.equal(runScript(script, oracle, battle.livingUnits, map).act.ability, 'hall_of_mirrors', 'both gone: make more');
});

test('a Beastcaller has one wolf out at a time, and can call another once it falls', async () => {
    const { summonCapped } = await import('../../js/tactical/abilities.js');
    const { canUse } = await import('../../js/tactical/ai/queries.js');
    const caller = mk('Bea', 'beastcaller', 'player', 2, 3, { abilities: ['attack', 'call_wolf'], mp: 999, maxMp: 999 });
    const foe = mk('Gob', 'goblin', 'enemy', 12, 3);
    const battle = new TacticalBattle(map, [caller, foe]);
    assert.ok(canUse(caller, 'call_wolf'));
    battle._resolveSummon(caller, ABILITIES.call_wolf, 3, 3, null, 'call_wolf');
    const wolf = battle.units.find(u => u.job === 'summoned_wolf');
    assert.ok(wolf, 'a wolf answers');
    assert.ok(summonCapped(caller, 'call_wolf') && !canUse(caller, 'call_wolf'), 'no second wolf while the first stands');
    knockOut(wolf);
    assert.ok(canUse(caller, 'call_wolf'), 'once it falls, another can be called');
    assert.equal(ABILITIES.call_wolf.summonLimit, 1);
    assert.equal(wolf.spd, JOB_STATS.summoned_wolf.spd - 6, 'Call Wolf slows its wolf');
    assert.equal(wolf.maxHp, JOB_STATS.summoned_wolf.maxHp, 'its other stats are a summoned wolf\'s');
    assert.ok(ABILITIES.call_wolf.mpCost >= 24);
});

test('a summon cap counts each skill on its own, whatever it calls; a skill\'s ranks are one skill', async () => {
    const { summonCapped } = await import('../../js/tactical/abilities.js');
    // GIVEN: an Oracle whose two copy skills both have a cap of two, and a Beastcaller with a
    // Call of the Pack wolf already out
    const capped = (key) => ({ ...ABILITIES[key], summonLimit: 2 });
    const saved = { mi: ABILITIES.mirror_image, hm: ABILITIES.hall_of_mirrors, mi2: ABILITIES['mirror_image@2'] };
    ABILITIES.mirror_image = capped('mirror_image');
    ABILITIES.hall_of_mirrors = capped('hall_of_mirrors');
    if (saved.mi2) ABILITIES['mirror_image@2'] = { ...saved.mi2, summonLimit: 2 };
    try {
        const oracle = mk('Ora', 'mirage_oracle', 'player', 2, 3, { mp: 999, maxMp: 999 });
        const caller = mk('Bea', 'beastcaller', 'player', 2, 1, { mp: 999, maxMp: 999 });
        const battle = new TacticalBattle(map, [oracle, caller, mk('Gob', 'goblin', 'enemy', 12, 3)]);

        // WHEN: Hall of Mirrors makes its two copies
        battle._resolveSummon(oracle, ABILITIES.hall_of_mirrors, 4, 3, null, 'hall_of_mirrors');

        // THEN: Hall of Mirrors is capped, but Mirror Image's own count is still empty
        assert.equal(battle.units.filter(u => u.job === 'decoy').length, 2);
        assert.ok(summonCapped(oracle, 'hall_of_mirrors'));
        assert.ok(!summonCapped(oracle, 'mirror_image'), 'separate from Hall of Mirrors');

        // ...and two Mirror Images, one cast at rank II, fill Mirror Image's cap together
        battle._resolveSummon(oracle, ABILITIES.mirror_image, 2, 5, null, 'mirror_image');
        assert.ok(!summonCapped(oracle, 'mirror_image'));
        battle._resolveSummon(oracle, ABILITIES['mirror_image@2'] ?? ABILITIES.mirror_image, 2, 6, null, 'mirror_image@2');
        assert.ok(summonCapped(oracle, 'mirror_image') && summonCapped(oracle, 'mirror_image@2'), 'ranks share a count');

        // AND: Call of the Pack's wolf doesn't stop Call Wolf
        battle._resolveSummon(caller, { summonJob: 'summoned_wolf', summonName: 'Wolf' }, 3, 1, null, 'call_of_the_pack');
        assert.ok(!summonCapped(caller, 'call_wolf'));
    } finally {
        ABILITIES.mirror_image = saved.mi;
        ABILITIES.hall_of_mirrors = saved.hm;
        if (saved.mi2) ABILITIES['mirror_image@2'] = saved.mi2;
    }
});

// ---- Summon caps (summonLimit, counted per skill) ----

test('summon caps: one Mirror Image, two Hall of Mirrors copies, two wisps, two thorn beasts', () => {
    // These are design numbers: a change here is a deliberate rebalance.
    const caps = { mirror_image: 1, hall_of_mirrors: 2, raise_dead: 1, mass_raise: 2, call_wisp: 2, call_thorn_beast: 2, call_wolf: 1, stitch_dummy: 1 };
    for (const [k, n] of Object.entries(caps)) {
        for (const r of [k, `${k}@2`, `${k}@3`]) if (ABILITIES[r]) assert.equal(ABILITIES[r].summonLimit, n, r);
    }
});

test('a multi-summon only fills the room left: Hall of Mirrors with one copy out adds just one more', async () => {
    const { summonCapped } = await import('../../js/tactical/abilities.js');
    const oracle = mk('Ora', 'mirage_oracle', 'player', 2, 3, { abilities: ['hall_of_mirrors'], mp: 999, maxMp: 999 });
    const battle = new TacticalBattle(map, [oracle, mk('Gob', 'goblin', 'enemy', 12, 3)]);
    battle.applyEnemyAbility(oracle, 'hall_of_mirrors', 4, 3);
    const copies = () => battle.units.filter(u => u.job === 'decoy' && u.hp > 0);
    assert.equal(copies().length, 2);
    assert.ok(summonCapped(oracle, 'hall_of_mirrors'));
    knockOut(copies()[0]);
    assert.ok(!summonCapped(oracle, 'hall_of_mirrors'));
    battle.applyEnemyAbility(oracle, 'hall_of_mirrors', 4, 5);
    assert.equal(copies().length, 2, 'one more, not two');
});

test('corpse raises are capped too: one Raise Dead skeleton, and Mass Raise raises only what fits', async () => {
    const { summonCapped } = await import('../../js/tactical/abilities.js');
    const { canUse } = await import('../../js/tactical/ai/queries.js');
    // GIVEN: a Gravewarden with both raises, and five fallen enemies in a row
    const gw = mk('Grave', 'gravewarden', 'player', 1, 3, { abilities: ['raise_dead', 'mass_raise'], mp: 999, maxMp: 999 });
    const bodies = [3, 4, 6, 7, 9].map(x => Object.assign(mk(`B${x}`, 'goblin', 'enemy', x, 3), { hp: 0, status: ['unconscious'] }));
    const battle = new TacticalBattle(map, [gw, ...bodies, mk('Gob', 'goblin', 'enemy', 12, 3)]);
    const raisedBy = (key) => (gw.summoned?.[key] ?? []).filter(u => u.hp > 0);
    const lying = () => bodies.filter(b => b.status.includes('unconscious')).length;

    // WHEN: Raise Dead raises one
    battle._resolveCorpse(gw, 'raise_dead', 9, 3, 0);
    // THEN: it can't raise a second while that one stands
    assert.equal(raisedBy('raise_dead').length, 1);
    assert.ok(summonCapped(gw, 'raise_dead') && !canUse(gw, 'raise_dead'));

    // WHEN: Mass Raise goes off over two bodies
    battle._resolveCorpse(gw, 'mass_raise', 3, 3, 0);
    // THEN: both rise, which fills its own cap of two (Raise Dead's skeleton doesn't count)
    assert.equal(raisedBy('mass_raise').length, 2);
    assert.ok(summonCapped(gw, 'mass_raise'));

    // WHEN: one of them falls, and Mass Raise goes off over two more bodies
    knockOut(raisedBy('mass_raise')[0]);
    battle._resolveCorpse(gw, 'mass_raise', 6, 3, 0);
    // THEN: only one rises, and the other body is left for later
    assert.equal(raisedBy('mass_raise').length, 2);
    assert.equal(lying(), 1);
});


// ---- The Tactician's rework: pin the enemy down, then punish it ----

test('the Tactician strikes from its first turn: Exploit Opening is known from the start, in both builds', () => {
    assert.equal(Object.keys(JOB_DATA.tactician.learnable)[0], 'exploit_opening');
    for (const b of JOB_DATA.tactician.builds) assert.ok(b.steps.some(s => s.startsWith('exploit_opening')), b.key);
});

test('Exploit Opening hits a slowed enemy 50% harder', () => {
    const tac = mk('Tac', 'tactician', 'player', 2, 3, { abilities: ['exploit_opening'] });
    const hit = (slowed) => {
        const foe = mk('Foe', 'goblin', 'enemy', 3, 3, { eva: 0, hp: 999, maxHp: 999 });
        if (slowed) foe.status.push('slow');
        return withRandom(0.5, () => resolveAbility(tac, foe, 'exploit_opening', map)).damage;
    };
    assert.ok(Math.abs(hit(true) / hit(false) - 1.5) < 0.05, `${hit(true)} vs ${hit(false)}`);
});

test('Seize the Moment speeds the ally and everyone next to them, and costs only an order\'s gauge', () => {
    const tac = mk('Tac', 'tactician', 'player', 1, 3, { abilities: ['seize_the_moment'], mp: 99, maxMp: 99 });
    const a = mk('A', 'novice', 'player', 3, 3, { ct: 0 });
    const b = mk('B', 'novice', 'player', 3, 4, { ct: 0 });
    const far = mk('Far', 'novice', 'player', 6, 1, { ct: 0 });
    const battle = new TacticalBattle(map, [tac, a, b, far, mk('Foe', 'goblin', 'enemy', 10, 3)]);
    battle.applyEnemyAbility(tac, 'seize_the_moment', 3, 3);
    assert.deepEqual([a.ct, b.ct, far.ct], [35, 35, 0]);
    assert.equal(intentCost(tac, { act: { kind: 'ability', ability: 'seize_the_moment' } }), 40);
});

test('Read the Battle sets back a spell being charged nearby and slows the caster', () => {
    const tac = mk('Tac', 'tactician', 'player', 2, 3, { reaction: 'read_the_battle' });
    const mage = mk('Mage', 'shadow_mage', 'enemy', 6, 3, { mp: 99, maxMp: 99 });
    const battle = new TacticalBattle(map, [tac, mage]);
    withRandom(0.1, () => battle.applyEnemyAbility(mage, 'shadow_bolt', 2, 3));
    assert.ok(mage._charging.needed > ABILITIES.shadow_bolt.chargeTime, 'the charge is set back');
    assert.ok(mage.status.includes('slow'), 'and the caster is slowed');
});
