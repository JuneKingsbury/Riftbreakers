// One roguelike run: the act map, the party, gold, items and relics, and the
// interaction pending at the current node. Plain data apart from the Rng, so the
// whole run serializes to JSON and resumes exactly.
//
// Node flow (driven by RunMapScene):
//   enterNode(id)            Move to a reachable node; sets `pending` for that node type
//   ...node actions...       startBattle/completeBattle, shop buy/sell, chooseEvent, rest, ...
//   leaveNode()              Done with the node (after a boss: next act or victory)
//
// pending kinds:
//   battle   { encounter }                      Waiting for the fight
//
// HP: the party is fully healed after every won battle. Damage from events (member.hp
// below max) lasts until then, so the party starts the next fight wounded.
//   reward   { gold, xp, levelUps, items, relics, relicPick, boss, claimed... } After a won battle
//   shop     { stock: [{ key, price, sold }], relic }
//   event    { eventId, resolved, result }
//   rest     { used }
//   treasure { gold, relic, claimed }
//   recruit  { candidates, done }
//   relicChoice { relics }                      Heirloom pick at the start of a run
import { Rng, randomSeed } from './rng.js';
import { generateActMap, reachableIds } from './map-gen.js';
import { STANCES } from '../tactical/ai/default-scripts.js';
import { rollEncounter, realmEncounters, battleRewards, ACT_COUNT, EASY_FIGHTS } from './data/encounters.js';
import { RELICS, relicStatMods, relicMult, relicsWith } from './data/relics.js';
import { eventsFor, EVENTS } from './data/events.js';
import { rollRealms, REALMS, ACT_REALMS, appearsIn, pickRealmMap } from './data/realms.js';
import { createMember, recruitCandidates } from './data/recruits.js';
import { autoAllocate, plannedPromotion } from './skill-plans.js';
import { buildAllocate, buildPromotion, sanitizeBuild, findBuild } from './builds.js';
import { battleScore } from './score.js';
import { notifySaved } from './save-events.js';
import { runOptions, BASE_JOBS, CHALLENGES } from './profile.js';
import { EQUIPMENT, EQUIP_FIELDS, equipmentStatBonuses, itemPrice, itemRarity, itemName, enchantedKey, enchantLevel, baseItemKey } from '../tactical/data/equipment.js';
import { ITEM_RARITIES } from '../content/vocab.js';
import { JOB_STATS, ABILITIES, allowedEquipTypes, jobsOfTier } from '../tactical/data-registry.js';
import { sanitizeLoadout, learnAbility, upgradeAbility, canPromote, promote, promotionOptions, addXp, levelStatMods } from '../tactical/loadout.js';
import { rollAffixes } from './data/affixes.js';
import { encodeRunCode } from './run-code.js';
import {
    sanitizePressure, pressureFromTier, pressureHeat, enemyMods, extraAlly, extraAffixes, shopTax, goldMult,
    rewardChoicePenalty, recruitStops,
} from './pressure.js';

export const SAVE_KEY = 'riftbreak.run.v1';
export const SAVE_VERSION = 4;
export const MAX_PARTY = 6;
// Found items (loot, shops, events) are very rarely already enchanted: the chance an item is
// +1 or +2. Elite and boss rewards double both.
export const FOUND_ENCHANT_CHANCE = { plus1: 0.03, plus2: 0.005 };
export const ELITE_ENCHANT_MULT = 2;
// Extra skill points the starting party begins with, so each member opens with a choice.
export const START_BONUS_SP = 1;
// A run starts with 1 to START_PARTY members of the player's choosing (fewer is a challenge run).
export const START_PARTY = 3;
export const MIN_START_PARTY = 1;

const BATTLE_TYPES = { combat: 'normal', elite: 'elite', boss: 'boss' };

// Item rarity weights for rewards and shop stock, by act and fight kind. Each reward choice
// rolls separately. Legendary appears only in elite and boss rewards from act 2 on; shops use
// the `normal` weights, so they never stock it.
export const ITEM_RARITY = {
    1: { normal: { common: 70, uncommon: 28, rare: 2 },  elite: { common: 30, uncommon: 55, rare: 15 },           boss: { uncommon: 50, rare: 50 } },
    2: { normal: { common: 35, uncommon: 55, rare: 10 }, elite: { common: 5, uncommon: 55, rare: 40 },            boss: { uncommon: 30, rare: 68, legendary: 2 } },
    3: { normal: { common: 10, uncommon: 55, rare: 35 }, elite: { uncommon: 35, rare: 64, legendary: 1 },        boss: { rare: 95, legendary: 5 } },
    4: { normal: { uncommon: 40, rare: 60 },             elite: { uncommon: 15, rare: 83, legendary: 2 },        boss: { rare: 94, legendary: 6 } },
};

// The Gauntlet challenge: elites come up this many times as often on the map.
export const GAUNTLET_ELITES = 3;
// Endless mode (after sealing the final rift): each depth adds this to every enemy, on top of
// the last act's own scaling. Depth 3 is roughly two more levels of Enemy Strength.
const ENDLESS_STEP = { maxHp: 10, atk: 2, def: 1, mat: 2, mdf: 1 };
// The realms endless acts are set in: the last acts', whose fights suit those levels.
const ENDLESS_REALMS = () => [...new Set([...(ACT_REALMS[ACT_COUNT - 1] ?? []), ...ACT_REALMS[ACT_COUNT]])];

function addStatMods(...mods) {
    const out = {};
    for (const m of mods) for (const [k, v] of Object.entries(m || {})) out[k] = (out[k] || 0) + v;
    return out;
}


// A relic's base price in a shop, before discounts.
const shopRelicPrice = (key) => (RELICS[key]?.rarity === 'common' ? 150 : 220);

