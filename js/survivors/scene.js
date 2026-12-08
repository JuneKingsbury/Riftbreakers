// The Rift Horde stage scene (a SceneManager scene). Steps the sim at a fixed rate from the
// frame clock, draws it, and runs the HUD, level-up picks, pause and the end of the stage.
// Leaving it (quit, or a button on the results) calls onLeave('menu' | 'again' | 'title').
import { Modal, BTN, BTN_GOLD, esc, titleCase } from '../run/ui-kit.js';
import { Sound } from '../audio/sound.js';
import { isTouch } from '../ui/layout.js';
import { STEP, WEAPON_MAX_LEVEL, MAX_WEAPONS, MAX_PASSIVES } from './data/economy.js';
import { PASSIVES } from './data/passives.js';
import { weaponTip, passiveTip } from './ui/tips.js';
import { WEAPONS } from './data/weapons.js';
import { heroAppearance } from './data/heroes.js';
import { createWorld, step, setView, endStage } from './sim/world.js';
import { applyChoice, rerollChoices, banishChoice } from './sim/progression.js';
import { Renderer2D } from './render/renderer2d.js';
import { InputState } from './input.js';
import { Hud, formatTime } from './ui/hud.js';
import { LevelUpPicker } from './ui/levelup.js';
import { installStyles, paintIcons } from './ui/style.js';
import { BossCard } from './ui/boss-card.js';
import { barHtml } from '../ui/bar-fx.js';
import { recordRun, loadOptions, saveOption } from './save.js';

const MAX_STEPS_PER_FRAME = 5;      // at 1x; at 2x the frame may take twice as many
/** The game speeds the speed button cycles through. */
export const SPEEDS = [1, 2];

export class SurvivorsScene {
    /**
     * @param {object} o  { classKey, realmId, meta (shop ranks), seed, onLeave(where, result) }
     */
    constructor({ classKey, realmId, meta = {}, seed = Date.now() >>> 0, onLeave }) {
        this.opts = { classKey, realmId, meta, seed };
        this.onLeave = onLeave;
        this.world = null;
        this.paused = false;
        this.acc = 0;
        this.last = 0;
        this.ended = false;
    }

    enter(container, skin, sm) {
        this.sm = sm;
        this.skin = skin;
        installStyles();
        container.style.position = 'relative';
        container.innerHTML = '';
        const root = document.createElement('div');
        root.className = 'rh-root';
        const canvas = document.createElement('canvas');
        canvas.className = 'rh-canvas';
        root.appendChild(canvas);
        container.appendChild(root);
        this.root = root;

        const o = this.opts;
        this.world = createWorld({ seed: o.seed, classKey: o.classKey, realmId: o.realmId, meta: o.meta });
        this.renderer = new Renderer2D(canvas, skin, this.world, heroAppearance(o.classKey));
        this.input = new InputState(canvas, {
            onPause: () => this.togglePause(),
            onPick: (i) => this.picker.pick(i),
            blocked: () => this.paused || this.picker.isOpen || this.ended,
            onLostFocus: () => { if (!this.picker.isOpen && !this.ended) this.pause(); },
            follow: loadOptions().stickFollow,
            onSpeed: () => this.toggleSpeed(),
        });
        this.speed = SPEEDS.includes(loadOptions().speed) ? loadOptions().speed : 1;
        this.hud = new Hud(root, skin, { onPause: () => this.togglePause(), onSpeed: () => this.toggleSpeed(), speed: this.speed, touch: isTouch() });
        this.picker = new LevelUpPicker(root, skin, {
            onPick: (i) => { applyChoice(this.world, i); this._syncPicker(); },
            onReroll: () => { rerollChoices(this.world); this._syncPicker(true); },
            onBanish: (i) => { banishChoice(this.world, i); this._syncPicker(true); },
        });
        this.bossCard = new BossCard(root);
        this.renderer.fx.onBoss = (ev) => {
            const n = this.world.boss?.phases.length ?? 0;
            const v = ev.e ? this.renderer.bank.kind(ev.e.k, 0) : null;
            this.bossCard.show({ name: ev.name, sub: n ? `${n + 1} phases` : 'The master of this realm', sprite: v?.img ?? null });
        };
        this.renderer.fx.onEvolve = (ev) => {
            const img = this.skin?.getSprite('effects', WEAPONS[ev.id].icon);
            this.bossCard.show({ name: `${ev.name}!`, sub: `${ev.fromName} has evolved`, sprite: img ?? null, tone: 'gold' });
        };
        this.modal = new Modal(400);
        this._onResize = () => this._fit();
        window.addEventListener('resize', this._onResize);
        window.addEventListener('orientationchange', this._onResize);
        this._fit();
        Sound.playMusic([`expedition_${this.world.waves.music}`, 'expedition']);
    }

