// The Rift Horde HUD: XP bar, timer, level, kills, gold so far, the weapon and passive slots,
// the boss's health and the big banners. DOM over the canvas, updated only when a value changes.
import { esc } from '../../run/ui-kit.js';
import { WEAPONS } from '../data/weapons.js';
import { PASSIVES } from '../data/passives.js';
import { runGold } from '../data/economy.js';
import { paintIcons } from './style.js';
import { drainBar } from '../../ui/bar-fx.js';
import { HP_BAR_COLORS } from '../../tactical/fx-presets.js';

// The main game's XP blue (run/ui-kit.js xpBar).
const XP_COLOR = '#7bf';

export function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export class Hud {
    constructor(root, skin, { onPause, onSpeed, speed = 1, touch }) {
        this.skin = skin;
        this.el = document.createElement('div');
        this.el.className = 'rh-hud';
        this.el.innerHTML = `
            <div class="rh-xp bar-fx-track"><b class="bar-fx-ghost"></b><i class="bar-fx"></i><span></span></div>
            <div class="rh-row">
                <span class="rh-stat" data-k="level"></span>
                <span class="rh-stat" data-k="kills"></span>
                <span class="rh-time" data-k="time">0:00</span>
                <span class="rh-stat" data-k="gold"></span>
                <span style="width:76px"></span>
            </div>
            <div class="rh-slots"></div>
            <div class="rh-boss"><div class="n"></div><div class="bar bar-fx-track"><b class="bar-fx-ghost"></b><i class="bar-fx"></i></div></div>`;
        root.appendChild(this.el);
        this.pauseBtn = document.createElement('button');
        this.pauseBtn.className = 'rh-pause-btn';
        this.pauseBtn.textContent = 'II';
        this.pauseBtn.title = 'Pause (Esc)';
        this.pauseBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
        this.pauseBtn.addEventListener('click', () => onPause());
        root.appendChild(this.pauseBtn);
        // Game speed: 1x or 2x, a tap (or F) switches.
        this.speedBtn = document.createElement('button');
        this.speedBtn.className = 'rh-pause-btn rh-speed-btn';
        this.speedBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
        this.speedBtn.addEventListener('click', () => onSpeed?.());
        root.appendChild(this.speedBtn);
        this.setSpeed(speed);
        this.banner = document.createElement('div');
        this.banner.className = 'rh-banner';
        root.appendChild(this.banner);
        this.hint = document.createElement('div');
        this.hint.className = 'rh-hint';
        this.hint.textContent = touch ? 'Touch and drag anywhere to move. Your weapons fire on their own.'
            : 'Move with WASD or the arrow keys. Your weapons fire on their own. Esc pauses, F doubles the speed.';
        root.appendChild(this.hint);
        this._last = {};
        this._bannerKey = '';
    }

    /** Shows the current game speed on its button (lit up at 2x). */
    setSpeed(speed) {
        this.speedBtn.textContent = `${speed}×`;
        this.speedBtn.title = speed > 1 ? 'Back to normal speed (F)' : 'Double speed (F)';
        this.speedBtn.classList.toggle('on', speed > 1);
    }

    _set(key, el, text) {
        if (this._last[key] === text) return;
        this._last[key] = text;
        el.textContent = text;
    }

    update(world, fx, now) {
        const h = world.hero;
        const q = (k) => this.el.querySelector(`[data-k="${k}"]`);
        const pct = Math.min(100, h.xp / h.xpNext * 100);
        const xpKey = pct.toFixed(1);
        if (this._last.xp !== xpKey) {
            this._last.xp = xpKey;
            // A level-up empties the bar: let it snap rather than drain a ghost back from full.
            const fill = this.el.querySelector('.rh-xp i'), ghost = this.el.querySelector('.rh-xp b');
            if (this._last.level !== h.level) { delete fill.dataset.pct; this._last.level = h.level; }
            drainBar(fill, ghost, pct, XP_COLOR);
        }
        this._set('lv', this.el.querySelector('.rh-xp span'), `LV ${h.level}`);
        this._set('level', q('level'), `♥ ${Math.max(0, Math.ceil(h.hp))}/${h.maxHp}`);
        this._set('kills', q('kills'), `☠ ${world.kills}`);
        this._set('time', q('time'), formatTime(world.t));
        const gold = runGold({ time: world.t, kills: world.kills, elites: world.elitesKilled, cleared: false }) + world.bonusGold;
        this._set('gold', q('gold'), `◆ ${Math.round(gold * h.mods.greed)}`);

        const slotKey = h.weapons.map(w => w.id + w.level).join() + '|' + h.passives.map(p => p.id + p.level).join();
        if (this._last.slots !== slotKey) {
            this._last.slots = slotKey;
            const box = this.el.querySelector('.rh-slots');
            box.innerHTML = h.weapons.map(w => `<div class="rh-slot${WEAPONS[w.id].evolved ? ' evo' : ''}"><canvas data-icon="${WEAPONS[w.id].icon}"></canvas><b>${WEAPONS[w.id].evolved ? '★' : w.level}</b></div>`).join('')
                + (h.passives.length ? '<div style="width:6px"></div>' : '')
                + h.passives.map(p => `<div class="rh-slot p"><canvas data-icon="${PASSIVES[p.id].icon}"></canvas><b>${p.level}</b></div>`).join('');
            paintIcons(box, this.skin);
        }

        const boss = world.bossEnemy;
        const bossBox = this.el.querySelector('.rh-boss');
        if (boss?.alive) {
            bossBox.style.display = 'block';
            this._last.bossShown = true;
            this._set('bossName', bossBox.querySelector('.n'), world.boss.name);
            const bp = (Math.max(0, boss.hp) / boss.maxHp * 100).toFixed(1);
            if (this._last.boss !== bp) { this._last.boss = bp; drainBar(bossBox.querySelector('i'), bossBox.querySelector('b'), Number(bp), HP_BAR_COLORS.enemy); }
        } else if (this._last.bossShown !== false) {
            bossBox.style.display = 'none';
            this._last.bossShown = false;
        }

        // Banners from the effects layer: the newest that is still showing.
        const b = fx.banners.filter(x => now - x.born < x.ms).at(-1);
        const key = b ? b.text + b.born : '';
        if (key !== this._bannerKey) {
            this._bannerKey = key;
            this.banner.innerHTML = b ? `<div style="color:${b.color}">${esc(b.text)}</div>${b.sub ? `<small>${esc(b.sub)}</small>` : ''}` : '';
        }
        if (b) this.banner.style.opacity = String(Math.min(1, (b.ms - (now - b.born)) / 400));
        if (world.t > 6 && this.hint.style.opacity !== '0') this.hint.style.opacity = '0';
    }

    destroy() {
        this.el.remove();
        this.pauseBtn.remove();
        this.speedBtn.remove();
        this.banner.remove();
        this.hint.remove();
    }
}