export class RunState {
    // opts.jobs     The starting roles: MIN_START_PARTY to START_PARTY of them (none: BASE_JOBS)
    // opts.options  runOptions(profile); defaults to a fresh profile
    // opts.seed     Rng seed (random by default)
    static create({ jobs, options = runOptions(null), seed = randomSeed() } = {}) {
        const run = new RunState();
        run.version = SAVE_VERSION;
        run.seed = seed;
        run.rng = new Rng(seed);
        run.options = options;
        run.act = 1;
        run.realms = RunState.realmsForSeed(seed);
        run.gold = run.noGold ? 0 : options.startGold;
        run.inventory = {};
        run.relics = [];
        run.scripts = {};
        run.status = 'active';
        run.stats = { floors: 0, battles: 0, elites: 0, bosses: 0 };
        run.score = 0;   // see score.js; added to by each won battle
        run.seenEncounters = [];
        run.seenEvents = [];
        run.party = [];
        const roles = jobs?.length ? jobs : BASE_JOBS;
        for (const job of roles.slice(0, START_PARTY)) {
            const m = createMember(run.rng, job, run.party.map(x => x.name), { level: options.startLevel });
            m.sp += START_BONUS_SP;
            run.party.push(m);
        }
        run.startPartySize = run.party.length;   // for the small-party renown bonus
        // The code that replays this start (run-code.js), shown on the run screen and in Feats.
        run.code = encodeRunCode({
            seed, jobs: run.party.map(m => m.job), pressure: run.pressure, challenge: options.challenge ?? null,
            perks: options.perks ?? [], featItems: options.featItems ?? [],
        });
        // Build focus (builds.js): each member's build is picked when they join. Runs from
        // before it don't have this, and keep the old skill plan rules.
        run.buildFocus = true;
        run._startAct();
        if (options.heirloom) {
            // Relic Codex swaps one of the three common choices for an uncommon relic.
            const relics = options.relicCodex
                ? [...run._rollRelics(['common'], 2), ...run._rollRelics(['uncommon'], 1)]
                : run._rollRelics(['common'], 3);
            run.pending = { kind: 'relicChoice', relics };
        }
        // Traveler's Pack: a common pair of boots and a common trinket. Rolled on their own
        // stream, so the rest of the run plays out as it would without them.
        if (options.travelersPack) {
            const pack = new Rng((seed ^ 0x51ED7A11) >>> 0);
            for (const slot of ['boots', 'trinket']) {
                const keys = Object.keys(EQUIPMENT).filter(k => EQUIPMENT[k].slot === slot && itemRarity(k) === 'common' && !EQUIPMENT[k].featOnly
                    && appearsIn(EQUIPMENT[k], run.act, run.realmId));
                if (keys.length) run.addItem(pack.pick(keys));
            }
        }
        return run;
    }

    /**
     * Random Mode's starting classes: `count` different ones from `pool`, rolled from their own
     * stream of the seed (so a run code that names them replays the same start).
     */
    static randomJobs(seed, pool, count) {
        return new Rng((seed ^ 0x2A4D0C1) >>> 0).sample(pool, Math.min(count, pool.length));
    }

    // The realm of each act. Rolled from its own stream so it doesn't shift the run's rolls.
    static realmsForSeed(seed) {
        return rollRealms(new Rng((seed ^ 0x9E3779B9) >>> 0), ACT_COUNT);
    }

    // ---- Save / load ----

    serialize() {
        const { rng, ...rest } = this;
        return JSON.stringify({ ...rest, rngState: rng.state });
    }

    static deserialize(json) {
        const data = typeof json === 'string' ? JSON.parse(json) : json;
        // Version 3 saves predate realms: they keep playing, with realms rolled from the seed.
        if (data?.version === 3) {
            data.version = SAVE_VERSION;
            data.realms = RunState.realmsForSeed(data.seed);
        }
        if (data?.version !== SAVE_VERSION || !data.realms?.every(id => REALMS[id])) return null;
        const run = Object.assign(new RunState(), data);
        run.rng = new Rng(0);
        run.rng.state = data.rngState >>> 0;
        delete run.rngState;
        run._unequipMisfits();
        // A save made at an event that has since been removed rolls a fresh one.
        if (run.pending?.kind === 'event' && !run.currentEvent) run.pending.eventId = run._rollEvent();
        return run;
    }

    save(storage = globalThis.localStorage) {
        try { storage?.setItem(SAVE_KEY, this.serialize()); notifySaved(); return true; } catch { return false; }
    }

    static load(storage = globalThis.localStorage) {
        try {
            const raw = storage?.getItem(SAVE_KEY);
            return raw ? RunState.deserialize(raw) : null;
        } catch {
            return null;
        }
    }

    static clearSave(storage = globalThis.localStorage) {
        try { storage?.removeItem(SAVE_KEY); notifySaved(); } catch { /* ignore */ }
    }

    // ---- Map ----

    _startAct() {
        // The act's boss is chosen now (on its own stream, so other rolls don't shift), so the
        // act intro can name it (Scout's Report) and the boss node fields that same fight.
        const bosses = realmEncounters(this.realmId, 'boss').map(e => e.def.id);
        this.actBoss = bosses.length ? new Rng((this.seed ^ (0xB055 * this.act)) >>> 0).pick(bosses) : null;
        // The last act has no recruit floor: the party should be at full size by then. The
        // Recruits setting (and Lone Wolf) take the later ones away first.
        const recruit = this.act < ACT_COUNT && this.act <= this.recruitStops;
        this.map = generateActMap(this.rng, this.tableAct, {
            recruit, shops: !this.noGold, rests: !this.hasRule('no_rest'), eliteMult: this.hasRule('gauntlet') ? GAUNTLET_ELITES : 1,
        });
        this.currentNodeId = null;
        this.visited = [];
        this.pending = null;
    }

    // The act whose tables (rewards, item rarities, map shape, events) apply: the act itself,
    // or the last act for the acts of an endless run.
    get tableAct() {
        return Math.min(this.act, ACT_COUNT);
    }

    // ---- Endless mode ----

    /** Whether the run can go on into endless acts: it has just sealed the final rift (not a daily run). */
    get canGoEndless() {
        return this.status === 'won' && !this.endless && !this.endlessDeclined && !this.options?.daily && this.act >= this.actCount;
    }