    _fit() {
        const v = this.renderer.resize();
        setView(this.world, v.hw, v.hh);
    }

    // Shows, refreshes or hides the level-up cards to match the world.
    _syncPicker(redraw = false) {
        const w = this.world;
        if (w.choices && (redraw || !this.picker.isOpen || this.picker.choices !== w.choices)) {
            this.input.release();
            this.picker.show(w, w.choicesFrom === 'chest' ? 'Treasure!' : 'Level up!');
        } else if (!w.choices && this.picker.isOpen) {
            this.picker.close();
            this.last = 0;          // don't count the time spent choosing
        }
    }

    exit() {
        window.removeEventListener('resize', this._onResize);
        window.removeEventListener('orientationchange', this._onResize);
        this.input?.destroy();
        this.hud?.destroy();
        this.bossCard?.hide();
        this.picker?.close();
        this.modal?.destroy();
        this.root?.remove();
    }

    resume() { /* nothing is pushed over a stage */ }

    isBusy() { return !this.paused && !this.ended; }

    pause() {
        if (this.paused || this.ended) return;
        this.paused = true;
        this.input.release();
        const w = this.world, h = w.hero;
        // Each weapon and passive is a row with its tip (what it does, its stats, the next level):
        // hover with a mouse, or hold with a finger.
        const row = (icon, name, level, max, tip, evolved = false) => `<div class="rh-build-row${evolved ? ' evolved' : ''}" data-tip="${esc(tip)}">
                <canvas data-icon="${esc(icon)}"></canvas><span class="nm">${esc(name)}</span>
                <span class="pips">${evolved ? '★ evolved' : `${'●'.repeat(level)}<span style="color:#445">${'○'.repeat(Math.max(0, max - level))}</span>`}</span></div>`;
        const weapons = h.weapons.map(x => row(WEAPONS[x.id].icon, WEAPONS[x.id].name, x.level, WEAPON_MAX_LEVEL,
            weaponTip(x.id, x.level, x.stats, h.passives.map(p => p.id)), WEAPONS[x.id].evolved)).join('');
        const passives = h.passives.map(p => row(PASSIVES[p.id].icon, PASSIVES[p.id].name, p.level, PASSIVES[p.id].max, passiveTip(p.id, p.level, h.weapons.map(x => x.id)))).join('');
        const body = this.modal.show(`
            <div style="color:#ffcc44;font-weight:bold;font-size:18px;margin-bottom:8px;">Paused</div>
            <div style="color:#99a;font-size:11px;margin-bottom:10px;">${formatTime(w.t)} · Level ${h.level} · ${w.kills} defeated</div>
            <div class="rh-build-head">Weapons <span>${h.weapons.length}/${MAX_WEAPONS}</span></div>
            ${weapons}
            <div class="rh-build-head">Passives <span>${h.passives.length}/${MAX_PASSIVES}</span></div>
            ${passives || '<div style="color:#667;font-size:11px;padding:2px 6px;">None yet.</div>'}
            <div style="color:#667;font-size:10px;margin:6px 0 10px;">${isTouch() ? 'Hold' : 'Hover over'} one to see what it does.</div>
            <label class="rh-option" data-tip="${esc('Touch joystick\nOff: the joystick stays where your finger first lands.\nOn: it follows your finger when you drag past its edge.')}">
                <input type="checkbox" data-opt="stickFollow" ${this.input.follow ? 'checked' : ''}> Joystick follows your finger</label>
            <button data-a="resume" style="${BTN}${BTN_GOLD}text-align:center;font-weight:bold;">Resume</button>
            <button data-a="quit" style="${BTN}text-align:center;margin-top:6px;color:#f99;">Give up (keep gold earned)</button>`,
        { width: 340, onClose: () => this._unpause() });
        paintIcons(body, this.skin);
        body.querySelector('.rk-close')?.remove();     // Resume does that (and Esc still closes)
        body.querySelector('[data-opt="stickFollow"]')?.addEventListener('change', (e) => {
            this.input.follow = e.target.checked;
            saveOption('stickFollow', e.target.checked);
        });
        body.querySelector('[data-a="resume"]').addEventListener('click', () => this.modal.close());
        body.querySelector('[data-a="quit"]').addEventListener('click', () => {
            this.modal.close();
            this._end(true);
        });
    }

    _unpause() {
        this.paused = false;
        this.last = 0;
    }

    /** Switches between normal and double speed (the sim steps twice as often; nothing else changes). */
    toggleSpeed() {
        if (this.ended) return;
        this.speed = SPEEDS[(SPEEDS.indexOf(this.speed) + 1) % SPEEDS.length];
        saveOption('speed', this.speed);
        this.hud.setSpeed(this.speed);
    }

