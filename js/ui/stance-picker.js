// The stance picker: one row of buttons that sets how a member fights when they follow their
// automatic behavior (STANCES in tactics default-scripts.js). Shown on the member screen and
// at deploy. A member with custom tactics follows those instead, and the picker says so.
import { STANCES, STANCE_KEYS } from '../tactical/ai/default-scripts.js';
import { hasCustomScript } from '../tactical/ai/script-store.js';

function esc(text) {
    return String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** The picker's HTML for `member`. `compact` drops the description line (deploy screen). */
export function stanceHtml(member, { compact = false } = {}) {
    const current = STANCES[member.stance] ? member.stance : 'auto';
    const custom = hasCustomScript(member.name);
    const buttons = STANCE_KEYS.map(k => {
        const on = k === current;
        return `<button data-stance="${k}" data-member-name="${esc(member.name)}" data-tip="${esc(`${STANCES[k].name}\n${STANCES[k].desc}`)}"
            style="padding:2px 7px;font-family:inherit;font-size:10px;border-radius:3px;cursor:pointer;white-space:nowrap;
            background:${on ? '#1d2a44' : '#111'};border:1px solid ${on ? '#7af' : '#334'};color:${on ? '#cdf' : '#889'};">${STANCES[k].name}</button>`;
    }).join('');
    const note = custom
        ? `<div style="color:#c96;font-size:10px;margin-top:3px;">Follows custom tactics, so the stance has no effect. Reset their tactics to use it.</div>`
        : compact ? '' : `<div style="color:#778;font-size:10px;margin-top:3px;line-height:1.4;">${esc(STANCES[current].desc)}</div>`;
    return `<div data-stance-row style="margin:${compact ? '3px 0 0' : '0 0 10px'};${custom ? 'opacity:0.7;' : ''}">
        ${compact ? '' : `<div style="color:#fc8;font-size:10px;text-transform:uppercase;margin-bottom:4px;">Stance</div>`}
        <div style="display:flex;flex-wrap:wrap;gap:3px;">${buttons}</div>${note}</div>`;
}

/** Wires every picker inside `root`: clicking a stance calls onPick(memberName, stance). */
export function wireStancePickers(root, onPick) {
    root.querySelectorAll('[data-stance]').forEach(b => b.addEventListener('click', (e) => {
        e.stopPropagation();
        onPick(b.dataset.memberName, b.dataset.stance);
    }));
}