    /**
     * Goes on past the final rift: the run is active again, already counts as won
     * (`sealedRift`), and moves to the first endless act. It ends only when the party falls
     * (or the run is abandoned). Record the run (profile.recordRun) before calling this: the
     * sealed run is what counts, and endless play is just for fun. Returns false if it can't.
     */
    goEndless() {
        if (!this.canGoEndless) return false;
        this.status = 'active';
        this.sealedRift = true;
        // What the run scored when it sealed the rift: what it is recorded with.
        this.sealedScore = this.score || 0;
        this.endless = { depth: 0 };
        this.pending = null;
        this._nextEndlessAct();
        return true;
    }

    // The next endless act: one level deeper, in a late realm other than the last one, picked
    // on its own stream of the seed.
    _nextEndlessAct() {
        this.endless.depth += 1;
        const pool = ENDLESS_REALMS().filter(id => id !== this.realmId);
        const realm = new Rng((this.seed ^ Math.imul(this.endless.depth, 0x2545F491)) >>> 0).pick(pool);
        this.realms.push(realm);
        this.act += 1;
        this._startAct();
    }

    /** "Act 2", or "Depth 3" in an endless run. */
    get actLabel() {
        return this.endless ? `Depth ${this.endless.depth}` : `Act ${this.act}`;
    }

    // How many acts this run has: one per realm. Runs saved before Act 4 existed keep their
    // three acts, so they end where they always would have.
    get actCount() {
        return this.realms.length;
    }

    // ---- Rift Pressure (pressure.js) and challenge rules (profile CHALLENGES) ----

    // The run's difficulty settings. Runs from before Rift Pressure stored a Rift Tier instead,
    // which stands for the same settings.
    get pressure() {
        return this.options?.pressure
            ? sanitizePressure(this.options.pressure)
            : pressureFromTier(this.options?.tier ?? 0);
    }

    // Its points, which multiply score and renown.
    get heat() {
        return pressureHeat(this.pressure);
    }

    get challenge() {
        return this.options?.challenge ?? null;
    }

    /** Whether a challenge rule is in force: the run's challenge, or one switched on for fun. */
    hasRule(id) {
        return this.challenge === id || this.pressure.rules.includes(id);
    }

    // Recruit stops this run has, one per act from the first (none under a noRecruits rule:
    // Lone Wolf, the Three Musketeers).
    get recruitStops() {
        const none = Object.entries(CHALLENGES).some(([id, c]) => c.noRecruits && this.hasRule(id));
        return none ? 0 : recruitStops(this.pressure);
    }

    // Empty Purse: the run never gains gold and has no shops.
    get noGold() {
        return this.hasRule('no_gold');
    }

    // Gold the run gains: all of it, or none on an Empty Purse run. Returns what was added.
    _earnGold(amount) {
        const gained = this.noGold ? 0 : Math.max(0, amount);
        this.gold += gained;
        return gained;
    }

    /** Whether `member` may promote now: ready (see loadout.canPromote) and not a Humble Origins run. */
    canPromote(member) {
        return !this.hasRule('no_promotions') && canPromote(member);
    }

    // The realm the current act is set in (data/realms.js).
    get realmId() {
        return this.realms[this.act - 1];
    }

    get realm() {
        return REALMS[this.realmId];
    }

    get currentNode() {
        return this.currentNodeId ? this.map.nodes[this.currentNodeId] : null;
    }

    reachable() {
        if (this.pending || this.status !== 'active') return [];
        return reachableIds(this.map, this.currentNodeId);
    }

    enterNode(id) {
        if (!this.reachable().includes(id)) return null;
        const node = this.map.nodes[id];
        this.currentNodeId = id;
        this.visited.push(id);
        this.stats.floors += 1;
        switch (node.type) {
            case 'combat': case 'elite': case 'boss':
                this.pending = { kind: 'battle', encounter: this._rollEncounter(BATTLE_TYPES[node.type]) };
                break;
            case 'shop':     this.pending = this._rollShop(); break;
            case 'event':    this.pending = { kind: 'event', eventId: this._rollEvent(), resolved: false, result: null }; break;
            case 'rest':     this.pending = { kind: 'rest', used: false }; break;
            case 'treasure': this.pending = { kind: 'treasure', gold: this.noGold ? 0 : this.rng.range(40, 70), relic: this._rollRelics(['common', 'uncommon'], 1)[0] ?? null, claimed: false }; break;
            case 'recruit':  this.pending = this._recruitPending(); break;
        }
        return node;
    }

    // Finishes the current node. After the boss this moves to the next act, or wins the run.
    // (Beating the last act's boss already wins it, in completeBattle; this covers runs saved at
    // that reward screen before then.)
    leaveNode() {
        if (this.pending?.kind === 'battle') return false;
        const wasBoss = this.currentNode?.type === 'boss';
        this.pending = null;
        if (wasBoss) {
            if (this.endless) {
                if (this.options.secondWind) for (const m of this.party) this._grantXp(m, 50);
                this._nextEndlessAct();
            } else if (this.act >= this.actCount) {
                this.status = 'won';
            } else {
                this.act += 1;
                if (this.options.secondWind) for (const m of this.party) this._grantXp(m, 50);
                this._startAct();
            }
        }
        return true;
    }

    // Items can change slot or type between versions (the Parrying Dagger moved from weapon to
    // tool). Anything equipped where it no longer fits goes back to the bag.
    _unequipMisfits() {
        for (const m of this.party) {
            for (const field of EQUIP_FIELDS) {
                const key = m.appearance?.[field];
                if (!key) continue;
                if (EQUIPMENT[key] && `${EQUIPMENT[key].slot}Key` === field && this.canEquip(m, key)) continue;
                m.appearance[field] = null;
                if (EQUIPMENT[key]) this.addItem(key);
            }
            if (m.hp != null) m.hp = Math.max(1, Math.min(this.maxHp(m), m.hp));
            sanitizeLoadout(m);
        }
    }

