// XP, level-ups and the three-card picks. A level-up (or a chest) queues a pick; the world
// stops stepping while one is open (world.choices), and applyChoice closes it.
import { WEAPONS, WEAPON_IDS, EVOLUTIONS, levelDelta, deltaText } from '../data/weapons.js';
import { PASSIVES, PASSIVE_IDS } from '../data/passives.js';
import { MAX_WEAPONS, MAX_PASSIVES, WEAPON_MAX_LEVEL, xpToNext } from '../data/economy.js';
import { newWeaponSlot } from './weapons.js';
import { refreshHero } from './hero.js';
import { emit } from './combat.js';

export function addXp(world, value) {
    const h = world.hero;
    h.xp += value;
    while (h.xp >= h.xpNext) {
        h.xp -= h.xpNext;
        h.level++;
        h.xpNext = xpToNext(h.level);
        world.pendingChoices++;
        emit(world, { type: 'levelup', level: h.level });
    }
    openPick(world);
}

/** Opens the next queued pick, if none is open. */
export function openPick(world) {
    if (world.choices || world.pendingChoices <= 0 || world.over) return;
    // Chest picks go first: they were earned on the spot (the title says "Treasure!").
    world.choicesFrom = world.chestQueue > 0 ? 'chest' : 'level';
    if (world.chestQueue > 0) world.chestQueue--;
    world.choices = rollChoices(world);
}

/** Up to three different picks: new or better weapons and passives, else gold or a heal. */
export function rollChoices(world) {
    const h = world.hero, banned = world.banished;
    const cands = [];
    const owned = new Map(h.weapons.map(w => [w.id, w]));
    // A weapon that evolved is gone from the pool: its evolution holds its slot.
    const evolvedFrom = new Set(h.weapons.filter(w => WEAPONS[w.id].evolved).map(w => WEAPONS[w.id].from));
    for (const id of WEAPON_IDS) {
        if (banned.has(id) || evolvedFrom.has(id)) continue;
        const w = owned.get(id);
        if (w && w.level < WEAPON_MAX_LEVEL) cands.push({ type: 'weapon', id, level: w.level + 1, weight: 1 });
        else if (!w && h.weapons.length < MAX_WEAPONS) cands.push({ type: 'weapon', id, level: 1, weight: 0.8 });
    }
    const ownedP = new Map(h.passives.map(p => [p.id, p]));
    for (const id of PASSIVE_IDS) {
        if (banned.has(id)) continue;
        const p = ownedP.get(id);
        if (p && p.level < PASSIVES[id].max) cands.push({ type: 'passive', id, level: p.level + 1, weight: 0.9 });
        else if (!p && h.passives.length < MAX_PASSIVES) cands.push({ type: 'passive', id, level: 1, weight: 0.7 });
    }
    const out = [];
    while (out.length < 3 && cands.length) {
        const weights = Object.fromEntries(cands.map((c, i) => [i, c.weight]));
        const i = Number(world.rng.weighted(weights));
        out.push(cands.splice(i, 1)[0]);
    }
    if (!out.length) out.push({ type: 'gold', amount: 25 }, { type: 'heal', amount: 0.3 });
    return out.map(describeChoice);
}

/** Adds the card text: name, level and what it gives. */
export function describeChoice(c) {
    if (c.type === 'weapon') {
        const d = WEAPONS[c.id];
        return { ...c, name: d.name, icon: d.icon, isNew: c.level === 1,
            text: c.level === 1 ? d.desc : deltaText(levelDelta(d, c.level)) };
    }
    if (c.type === 'passive') {
        const d = PASSIVES[c.id];
        return { ...c, name: d.name, icon: d.icon, isNew: c.level === 1, text: d.text(d.per) };
    }
    if (c.type === 'gold') return { ...c, name: `${c.amount} gold`, icon: 'loot', text: 'Nothing left to learn: take the gold.' };
    return { ...c, name: 'Second breath', icon: 'spell_heal', text: `Heal ${Math.round(c.amount * 100)}% of your HP.` };
}

/** Takes card `index` of the open pick; opens the next pick if more are queued. */
export function applyChoice(world, index) {
    const c = world.choices?.[index];
    if (!c) return false;
    const h = world.hero;
    if (c.type === 'weapon') {
        const w = h.weapons.find(x => x.id === c.id);
        if (w) w.level = c.level;
        else h.weapons.push(newWeaponSlot(c.id));
    } else if (c.type === 'passive') {
        const p = h.passives.find(x => x.id === c.id);
        if (p) p.level = c.level;
        else h.passives.push({ id: c.id, level: 1 });
    } else if (c.type === 'gold') {
        world.bonusGold += c.amount;
    } else if (c.type === 'heal') {
        h.hp = Math.min(h.maxHp, h.hp + h.maxHp * c.amount);
    }
    refreshHero(world);
    world.choices = null;
    world.pendingChoices--;
    world.picks.push(c.type === 'weapon' || c.type === 'passive' ? `${c.id}@${c.level}` : c.type);
    emit(world, { type: 'pick', choice: c });
    openPick(world);
    return true;
}

/** The first weapon ready to evolve (top level, paired passive held), as [slot, evolution id]. */
export function readyToEvolve(world) {
    const h = world.hero;
    for (const w of h.weapons) {
        if (WEAPONS[w.id].evolved || w.level < WEAPON_MAX_LEVEL) continue;
        const found = Object.entries(EVOLUTIONS).find(([, e]) => e.from === w.id);
        if (found && h.passives.some(p => p.id === found[1].passive)) return [w, found[0]];
    }
    return null;
}

/** Evolves the first weapon that is ready (from a chest). Returns whether one did. */
export function evolveWeapon(world) {
    const ready = readyToEvolve(world);
    if (!ready) return false;
    const [slot, id] = ready;
    const from = slot.id;
    slot.id = id;
    slot.level = 1;
    slot.on = false;
    slot.timer = 0.2;
    slot.beams = [];
    refreshHero(world);
    world.evolved.push(id);
    world.picks.push(`evolve:${id}`);
    emit(world, { type: 'evolve', from, id, name: WEAPONS[id].name, fromName: WEAPONS[from].name });
    return true;
}

/** Spends a reroll on new cards for the open pick. */
export function rerollChoices(world) {
    if (!world.choices || world.rerolls <= 0) return false;
    world.rerolls--;
    world.choices = rollChoices(world);
    return true;
}

/** Spends a banish: card `index` never comes up again this run, and the pick is re-rolled. */
export function banishChoice(world, index) {
    const c = world.choices?.[index];
    if (!c || world.banishes <= 0 || (c.type !== 'weapon' && c.type !== 'passive')) return false;
    world.banishes--;
    world.banished.add(c.id);
    world.choices = rollChoices(world);
    return true;
}
