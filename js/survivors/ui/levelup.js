// The level-up pick: three cards over the paused stage. Click or tap a card, or press 1-3.
// Cards ignore input for a moment after they appear, so a thumb still steering (or a key held
// down) doesn't take one by accident. Upright phones get stacked full-width cards (style.js).
import { esc, hideTip } from '../../run/ui-kit.js';
import { WEAPON_MAX_LEVEL } from '../data/economy.js';
import { PASSIVES } from '../data/passives.js';
import { paintIcons } from './style.js';
import { WEAPONS, weaponStats } from '../data/weapons.js';
import { weaponTip, passiveTip } from './tips.js';

export const PICK_LOCK_MS = 350;

export class LevelUpPicker {
    constructor(root, skin, { onPick, onReroll, onBanish }) {
        this.root = root;
        this.skin = skin;
        this.hooks = { onPick, onReroll, onBanish };
        this.el = null;
        this.openedAt = 0;
        this.choices = null;
        this.banishMode = false;
    }

    get isOpen() { return !!this.el; }

    show(world, title = 'Level up!') {
        this.close();
        this.choices = world.choices;
        this.banishMode = false;
        this.openedAt = performance.now();
        const el = document.createElement('div');
        el.className = 'rh-pick locked';
        el.addEventListener('pointerdown', (e) => e.stopPropagation());
        const cards = this.choices.map((c, i) => {
            const max = c.type === 'weapon' ? WEAPON_MAX_LEVEL : c.type === 'passive' ? PASSIVES[c.id].max : 0;
            const lv = c.isNew ? '<span class="lv new">NEW</span>' : max ? `<span class="lv">Level ${c.level}${c.level === max ? ' (max)' : ''}</span>` : '';
            const kind = c.type === 'weapon' ? 'Weapon' : c.type === 'passive' ? 'Passive' : '';
            // The tip shows the full picture at the level the card would give.
            const tip = c.type === 'weapon' ? weaponTip(c.id, c.level, weaponStats(WEAPONS[c.id], c.level, world.hero.mods))
                : c.type === 'passive' ? passiveTip(c.id, c.level) : '';
            return `<button class="rh-card" data-i="${i}"${tip ? ` data-tip="${esc(tip)}"` : ''}>
                <canvas class="ic" data-icon="${esc(c.icon)}"></canvas>
                <div class="body"><span class="nm">${esc(c.name)}</span>${lv}
                    <span class="tx">${kind ? `<span style="color:#778">${kind}.</span> ` : ''}${esc(c.text)}</span></div>
                <span class="key">[${i + 1}]</span></button>`;
        }).join('');
        el.innerHTML = `<h2>${esc(title)}</h2><div class="rh-cards">${cards}</div>
            <div class="rh-pick-tools">
                ${world.rerolls > 0 ? `<button data-t="reroll">Reroll (${world.rerolls})</button>` : ''}
                ${world.banishes > 0 ? `<button data-t="banish">Banish (${world.banishes})</button>` : ''}
            </div>`;
        paintIcons(el, this.skin);
        el.querySelectorAll('.rh-card').forEach(b => b.addEventListener('click', () => this.pick(Number(b.dataset.i))));
        el.querySelector('[data-t="reroll"]')?.addEventListener('click', () => this.hooks.onReroll?.());
        el.querySelector('[data-t="banish"]')?.addEventListener('click', (e) => {
            this.banishMode = !this.banishMode;
            e.currentTarget.textContent = this.banishMode ? 'Pick a card to banish' : `Banish (${world.banishes})`;
        });
        this.root.appendChild(el);
        this.el = el;
        setTimeout(() => this.el === el && el.classList.remove('locked'), PICK_LOCK_MS);
    }

    /** Takes card `i` (from a click, a tap or keys 1-3), once the lock has passed. */
    pick(i) {
        if (!this.el || performance.now() - this.openedAt < PICK_LOCK_MS) return;
        if (!this.choices?.[i]) return;
        if (this.banishMode) { this.hooks.onBanish?.(i); return; }
        this.hooks.onPick?.(i);
    }

    close() {
        if (this.el) hideTip();          // a card's tip would outlive the card under the pointer
        this.el?.remove();
        this.el = null;
        this.choices = null;
    }
}