    // ---- Party ----

    member(name) {
        return this.party.find(m => m.name === name) ?? null;
    }

    // Max HP outside battle: job base + member mods + equipment + relics.
    maxHp(member) {
        return (JOB_STATS[member.job]?.maxHp ?? 0)
            + (levelStatMods(member.level).maxHp ?? 0)
            + (member.statMods?.maxHp ?? 0)
            + (equipmentStatBonuses(member.appearance).maxHp ?? 0)
            + (relicStatMods(this.relics).maxHp ?? 0);
    }

    hp(member) {
        return member.hp == null ? this.maxHp(member) : Math.min(member.hp, this.maxHp(member));
    }

    // Heals (or with a negative fraction, hurts) every member by a fraction of max HP.
    healAll(frac) {
        for (const m of this.party) {
            const max = this.maxHp(m);
            const hp = Math.max(1, Math.min(max, this.hp(m) + Math.round(max * frac)));
            m.hp = hp >= max ? null : hp;
        }
    }

    // Returns the levels gained.
    _grantXp(member, amount) {
        return addXp(member, amount);
    }

    upgrade(memberName, key) {
        const m = this.member(memberName);
        return !!m && upgradeAbility(m, key);
    }

    // Spends every member's skill points by their build (see builds.js): a suggested build, their
    // skill plan, or nothing (manual). A plan with a promotion promotes them once they are
    // eligible. Members of runs from before build focus follow their class's skill plan when it
    // has auto-allocate on (skill-plans.js). Members still waiting for a build choice, or for
    // their promotion choice (memberReadyToPromote), buy nothing yet, so the points they just
    // earned can go to the class they pick. Plans are the player's, so the caller passes them
    // in. Returns [{ name, promoted }] for promotions and [{ name, key, rank }] for skills, in order.
    autoAllocate(plans) {
        const out = [];
        for (const m of this.party) {
            if (!m.build && this.buildFocus) continue;
            const job = m.build ? buildPromotion(m, plans) : plannedPromotion(m, plans);
            if (job && this.promote(m.name, job)) out.push({ name: m.name, promoted: job });
            if (this._awaitsPromotionChoice(m)) continue;
            const bought = m.build ? buildAllocate(m, plans) : autoAllocate(m, plans);
            for (const b of bought) out.push({ name: m.name, ...b });
        }
        return out;
    }

    // ---- Build focus (builds.js) ----

    // Members who joined without a build choice yet (the starting party, then each recruit).
    membersNeedingBuild() {
        return this.buildFocus && this.status === 'active' ? this.party.filter(m => !m.build) : [];
    }

    // The first member who can promote and hasn't been offered it yet, or null.
    memberReadyToPromote() {
        if (this.status !== 'active') return null;
        return this.party.find(m => this._awaitsPromotionChoice(m)) ?? null;
    }

    _awaitsPromotionChoice(m) {
        return !!m.build && !m.build.promoAsked && this.canPromote(m) && promotionOptions(m).length > 0;
    }

    // Sets how a member fights on automatic behavior (STANCES in default-scripts.js).
    setStance(memberName, stance) {
        const m = this.member(memberName);
        if (!m || !STANCES[stance]) return false;
        if (stance === 'auto') delete m.stance; else m.stance = stance;
        return true;
    }

    // Sets a member's build choice ({ mode, focus?, promoFocus? }). Returns false when it isn't valid.
    setBuild(memberName, build) {
        const m = this.member(memberName);
        const clean = m && sanitizeBuild(m, { ...(m.build ?? {}), ...build });
        if (!clean) return false;
        m.build = clean;
        return true;
    }

    // The player passed on promoting for now: they can still promote from the Party menu.
    declinePromotion(memberName) {
        const m = this.member(memberName);
        if (!m?.build) return false;
        m.build = { ...m.build, promoAsked: true };
        return true;
    }

    // Promotes a member and, when `focus` names one of the new class's builds, follows it from
    // now on (switching a manual or plan member to build focus).
    promoteWithBuild(memberName, job, focus = null) {
        if (!this.promote(memberName, job)) return false;
        const m = this.member(memberName);
        if (focus && findBuild(job, focus)) m.build = sanitizeBuild(m, { ...(m.build ?? {}), mode: 'focus', promoFocus: focus, promoAsked: true });
        else if (m.build) m.build = { ...m.build, promoAsked: true };
        return true;
    }

    learn(memberName, key) {
        const m = this.member(memberName);
        return !!m && learnAbility(m, key);
    }

    // A member who is ready (see canPromote) may promote at any time during the run, from the
    // Party menu. It is free: it doesn't use up a rest or any other node.
    promote(memberName, job) {
        const m = this.member(memberName);
        if (!m || this.status !== 'active' || !this.canPromote(m) || !promotionOptions(m).includes(job)) return false;
        const before = this.maxHp(m);
        promote(m, job);
        // Keep the same wounds when the new job's base HP differs.
        if (m.hp != null) m.hp = Math.max(1, m.hp + this.maxHp(m) - before);
        sanitizeLoadout(m);
        return true;
    }

    // ---- Items ----

    addItem(key, count = 1) {
        this.inventory[key] = (this.inventory[key] || 0) + count;
    }

    removeItem(key) {
        if (!this.inventory[key]) return false;
        if (--this.inventory[key] <= 0) delete this.inventory[key];
        return true;
    }

    canEquip(member, key) {
        const item = EQUIPMENT[key];
        if (!item) return false;
        const allowed = allowedEquipTypes(member.job, item.slot, member.origin);
        return allowed === null || allowed.has(item.type);
    }

    // Can anyone in the party use this item?
    usableByParty(key) {
        return this.party.some(m => this.canEquip(m, key));
    }