    togglePause() {
        if (this.ended || this.picker.isOpen) return;
        if (this.paused) this.modal.close(); else this.pause();
    }

    render(now) {
        if (!this.world) return;
        if (!this.last) this.last = now;
        let dt = Math.min(250, now - this.last) / 1000;
        this.last = now;
        const w = this.world;
        if (!this.paused && !w.choices && !this.ended) {
            this.acc += dt * this.speed;
            let n = 0;
            const input = this.input.read();
            const maxSteps = MAX_STEPS_PER_FRAME * this.speed;
            while (this.acc >= STEP && n < maxSteps) {
                step(w, input);
                this.acc -= STEP;
                n++;
                if (w.choices || w.over) break;
            }
            if (n === maxSteps) this.acc = Math.min(this.acc, STEP);
        } else {
            this.acc = 0;
        }
        const alpha = (this.paused || w.choices) ? 1 : Math.min(1, this.acc / STEP);
        this.renderer.draw(now, alpha, this.input);
        this.hud.update(w, this.renderer.fx, now);
        this._syncPicker();
        if (w.over && !this.ended) this._end(false);
    }

    // The stage is over: bank the gold and show what happened.
    _end(gaveUp) {
        if (this.ended) return;
        this.ended = true;
        const w = this.world;
        if (gaveUp && !w.over) endStage(w, false);
        this.picker.close();
        const r = w.result;
        const { meta, unlocked, firstClear, discovered } = recordRun(r);
        Sound.playSfx(r.cleared ? 'promote' : 'party_down');
        const total = r.weapons.reduce((s, x) => s + x.damage, 0) || 1;
        const rows = [...r.weapons].sort((a, b) => b.damage - a.damage).map(x => `
            <div style="display:flex;gap:8px;align-items:center;margin:2px 0;">
                <span style="flex:1">${esc(WEAPONS[x.id].name)} <span style="color:#fc8">${WEAPONS[x.id].evolved ? '★' : `Lv ${x.level}`}</span></span>
                <span style="width:90px;">${barHtml(x.damage / total, '#c84', 'height:6px;background:#111;box-shadow:0 0 0 1px #000;')}</span>
                <span style="width:54px;text-align:right;color:#aab">${x.damage.toLocaleString()}</span>
            </div>`).join('');
        const body = this.modal.show(`
            <div style="color:${r.cleared ? '#7f7' : '#f77'};font-weight:bold;font-size:20px;margin-bottom:4px;">${r.cleared ? 'Realm cleared!' : 'Fallen'}</div>
            <div style="color:#99a;font-size:11px;margin-bottom:10px;">${esc(titleCase(r.classKey))} in ${esc(w.waves.name)}</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;font-size:12px;margin-bottom:10px;">
                <span>Survived</span><span style="text-align:right">${formatTime(r.time)}</span>
                <span>Level</span><span style="text-align:right">${r.level}</span>
                <span>Defeated</span><span style="text-align:right">${r.kills}</span>
                <span>Elites</span><span style="text-align:right">${r.elites}</span>
                <span style="color:#fc8">Gold earned</span><span style="text-align:right;color:#fc8">◆ ${r.gold} <span style="color:#776">(${meta.gold} total)</span></span>
            </div>
            ${unlocked ? `<div style="color:#7cf;font-size:12px;margin-bottom:4px;">A new realm is open!</div>` : ''}
            ${firstClear ? `<div style="color:#7f7;font-size:12px;margin-bottom:4px;">✓ First clear of this realm as the ${esc(titleCase(r.classKey))}.</div>` : ''}
            ${discovered.length ? `<div style="color:#ffd84a;font-size:12px;margin-bottom:4px;">★ New in your collection: ${discovered.map(id => esc(WEAPONS[id].name)).join(', ')}</div>` : ''}
            <div style="height:4px"></div>
            <div style="font-size:11px;color:#889;margin-bottom:4px;">Damage by weapon</div>
            <div style="font-size:11px;margin-bottom:12px;">${rows}</div>
            <button data-a="again" style="${BTN}${BTN_GOLD}text-align:center;font-weight:bold;">Play again</button>
            <button data-a="menu" style="${BTN}text-align:center;margin-top:6px;">Heroes and shop</button>
            <button data-a="title" style="${BTN}text-align:center;margin-top:6px;color:#999;">Back to title</button>`,
        { width: 360, dismissible: false });
        const leave = (where) => { this.modal.close(); this.onLeave?.(where, r, this); };
        body.querySelector('[data-a="again"]').addEventListener('click', () => leave('again'));
        body.querySelector('[data-a="menu"]').addEventListener('click', () => leave('menu'));
        body.querySelector('[data-a="title"]').addEventListener('click', () => leave('title'));
    }
}

