// Scouting: what kind of fight is coming, so the party, stances and deploy can be chosen to
// answer it. Enemies are rolled only when a node is entered, so the map shows what a realm's
// fights of each kind tend to have (realmThreats); the briefing shows what this one has.
import { JOB_STATS, ABILITIES, baseKey } from '../tactical/data-registry.js';
import { realmEncounters } from './data/encounters.js';

/** The threats scouting knows about, in the order shown, with their advice. */
export const THREATS = {
    shove:   { label: 'shovers',     advice: 'Some of them shove: keep fragile members off ledges and away from pits.' },
    ranged:  { label: 'archers',     advice: 'Ranged-heavy: a Guardian in front draws fire, and Skirmishers can outrange them.' },
    caster:  { label: 'casters',     advice: 'Spellcasters: Protect covers magic too, and Veiled makes the next spell miss.' },
    healer:  { label: 'healers',     advice: 'They heal each other: Aggressive or Skirmisher members finish targets before they\'re mended.' },
    summon:  { label: 'summoners',   advice: 'Summoners: strike them before their creatures pile up.' },
};

function abilitiesOf(job) {
    return (JOB_STATS[job]?.abilities ?? []).map(baseKey).map(k => ABILITIES[k]).filter(Boolean);
}

/** Threat keys (THREATS) a roster has. */
export function rosterThreats(roster = []) {
    const out = new Set();
    let ranged = 0, casters = 0;
    for (const r of roster) {
        const abs = abilitiesOf(r.job);
        if (abs.some(a => a.shove)) out.add('shove');
        if (abs.some(a => a.isHeal)) out.add('healer');
        if (abs.some(a => a.isSummon)) out.add('summon');
        if (abs.some(a => a.basePower > 0 && a.type === 'physical' && (a.range ?? 1) >= 3)) ranged += 1;
        if (abs.some(a => a.basePower > 0 && a.type === 'magic')) casters += 1;
    }
    if (ranged >= 2) out.add('ranged');
    if (casters >= 2) out.add('caster');
    return Object.keys(THREATS).filter(k => out.has(k));
}

/** Threats that come up in at least a third of `realm`'s fights of `kind`. */
export function realmThreats(realm, kind) {
    const fights = realmEncounters(realm, kind);
    if (!fights.length) return [];
    const counts = {};
    for (const { def } of fights) for (const t of rosterThreats(def.roster)) counts[t] = (counts[t] ?? 0) + 1;
    return Object.keys(THREATS).filter(t => (counts[t] ?? 0) * 3 >= fights.length);
}

/** "Expect: archers, casters" for the map's hover text, or ''. */
export function threatLine(threats) {
    return threats.length ? `Expect: ${threats.map(t => THREATS[t].label).join(', ')}` : '';
}