    // Equips an inventory item (or null to unequip) in the item's slot. The old item returns to the inventory.
    equip(memberName, field, key) {
        const m = this.member(memberName);
        if (!m || !EQUIP_FIELDS.includes(field)) return false;
        if (key) {
            if (!this.inventory[key] || !this.canEquip(m, key)) return false;
            if (`${EQUIPMENT[key].slot}Key` !== field) return false;
        }
        const before = this.maxHp(m);
        const old = m.appearance[field];
        if (old) this.addItem(old);
        if (key) this.removeItem(key);
        m.appearance[field] = key || null;
        if (m.hp != null) m.hp = Math.max(1, Math.min(this.maxHp(m), m.hp + this.maxHp(m) - before));
        sanitizeLoadout(m);
        return true;
    }

    sellPrice(key) {
        return Math.floor(itemPrice(key) / 2);
    }

    // Rolls `count` different items. Pools hold base items only (enchanted variants aren't
    // enumerable, see equipment.js); each pick then has a small chance to come enchanted.
    // kind: 'elite' or 'boss' for better odds of an enchanted find.
    _rollItems(weights, count, kind = 'normal') {
        const out = [];
        for (let i = 0; i < count * 6 && out.length < count; i++) {
            const rarity = this.rng.weighted(weights);
            const keys = Object.keys(EQUIPMENT).filter(k => itemRarity(k) === rarity && !out.includes(k)
                && (!EQUIPMENT[k].featOnly || this.options.featItems?.includes(k)) && appearsIn(EQUIPMENT[k], this.tableAct, this.realmId));
            const usable = keys.filter(k => this.usableByParty(k));
            const pool = usable.length ? usable : keys;
            if (pool.length) out.push(this.rng.pick(pool));
        }
        return out.map(k => this._maybeEnchant(k, kind));
    }

    _maybeEnchant(key, kind = 'normal') {
        const mult = (kind === 'elite' || kind === 'boss' ? ELITE_ENCHANT_MULT : 1) * (this.options.masterwork ? 2 : 1);
        const r = this.rng.next();
        if (r < FOUND_ENCHANT_CHANCE.plus2 * mult) return enchantedKey(key, 2);
        if (r < (FOUND_ENCHANT_CHANCE.plus2 + FOUND_ENCHANT_CHANCE.plus1) * mult) return enchantedKey(key, 1);
        return key;
    }

    _rollRelics(rarities, count) {
        // Empty Purse runs never find gold or shop relics: they would do nothing.
        const useless = (r) => this.noGold && (r.goldMult || r.shopDiscount);
        const pool = Object.keys(RELICS).filter(k => rarities.includes(RELICS[k].rarity) && !RELICS[k].retired && !this.relics.includes(k) && !useless(RELICS[k])
            && appearsIn(RELICS[k], this.tableAct, this.realmId));
        return this.rng.sample(pool, count);
    }

    addRelic(key) {
        if (!RELICS[key] || this.relics.includes(key)) return false;
        const before = this.party.map(m => this.maxHp(m));
        this.relics.push(key);
        // A max HP relic raises current HP too.
        // (A max HP drawback lowers it, but never below 1.)
        this.party.forEach((m, i) => { if (m.hp != null) m.hp = Math.max(1, m.hp + this.maxHp(m) - before[i]); });
        return true;
    }

    chooseStartingRelic(key) {
        if (this.pending?.kind !== 'relicChoice' || !this.pending.relics.includes(key)) return false;
        this.addRelic(key);
        this.pending = null;
        return true;
    }

    // ---- Battles ----

    _rollEncounter(kind) {
        const easy = kind === 'normal' && this.act === 1 && this.stats.battles < EASY_FIGHTS;
        const pressure = this.pressure;
        // Bosses: the fight chosen when the act began (the others count as already seen).
        let seen = this.seenEncounters;
        if (kind === 'boss' && this.actBoss) seen = [...seen, ...realmEncounters(this.realmId, 'boss').map(e => e.def.id).filter(id => id !== this.actBoss)];
        // Elite and Boss Strength II: one more ally (as if the party were one larger).
        const size = this.party.length + (extraAlly(pressure, kind) ? 1 : 0);
        const enc = rollEncounter(this.rng, this.realmId, this.tableAct, kind, size, seen, easy);
        this.seenEncounters.push(enc.id);
        const mods = enemyMods(pressure, enc.kind);
        const units = [...enc.roster, ...(enc.phases ?? []).flatMap(p => p.summon ?? [])];
        if (mods) for (const r of units) r.statMods = addStatMods(r.statMods, mods);
        // Endless acts: every enemy gets stronger with depth.
        const depth = this.endless?.depth ?? 0;
        if (depth > 0) {
            const step = Object.fromEntries(Object.entries(ENDLESS_STEP).map(([k, v]) => [k, v * depth]));
            for (const r of units) r.statMods = addStatMods(r.statMods, step);
        }
        // Elite affixes go on the leader (data/affixes.js), from their own stream of the seed.
        const affixes = rollAffixes(this.seed, this.seenEncounters.length, enc.kind, this.tableAct, extraAffixes(pressure));
        if (affixes.length && enc.roster[0]) enc.roster[0].affixes = affixes;
        // The battlefield, from its own stream of the seed too, so everyone playing the same run
        // code fights on the same maps (deploy keeps enc.mapId).
        if (!enc.map) {
            const mapRng = new Rng(((this.seed ^ 0x3A9F00D) + Math.imul(this.seenEncounters.length, 0x85EBCA6B)) >>> 0);
            enc.mapId = pickRealmMap(enc.zone ?? enc.realm, () => mapRng.next()).id;
        }
        return enc;
    }

    // An event that leads to a fight replaces its pending state with the battle.
    // Tallies each member's tactics rules over the run, for the rule editor's badges:
    // ruleStats[name][label] = { battles, fired } (battles the rule was in the script for, and
    // turns it fired). Rules no longer in the script are dropped.
    _noteRuleFires(ruleFires) {
        if (!ruleFires) return;
        this.ruleStats ??= {};
        for (const [name, { rules = [], fired = {} }] of Object.entries(ruleFires)) {
            const old = this.ruleStats[name] ?? {};
            const next = {};
            for (const label of new Set(rules)) {
                const s = old[label] ?? { battles: 0, fired: 0 };
                next[label] = { battles: s.battles + 1, fired: s.fired + (fired[label] ?? 0) };
            }
            this.ruleStats[name] = next;
        }
    }

