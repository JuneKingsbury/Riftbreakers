// What learning a skill (or promoting) changes in a member's automatic behavior: the tactics
// rules it adds, from the same autoScriptFor the battle uses. Shown beside each skill to learn,
// so picking a skill reads as picking what the member will do.
import { autoScriptFor } from '../tactical/ai/default-scripts.js';
import { abilitiesForMember } from '../tactical/ai/party.js';
import { hasCustomScript } from '../tactical/ai/script-store.js';

const labels = (job, abilities, stance) => new Set(autoScriptFor(job, abilities, stance).rules.map(r => r.label));

/**
 * Rule labels `member` would gain by also having `extra` ability keys, or as `job` (a
 * promotion). Empty for a member on custom tactics: their rules don't change on their own.
 */
export function addedRules(member, { extra = [], job = member.job } = {}) {
    if (hasCustomScript(member.name)) return [];
    const have = abilitiesForMember(member);
    const before = labels(member.job, have, member.stance);
    return [...labels(job, [...have, ...extra], member.stance)].filter(l => !before.has(l));
}

/** A small line for the skills screen: "Will now: Heal the most wounded ally", or ''. */
export function addedRulesHtml(member, opts, esc) {
    const added = addedRules(member, opts);
    if (!added.length) return '';
    return `<div style="color:#8ab;font-size:10px;line-height:1.4;margin-top:1px;">▶ Will now: ${added.map(esc).join('; ')}</div>`;
}