    _startEventBattle(kind) {
        this.pending = { kind: 'battle', encounter: this._rollEncounter(kind), fromEvent: true };
    }

    // Called once when the battle ends. A win gives every member XP and fully heals the
    // party, knocked-out members included, and adds to the run score (score.js) from
    // `result` (TacticalBattle.partyResult: { partySize, survivors, rounds }; none: no points).
    // Returns the reward (also left in `pending`), or null after a defeat.
    completeBattle(won, result = null) {
        const p = this.pending;
        if (p?.kind !== 'battle') return null;
        const enc = p.encounter;
        if (!won) {
            this.status = 'lost';
            this.pending = null;
            return null;
        }
        for (const m of this.party) m.hp = null;
        this._noteRuleFires(result?.ruleFires);

        const base = battleRewards(enc.kind, this.tableAct);
        const xpMult = relicMult(this.relics, 'xpMult');
        const xpGained = {}, levelUps = {};
        for (const m of this.party) {
            const own = ABILITIES[m.loadout?.support]?.xpMult ?? 1;
            const amt = Math.round(base.xp * xpMult * own);
            xpGained[m.name] = amt;
            levelUps[m.name] = this._grantXp(m, amt);
        }
        const gold = this._earnGold(Math.round(base.gold * relicMult(this.relics, 'goldMult') * goldMult(this.pressure)));
        this.stats.battles += 1;
        if (enc.kind === 'elite') this.stats.elites += 1;
        if (enc.kind === 'boss') {
            this.stats.bosses += 1;
            // For the bestiary in Feats (profile.noteBosses counts them).
            (this.bossesDefeated = this.bossesDefeated || []).push(enc.id);
        }

        // The run score. Runs saved before scoring start counting from here.
        let score = null;
        if (result?.partySize > 0) {
            score = { ...battleScore({ kind: enc.kind, ...result, startPartySize: this.startPartySize ?? 3, heat: this.heat }),
                survivors: result.survivors, partySize: result.partySize, rounds: result.rounds };
            this.score = (this.score || 0) + score.points;
        }

        // The last act's boss ends the run: there is nothing left to spend loot on, so no item or
        // relic choice. The battle's result screen still shows the XP, gold and score it gave.
        if (enc.kind === 'boss' && this.act >= this.actCount && !this.endless) {
            this.pending = null;
            this.status = 'won';
            return { kind: 'reward', encounter: enc, boss: true, final: true, gold, score, xp: xpGained, levelUps, items: [], relics: [] };
        }

        // Take It or Leave It: one item and one boss relic, whatever else would add choices.
        const oneChoice = this.hasRule('one_choice');
        const choices = oneChoice ? 1 : Math.max(1, base.itemChoices + (relicsWith(this.relics, 'extraItemChoice').length ? 1 : 0)
            - rewardChoicePenalty(this.pressure));   // Lean Rewards
        const bossRelics = oneChoice ? 1 : 3;
        let relics = [];
        if (enc.kind === 'boss') relics = this._rollRelics(['rare'], bossRelics);
        else if (enc.kind === 'elite') relics = this._rollRelics(this.options.relicLore ? ['common', 'uncommon', 'rare'] : ['common', 'uncommon'], 1);
        if (enc.kind === 'boss' && relics.length === 0) relics = this._rollRelics(['uncommon'], bossRelics);
        this.pending = {
            kind: 'reward',
            encounter: enc,
            boss: enc.kind === 'boss',
            gold,
            score,
            xp: xpGained,
            levelUps,
            items: this._rollItems(ITEM_RARITY[this.tableAct][enc.kind], choices, enc.kind),
            itemClaimed: false,
            relics,
            // Bosses offer a choice of relics; elites give their one relic.
            relicPick: enc.kind === 'boss',
            relicClaimed: false,
        };
        if (!this.pending.relicPick && relics.length) {
            this.addRelic(relics[0]);
            this.pending.relicClaimed = true;
        }
        return this.pending;
    }

    claimRewardItem(key) {
        const p = this.pending;
        if (p?.kind !== 'reward' || p.itemClaimed || !p.items.includes(key)) return false;
        this.addItem(key);
        p.itemClaimed = true;
        p.itemTaken = key;   // which one, so the reward screen can highlight it
        return true;
    }

    claimRewardRelic(key) {
        const p = this.pending;
        if (p?.kind !== 'reward' || !p.relicPick || p.relicClaimed || !p.relics.includes(key)) return false;
        this.addRelic(key);
        p.relicClaimed = true;
        p.relicTaken = key;
        return true;
    }

    // ---- Shop ----

    _discount(price) {
        const off = relicsWith(this.relics, 'shopDiscount').reduce((s, k) => s + RELICS[k].shopDiscount, 0);
        return Math.round(price * (1 + shopTax(this.pressure)) * (1 - Math.min(0.5, off)));
    }

    _rollShop() {
        const weights = { ...ITEM_RARITY[this.tableAct].normal };
        if (this.options.fineWares) weights.uncommon = (weights.uncommon || 0) + 25;
        const stock = this._rollItems(weights, this.options.fineWares ? 6 : 5)
            .map(key => ({ key, price: this._discount(itemPrice(key)), sold: false }));
        const relicKey = this._rollRelics(['common', 'uncommon'], 1)[0] ?? null;
        const relic = relicKey ? { key: relicKey, price: this._discount(shopRelicPrice(relicKey)), sold: false } : null;
        return { kind: 'shop', stock, relic, restocked: false };
    }

    // Haggler: once per shop, replace the unsold items with fresh stock for free.
    canRestock() {
        const p = this.pending;
        return !!this.options.haggler && p?.kind === 'shop' && !p.restocked;
    }

    restockShop() {
        if (!this.canRestock()) return false;
        const p = this.pending;
        const weights = { ...ITEM_RARITY[this.tableAct].normal };
        if (this.options.fineWares) weights.uncommon = (weights.uncommon || 0) + 25;
        const unsold = p.stock.filter(e => !e.sold).length;
        const fresh = this._rollItems(weights, unsold).map(key => ({ key, price: this._discount(itemPrice(key)), sold: false }));
        p.stock = [...p.stock.filter(e => e.sold), ...fresh];
        p.restocked = true;
        return true;
    }

    buy(index) {
        const p = this.pending;
        const entry = p?.kind === 'shop' ? p.stock[index] : null;
        if (!entry || entry.sold || this.gold < entry.price) return false;
        this.gold -= entry.price;
        entry.sold = true;
        this.addItem(entry.key);
        return true;
    }

    buyRelic() {
        const r = this.pending?.kind === 'shop' ? this.pending.relic : null;
        if (!r || r.sold || this.gold < r.price) return false;
        this.gold -= r.price;
        r.sold = true;
        this.addRelic(r.key);
        // A relic that changes shop prices (Lucky Coin, Gambler's Crown) applies to this shop
        // too: everything still for sale is priced again.
        if (RELICS[r.key]?.shopDiscount) this._repriceShop();
        return true;
    }

    _repriceShop() {
        const p = this.pending;
        if (p?.kind !== 'shop') return;
        for (const e of p.stock) if (!e.sold) e.price = this._discount(itemPrice(e.key));
        if (p.relic && !p.relic.sold) p.relic.price = this._discount(shopRelicPrice(p.relic.key));
    }

    sell(key) {
        if (this.pending?.kind !== 'shop' || !this.removeItem(key)) return false;
        this._earnGold(this.sellPrice(key));
        return true;
    }

    // ---- Rest ----

    // A rest site offers one of: train (XP for everyone) or transmute one item the party owns
    // (see transmuteOffer). Resting also tends any wounds from events.
    train() {
        if (this.pending?.kind !== 'rest' || this.pending.used) return false;
        for (const m of this.party) this._grantXp(m, this.options.drillXp);
        this._useRest();
        return true;
    }

    _useRest() {
        this.pending.used = true;
        delete this.pending.transmute;
        for (const m of this.party) m.hp = null;
    }

    // Transmute, step one: the item at `where` (an equipped one, { member, field } with an
    // EQUIP_FIELDS name, or one in the bag, { item: key }) shows what it could become: three
    // other items for the same slot (four with Forge Hammer) that its wearer (or, from the bag,
    // someone in the party) can use, of its rarity or one better (two with Forge Hammer). The
    // offer is kept in pending.transmute, so it can't be rerolled by reloading or by trying
    // another item; Train is still open until one is taken. Returns the offer or null.
    transmuteOffer(where) {
        const p = this.pending;
        if (p?.kind !== 'rest' || p.used || !where) return null;
        if (p.transmute) return p.transmute;
        const m = where.member != null ? this.member(where.member) : null;
        const key = m ? (EQUIP_FIELDS.includes(where.field) ? m.appearance?.[where.field] : null)
            : (this.inventory[where.item] ? where.item : null);
        if (!key || !EQUIPMENT[key]) return null;
        const forge = this.relics.some(r => RELICS[r]?.transmuteBonus);
        const choices = this._transmuteChoices(key, m, forge ? 4 : 3, forge ? 2 : 1);
        if (!choices.length) return null;
        p.transmute = { where: m ? { member: m.name, field: where.field } : { item: key }, from: key, choices };
        return p.transmute;
    }

    // The candidates: same slot, a fit for the wearer, not the same item, rarity up to `steps`
    // better. Rolled on a stream of their own (the run's seed and floor), so a transmute never
    // shifts the run's other rolls.
    _transmuteChoices(key, wearer, count, steps) {
        const base = baseItemKey(key);
        const slot = EQUIPMENT[base].slot;
        const at = ITEM_RARITIES.indexOf(itemRarity(base));
        const top = Math.min(ITEM_RARITIES.length - 1, at + steps);
        const fits = (k) => wearer ? this.canEquip(wearer, k) : this.usableByParty(k);
        const pool = Object.keys(EQUIPMENT).filter(k => k !== base && EQUIPMENT[k].slot === slot && !EQUIPMENT[k].featOnly
            && ITEM_RARITIES.indexOf(itemRarity(k)) >= at && ITEM_RARITIES.indexOf(itemRarity(k)) <= top && fits(k));
        const rng = new Rng(((this.seed ^ 0x7A11F00D) + (this.stats.floors + 1) * 2654435761) >>> 0);
        // Better rarities first in the offer, so there's always something to reach for.
        const picks = rng.sample(pool, count);
        // An enchantment carries over to whatever the item becomes.
        const lv = enchantLevel(key);
        return picks.sort((a, b) => ITEM_RARITIES.indexOf(itemRarity(b)) - ITEM_RARITIES.indexOf(itemRarity(a)))
            .map(k => enchantedKey(k, lv));
    }

    // Transmute, step two: the item becomes `choice` (one of the offer's). Uses up the rest.
    // With Master Trainer, the party also gains XP. An item from the bag goes back to the bag,
    // and is kept as pending.itemGained so the rest screen can offer to equip it.
    transmute(choice) {
        const p = this.pending, t = p?.transmute;
        if (p?.kind !== 'rest' || p.used || !t?.choices.includes(choice)) return false;
        if (t.where.member != null) {
            const m = this.member(t.where.member);
            if (!m || m.appearance?.[t.where.field] !== t.from) return false;
            const before = this.maxHp(m);
            m.appearance[t.where.field] = choice;
            if (m.hp != null) m.hp = Math.max(1, Math.min(this.maxHp(m), m.hp + this.maxHp(m) - before));
            sanitizeLoadout(m);
        } else {
            if (!this.removeItem(t.from)) return false;
            this.addItem(choice);
            p.itemGained = choice;
        }
        // Runs saved before this have the Master Trainer bonus as trainXp instead.
        const xp = this.options.enchantXp ?? (this.options.trainXp ? 25 : 0);
        if (xp) for (const m of this.party) this._grantXp(m, xp);
        this._useRest();
        return true;
    }

    // ---- Treasure ----

    claimTreasure() {
        const p = this.pending;
        if (p?.kind !== 'treasure' || p.claimed) return false;
        this._earnGold(p.gold);
        if (p.relic) this.addRelic(p.relic);
        p.claimed = true;
        return true;
    }

    // ---- Recruits ----

    _recruitPending() {
        const full = this.party.length >= MAX_PARTY;
        return {
            kind: 'recruit',
            // Random Mode: one rolled recruit, to take or turn away.
            candidates: full ? [] : recruitCandidates(this.rng, this.party, jobsOfTier(1), this.pressure.random ? 1 : this.options.recruitChoices),
            full,
            done: false,
        };
    }

    recruit(index) {
        const p = this.pending;
        const c = p?.kind === 'recruit' && !p.done ? p.candidates[index] : null;
        if (!c || this.party.length >= MAX_PARTY) return false;
        this.party.push(c);
        p.done = true;
        return true;
    }

    // Turning recruits away (or a full party) pays a consolation: gold, or XP for everyone when full.
    declineRecruit() {
        const p = this.pending;
        if (p?.kind !== 'recruit' || p.done) return false;
        if (p.full) for (const m of this.party) this._grantXp(m, 40);
        else this._earnGold(40);
        p.done = true;
        return true;
    }

    // ---- Events ----

    _rollEvent() {
        // Realm events come up about half the time while fresh ones remain.
        const { realm, general } = eventsFor(this.tableAct, this.realmId);
        const fresh = list => list.filter(e => !this.seenEvents.includes(e.id));
        const freshRealm = fresh(realm), freshGeneral = fresh(general);
        let pool;
        if (freshRealm.length && (!freshGeneral.length || this.rng.chance(0.5))) pool = freshRealm;
        else pool = freshGeneral.length ? freshGeneral : [...realm, ...general];
        const ev = this.rng.pick(pool);
        this.seenEvents.push(ev.id);
        return ev.id;
    }

    get currentEvent() {
        return this.pending?.kind === 'event' ? EVENTS.find(e => e.id === this.pending.eventId) : null;
    }

    choiceAvailable(choice) {
        const r = choice.requires || {};
        if (r.gold != null && this.gold < r.gold) return false;
        if (r.items != null && Object.keys(this.inventory).length < r.items) return false;
        if (r.classes && !this.classMember(r.classes)) return false;
        return true;
    }

    // The first member of one of `classes` (their class, or the class they promoted from), or null.
    classMember(classes) {
        return this.party.find(m => classes.includes(m.job) || classes.includes(m.origin)) ?? null;
    }

    // Resolves an event choice. Returns { text, next } where next is 'battle' or null;
    // for a battle the pending state becomes the fight.
    chooseEvent(index) {
        const ev = this.currentEvent;
        const choice = ev?.choices[index];
        if (!choice || this.pending.resolved || !this.choiceAvailable(choice)) return null;
        let { effect, resultText } = choice;
        if (choice.outcomes) {
            const weights = Object.fromEntries(choice.outcomes.map((o, i) => [i, o.weight ?? 1]));
            ({ effect, resultText } = choice.outcomes[Number(this.rng.weighted(weights))]);
        }
        // A class choice is that member's doing: they're {name}, and any stat bonus is theirs.
        const doer = choice.requires?.classes ? this.classMember(choice.requires.classes) : null;
        const fx = this.applyEffect(effect || {}, { member: doer });
        if (!fx.member && doer) fx.member = doer.name;
        let text = resultText || '';
        text = text.replace('{name}', fx.member ?? '').replace('{item}', fx.item ? itemName(fx.item) : 'nothing')
            .replace('{relic}', fx.relic ? RELICS[fx.relic].name : 'nothing');
        if (fx.goldLost) text += ' (Empty Purse: the gold slips away.)';
        this.pending.resolved = true;
        this.pending.result = text;
        if (fx.item) this.pending.itemGained = fx.item;   // for the event screen's "Equip now"
        let next = null;
        if (effect?.battle) { this._startEventBattle(effect.battle); next = 'battle'; }
        return { text, next };
    }

    // Applies an event effect (see data/events.js). Returns what was gained: { item, relic, member }.
    // opts.member: who gets memberStatMods (default: a random member).
    applyEffect(effect, { member = null } = {}) {
        const out = {};
        if (effect.gold > 0) {
            if (!this._earnGold(effect.gold)) out.goldLost = true;
        } else if (effect.gold) this.gold = Math.max(0, this.gold + effect.gold);
        if (effect.healPct) this.healAll(effect.healPct);
        if (effect.xp) for (const m of this.party) this._grantXp(m, effect.xp);
        if (effect.item) {
            out.item = this._rollItems({ [effect.item]: 1 }, 1)[0] ?? null;
            if (out.item) this.addItem(out.item);
        }
        if (effect.relic) {
            out.relic = this._rollRelics([effect.relic], 1)[0] ?? this._rollRelics(['common', 'uncommon', 'rare'], 1)[0] ?? null;
            if (out.relic) this.addRelic(out.relic);
        }
        if (effect.loseItem) {
            const keys = Object.keys(this.inventory);
            if (keys.length) this.removeItem(out.lostItem = this.rng.pick(keys));
        }
        if (effect.memberStatMods) {
            const m = member ?? this.rng.pick(this.party);
            const before = this.maxHp(m);
            m.statMods = { ...(m.statMods || {}) };
            for (const [k, v] of Object.entries(effect.memberStatMods)) m.statMods[k] = (m.statMods[k] || 0) + v;
            if (m.hp != null) m.hp += this.maxHp(m) - before;
            out.member = m.name;
        }
        return out;
    }
}
