// Rift Arena planning screen: the 3D board (your half, the bench behind it and the next
// opponent's lineup in the far half) with the shop overlay. Fights reuse the main game's
// BattleScene with arena units on an arena map.
import { BattleView3D, showViewError } from '../tactical/battle-view3d.js';
import { PreviewBattle } from '../tactical/preview-battle.js';
import { BattleScene } from '../tactical/battle-scene.js';
import { standZ, cellKey } from '../tactical/battle-map.js';
import { viewState } from '../tactical/view-state.js';
import { attachTouchGestures } from '../tactical/touch-gestures.js';
import { Sound } from '../audio/sound.js';
import { Modal, BTN, BTN_GOLD, esc, drawSprites } from '../run/ui-kit.js';
import { ITEM_BY_ID } from './data/items.js';
import { UNIT_BY_ID } from './data/units.js';
import { TRAITS } from './data/traits.js';
import { PLAYER_ROWS, BENCH_SLOTS, ARENA_W, TROPHIES_TO_WIN, FIGHT_TIME_LIMIT_MS, sellValue } from './data/economy.js';
import { generateArena, BENCH_ROW } from './arena.js';
import { makeUnit, boardToUnits, buildFight } from './build.js';
import { outcomeOf } from './sim.js';
import { activeTraits } from './synergy.js';
import * as S from './state.js';
import { saveRun, clearRun, recordRun, loadSpeed, saveSpeed } from './save.js';
import { ShopUI, itemBadge } from './shop-ui.js';
import { isTouch } from '../ui/layout.js';

const PAN_THRESHOLD = 5;

export class ShopScene {
    // state: the run (state.js). opts.onNewRun(): start over after a finished run.
    constructor(state, opts = {}) {
        this._s = state;
        this._opts = opts;
        this._selected = null;     // uid
        this._pickedItem = null;   // inventory index of an item waiting for a unit to go on
        this._views = new Map();   // uid → preview unit
    }

    enter(containerEl, skinManager, sceneManager) {
        this._container = containerEl;
        this._skin = skinManager;
        this._sm = sceneManager;
        this._stopped = false;
        this._build();
    }

    // Back from a fight: the board is rebuilt for the new round (or the run's end is shown).
    resume(containerEl, skinManager, sceneManager) {
        this.enter(containerEl, skinManager, sceneManager);
        if (this._s.phase === 'over') this._showRunEnd();
    }

    exit() {
        this._stopped = true;
        this._removeListeners();
        this._ui?.destroy();
        this._ui = null;
        this._modal?.destroy();
        this._modal = null;
        this._renderer?.dispose();
        this._renderer = null;
        document.getElementById('game-container')?.classList.remove('tactical-mode');
        this._container.innerHTML = '';
        this._views.clear();
    }

    isBusy() {
        return !this._stopped && (this._renderer?.isBusy(this._preview?.units ?? []) ?? false);
    }

    render(now) {
        if (this._stopped || !this._renderer) return;
        const ins = this._ui?.insets() ?? { left: 0, right: 0, top: 0, bottom: 0 };
        this._renderer.setInsets(ins.left, ins.right, ins.top, ins.bottom);
        // The view's camera buttons sit just under the overlay's top panels.
        const compass = this._container.querySelector('.tac3d-compass');
        if (compass && compass.dataset.top !== String(ins.top)) {
            compass.dataset.top = String(ins.top);
            compass.style.setProperty('top', `${ins.top + 8}px`, 'important');
        }
        this._renderer.render(this._preview, now);
    }

    // ---- Setup ----

    _build() {
        const s = this._s;
        const containerEl = this._container;
        containerEl.innerHTML = '';
        containerEl.style.position = 'relative';
        document.getElementById('game-container')?.classList.add('tactical-mode');
        Sound.playMusic('expedition');

        const opp = s.opponent;
        this._map = generateArena(opp?.layout ?? 'flat', opp?.theme ?? 'kingdom_outskirts', { bench: true });
        this._preview = new PreviewBattle(this._map, []);
        this._views.clear();
        this._oppUnits = null;
        try {
            this._renderer = new BattleView3D(containerEl, this._skin);
        } catch (err) {
            this._stopped = true;
            showViewError(containerEl, err, () => this._sm.pop());
            return;
        }
        this._renderer.showFreeCameraButton(false);
        this._renderer.onCenterRequest = () => this._renderer.fitToMap();
        this._renderer.fitToMap();
        this._ui = new ShopUI(containerEl, this._skin, {
            buy: (i) => this._act(S.buy(this._s, i), 'buy'),
            freeze: (i) => this._act(S.toggleFreeze(this._s, i), 'freeze'),
            reroll: () => this._act(S.reroll(this._s), 'reroll'),
            buyXp: () => this._act(S.buyXp(this._s), 'xp'),
            sell: () => this._sellSelected(),
            fillBoard: () => { S.fillBoard(this._s); this._refresh(); },
            fight: () => this._fight(),
            quit: () => this._quit(),
            help: () => this._showHelp(),
            hoverShop: (i) => this._hoverShop(i),
            deselect: () => this._select(null),
            item: (i) => this._itemClicked(i),
            unequip: (slot) => this._unequip(slot),
        });
        this._attachInput();
        this._refresh();
        if (s.itemOffer && s.phase !== 'over') this._showItemOffer();
    }

    // ---- Units on the board ----

    // Where an arena unit stands on the planning map: its board tile, or its bench slot.
    _tileOf(entry, benchIndex = null) {
        const x = benchIndex != null ? benchIndex : entry.x;
        const y = benchIndex != null ? BENCH_ROW : entry.y;
        return { x, y, z: standZ(this._map, x, y) };
    }

    _syncUnits() {
        const s = this._s;
        const live = new Set();
        const place = (entry, benchIndex) => {
            live.add(entry.uid);
            let u = this._views.get(entry.uid);
            if (!u || u.arena.star !== entry.star) {
                const t = this._tileOf(entry, benchIndex);
                u = makeUnit(entry, 'player', t.x, t.y);
                u.z = t.z;
                faceNorth(u);
                this._views.set(entry.uid, u);
            }
            const t = this._tileOf(entry, benchIndex);
            u.x = t.x; u.y = t.y; u.z = t.z;
            u.arena.uid = entry.uid;
            return u;
        };
        const mine = [
            ...s.board.map(e => place(e, null)),
            ...s.bench.map((e, i) => (e ? place(e, i) : null)).filter(Boolean),
        ];
        for (const uid of [...this._views.keys()]) if (!live.has(uid)) this._views.delete(uid);
        // The next opponent, as it will line up.
        if (!this._oppUnits) {
            this._oppUnits = boardToUnits(s.opponent?.board ?? [], 'enemy');
            for (const u of this._oppUnits) { u.z = standZ(this._map, u.x, u.y); faceSouth(u); }
        }
        this._preview.units = [...mine, ...this._oppUnits];
    }

    _refresh() {
        if (!this._ui) return;
        if (this._selected != null && !S.findUnit(this._s, this._selected)) this._selected = null;
        this._syncUnits();
        this._highlight();
        if (this._pickedItem != null && !this._s.items?.[this._pickedItem]) this._pickedItem = null;
        this._ui.update(this._s, { selectedUid: this._selected, pickedItem: this._pickedItem });
        this._inspectSelected();
    }

    _zoneKeys() {
        const keys = new Set();
        for (const y of PLAYER_ROWS) for (let x = 0; x < ARENA_W; x++) {
            const z = standZ(this._map, x, y);
            if (z != null) keys.add(cellKey(x, y, z));
        }
        for (let x = 0; x < BENCH_SLOTS; x++) keys.add(cellKey(x, BENCH_ROW, standZ(this._map, x, BENCH_ROW)));
        return keys;
    }

    _highlight(hoverTile = null) {
        const p = this._preview;
        const active = this._selected != null || this._drag?.active;
        p.moveRange = active ? this._zoneKeys() : new Set();
        const sel = this._selected != null ? this._views.get(this._selected) : null;
        p.hitPreview = new Set(sel ? [cellKey(sel.x, sel.y, sel.z)] : []);
        p.aoePreview = new Set(hoverTile && active ? [cellKey(hoverTile.x, hoverTile.y, hoverTile.z)] : []);
        p.hoverTile = null;
    }

    // ---- Actions ----

    _act(result, kind) {
        if (!result.ok) {
            if (result.reason) this._ui.toast(result.reason);
            Sound.playSfx('miss');
            return;
        }
        if (kind === 'buy') {
            Sound.playSfx(result.merged?.length ? 'promote' : 'equip');
            const top = result.merged?.[result.merged.length - 1];
            if (top) this._ui.toast(`${UNIT_BY_ID[top.unitId].name} is now ${'★'.repeat(top.star)}!`);
            // A first unit goes straight onto the board, to show how it works.
            if (this._s.board.length === 0 && this._s.round === 1) S.fillBoard(this._s);
        } else if (kind === 'xp') {
            Sound.playSfx(result.levelUps ? 'level_up' : 'skill_learned');
            if (result.levelUps) this._ui.toast(`Level ${this._s.level}: ${S.boardCap(this._s)} units on the board.`);
        } else if (kind === 'freeze') {
            Sound.playSfx('spell_shield');
        }
        saveRun(this._s);
        this._refresh();
    }

    // ---- Items ----

    // An inventory item clicked: onto the selected unit, or held until a unit is clicked.
    _itemClicked(i) {
        if (this._selected != null) { this._equip(i, this._selected); return; }
        this._pickedItem = this._pickedItem === i ? null : i;
        Sound.playSfx('click');
        if (this._pickedItem != null) this._ui.toast(`Click a unit to give it the ${ITEM_BY_ID[this._s.items[i]].name}.`, 1600);
        this._refresh();
    }

    _equip(i, uid) {
        const r = S.equipItem(this._s, i, uid);
        this._pickedItem = null;
        if (!r.ok) { this._ui.toast(r.reason); Sound.playSfx('miss'); this._refresh(); return; }
        Sound.playSfx('equip');
        const at = S.findUnit(this._s, uid);
        this._ui.toast(`${ITEM_BY_ID[r.item].name} → ${UNIT_BY_ID[at.unit.unitId].name}`, 1200);
        // Show the unit that got it.
        this._selected = uid;
        saveRun(this._s);
        this._refresh();
    }

    _unequip(slot) {
        if (this._selected == null) return;
        const r = S.unequipItem(this._s, this._selected, slot);
        if (!r.ok) { this._ui.toast(r.reason); return; }
        Sound.playSfx('click');
        saveRun(this._s);
        this._refresh();
    }

    // The item pick: a pop-up that has to be answered (the round can't be fought until it is).
    _showItemOffer() {
        const offer = this._s.itemOffer;
        if (!offer) return;
        this._modal ??= new Modal(300);
        const major = offer.choices.some(id => ITEM_BY_ID[id].tier === 2);
        const card = (id, i) => {
            const it = ITEM_BY_ID[id];
            const suits = it.suits.map(r => `<span style="color:${TRAITS[r].color};">${esc(TRAITS[r].name)}</span>`).join(', ');
            return `<button data-pick="${i}" style="${BTN}flex:1;min-width:150px;display:flex;flex-direction:column;align-items:center;gap:6px;padding:10px 8px;text-align:center;">
                ${itemBadge(id, 32)}
                <b style="color:#fff;font-size:13px;">${esc(it.name)}</b>
                <span style="color:#ccd;font-size:11px;line-height:1.4;">${esc(it.desc)}</span>
                <span style="color:#889;font-size:10px;">Good on: ${suits}</span>
            </button>`;
        };
        const body = this._modal.show(`
            <div style="text-align:center;">
                <div style="color:#ffcc44;font-weight:bold;font-size:16px;margin-bottom:4px;">${major ? 'A Major Item!' : 'Choose an Item'}</div>
                <div style="color:#99a;font-size:11px;margin-bottom:10px;">Pick one. Give it to a unit to make it stronger in every fight; you can move it later.</div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;">${offer.choices.map(card).join('')}</div>
            </div>`, { width: 560, dismissible: false });
        drawSprites(body, [], this._skin);
        body.querySelectorAll('[data-pick]').forEach(btn => btn.addEventListener('click', () => {
            const r = S.chooseItem(this._s, Number(btn.dataset.pick));
            if (!r.ok) return;
            this._modal.close();
            Sound.playSfx('loot');
            // Straight into "click a unit" mode, unless there's nobody to give it to.
            const any = this._s.board.length || this._s.bench.some(Boolean);
            this._pickedItem = any ? this._s.items.length - 1 : null;
            this._ui.toast(any ? `Click a unit to give it the ${ITEM_BY_ID[r.item].name}.` : 'Item kept. Give it to a unit when you have one.', 2200);
            saveRun(this._s);
            this._refresh();
        }));
    }

    _sellSelected() {
        if (this._selected == null) return;
        this._sell(this._selected);
    }

    _sell(uid) {
        const r = S.sell(this._s, uid);
        if (!r.ok) return;
        Sound.playSfx('loot');
        this._ui.toast(`Sold for ${r.gold} gold.`, 1200);
        if (this._selected === uid) this._selected = null;
        saveRun(this._s);
        this._refresh();
    }

    _moveTo(uid, tile) {
        const target = this._targetFor(tile);
        if (!target) return false;
        const r = S.move(this._s, uid, target);
        if (!r.ok) { this._ui.toast(r.reason); Sound.playSfx('miss'); return false; }
        Sound.playSfx('click');
        saveRun(this._s);
        return true;
    }

    _targetFor(tile) {
        if (!tile) return null;
        if (S.isPlayerTile(tile.x, tile.y)) return { board: true, x: tile.x, y: tile.y };
        if (tile.y === BENCH_ROW && tile.x < BENCH_SLOTS) return { bench: tile.x };
        return null;
    }

    // Own unit (uid) on a picked tile, or null.
    _uidAt(tile) {
        if (!tile) return null;
        if (tile.y === BENCH_ROW) return this._s.bench[tile.x]?.uid ?? null;
        return this._s.board.find(u => u.x === tile.x && u.y === tile.y)?.uid ?? null;
    }

    _oppAt(tile) {
        return tile ? this._oppUnits?.find(u => u.x === tile.x && u.y === tile.y) ?? null : null;
    }

    // ---- Inspect ----

    _infoFor(uid) {
        const at = S.findUnit(this._s, uid);
        if (!at) return null;
        let unit;
        if (at.where === 'board') {
            const units = boardToUnits(this._s.board, 'player');
            unit = units[this._s.board.indexOf(at.unit)];
        } else unit = makeUnit(at.unit, 'player', 0, 0);
        return { entry: at.unit, unit, side: 'mine' };
    }

    _inspectSelected() {
        this._ui.showInspect(this._selected != null ? this._infoFor(this._selected) : null);
    }

    _hoverShop(slot) {
        const card = slot != null ? this._s.shop[slot] : null;
        if (!card) { this._inspectSelected(); return; }
        const entry = { unitId: card.unitId, star: 1 };
        this._ui.showInspect({ entry, unit: makeUnit(entry, 'player', 0, 0), side: 'shop' });
    }

    _hoverTile(tile) {
        const uid = this._uidAt(tile);
        if (uid != null) { this._ui.showInspect(this._infoFor(uid)); return; }
        const opp = this._oppAt(tile);
        if (opp) {
            const entry = { unitId: opp.arena.unitId, star: opp.arena.star, uid: `opp${opp.id}`, items: opp.arena.items };
            this._ui.showInspect({ entry, unit: opp, side: 'theirs' });
            return;
        }
        this._inspectSelected();
    }

    // ---- Input: click to select and place, or drag; drag empty ground to pan ----

    _pick(e) {
        return this._renderer.pickTile(e.clientX, e.clientY, this._map, this._preview.units);
    }

    _attachInput() {
        const c = this._renderer.canvas;
        this._detachTouch = attachTouchGestures(c, this._renderer);
        c.addEventListener('mousedown', this._onDown = (e) => this._mouseDown(e));
        c.addEventListener('contextmenu', this._onContext = (e) => { e.preventDefault(); this._select(null); });
        c.addEventListener('wheel', this._onWheel = (e) => { e.preventDefault(); this._renderer.zoomBy(e.deltaY > 0 ? -2 : 2); }, { passive: false });
        document.addEventListener('mousemove', this._onMove = (e) => this._mouseMove(e));
        document.addEventListener('mouseup', this._onUp = (e) => this._mouseUp(e));
        document.addEventListener('keydown', this._onKey = (e) => this._keyDown(e));
        document.addEventListener('keyup', this._onKeyUp = (e) => this._keyUp(e));
        // Turning a phone (or resizing the window) swaps the overlay layout and reframes the board.
        window.addEventListener('resize', this._onResize = () => {
            if (this._ui?.relayout()) this._renderer?.fitToMap();
        });
    }

    _removeListeners() {
        this._detachTouch?.();
        const c = this._renderer?.canvas;
        if (c) {
            c.removeEventListener('mousedown', this._onDown);
            c.removeEventListener('contextmenu', this._onContext);
            c.removeEventListener('wheel', this._onWheel);
        }
        document.removeEventListener('mousemove', this._onMove);
        document.removeEventListener('mouseup', this._onUp);
        document.removeEventListener('keydown', this._onKey);
        document.removeEventListener('keyup', this._onKeyUp);
        window.removeEventListener('resize', this._onResize);
    }

    _mouseDown(e) {
        if (e.button !== 0 && e.button !== 1) return;
        const uid = e.button === 0 ? this._uidAt(this._pick(e)) : null;
        this._drag = { x: e.clientX, y: e.clientY, uid, active: false, pan: false, button: e.button };
        if (e.button === 1) e.preventDefault();
    }

    _mouseMove(e) {
        if (this._stopped || !this._renderer) return;
        const d = this._drag;
        if (d) {
            const dist = Math.hypot(e.clientX - d.x, e.clientY - d.y);
            if (!d.active && !d.pan && dist >= PAN_THRESHOLD) {
                if (d.uid != null) { d.active = true; this._selected = d.uid; this._refresh(); }
                else { d.pan = true; this._renderer.beginPan(); }
            }
            if (d.pan) { this._renderer.panByPixels(e.clientX - d.x, e.clientY - d.y); return; }
            if (d.active) {
                const overShop = this._ui.isOverShop(e.clientX, e.clientY);
                const at = S.findUnit(this._s, d.uid);
                this._ui.setSellHint(overShop, at ? sellValue(UNIT_BY_ID[at.unit.unitId].cost, at.unit.star) : 0);
                this._highlight(overShop ? null : this._pick(e));
                return;
            }
        }
        if (e.target !== this._renderer.canvas) return;
        const tile = this._pick(e);
        // Hovering inspects on wide screens; elsewhere the panel is a sheet shown for picks only.
        if (!this._ui.floating && !isTouch()) this._hoverTile(tile);
        if (this._selected != null) this._highlight(tile);
    }

    _mouseUp(e) {
        const d = this._drag;
        this._drag = null;
        if (!d || this._stopped) return;
        if (d.pan) { this._renderer.endPan(); return; }
        if (d.active) {
            this._ui.setSellHint(false);
            if (this._ui.isOverShop(e.clientX, e.clientY)) this._sell(d.uid);
            else {
                this._moveTo(d.uid, this._pick(e));
                this._selected = null;
                this._refresh();
            }
            return;
        }
        if (d.button !== 0 || e.target !== this._renderer.canvas) return;
        // A click (or a tap).
        this._ui.clearPickedCard();
        const tile = this._pick(e);
        const uid = this._uidAt(tile);
        // With the floating panel, or on touch, tapping an opponent shows it (there's no hover).
        if (uid == null && this._selected == null && (this._ui.floating || isTouch())) {
            const opp = this._oppAt(tile);
            if (opp) { this._hoverTile(tile); return; }
        }
        if (this._pickedItem != null) {
            if (uid != null) { this._equip(this._pickedItem, uid); return; }
            this._pickedItem = null;
            this._refresh();
            return;
        }
        if (this._selected != null) {
            if (uid === this._selected) { this._select(null); return; }
            if (this._targetFor(tile)) {
                this._moveTo(this._selected, tile);
                this._selected = null;
                this._refresh();
                return;
            }
        }
        this._select(uid);
    }

    _select(uid) {
        this._selected = uid ?? null;
        if (uid != null) Sound.playSfx('click');
        this._refresh();
    }

    _keyDown(e) {
        if (this._modal?.isOpen || document.querySelector('.rk-modal-body')) return;
        const PAN = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
        if (PAN[e.key]) { this._renderer.setPanKey(PAN[e.key], true); e.preventDefault(); return; }
        const k = e.key.toLowerCase();
        if (k === 'q') this._renderer.rotateView(-1);
        else if (k === 'e') this._renderer.rotateView(1);
        else if (k === 'f') this._renderer.fitToMap();
        else if (k === 'r') this._act(S.reroll(this._s), 'reroll');
        else if (k === 'x') this._act(S.buyXp(this._s), 'xp');
        else if (k === 's') this._sellSelected();
        else if (e.key === 'Escape') { this._pickedItem = null; this._select(null); }
        else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); this._fight(); }
        else if (/^[1-5]$/.test(e.key)) this._act(S.buy(this._s, Number(e.key) - 1), 'buy');
    }

    _keyUp(e) {
        const PAN = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
        if (PAN[e.key]) this._renderer?.setPanKey(PAN[e.key], false);
    }

    // ---- The fight ----

    _fight() {
        const s = this._s;
        const ok = S.canFight(s);
        if (!ok.ok) {
            this._ui.toast(ok.reason);
            if (s.itemOffer) this._showItemOffer();
            return;
        }
        if (s.board.length < S.boardCap(s) && s.bench.some(Boolean)) {
            this._ui.toast('Tip: you have room on the board for more units.', 1500);
        }
        s.phase = 'battle';
        saveRun(s);
        const opp = s.opponent;
        const map = generateArena(opp.layout, opp.theme);
        const units = buildFight(s.board, opp.board);
        let summary = null;
        const scene = new BattleScene(null, null, null, {
            map, units,
            koIsDeath: true,
            coach: false,
            music: 'combat',
            speed: loadSpeed(),
            onSpeed: saveSpeed,
            timeLimitMs: FIGHT_TIME_LIMIT_MS,
            onSettled: (battle) => {
                s.phase = 'shop';
                const outcome = outcomeOf(battle);
                const r = S.applyOutcome(s, outcome);
                summary = { outcome, ...r, trophies: s.trophies, lives: s.lives, round: s.round };
                if (r.over) {
                    recordRun(s);
                    clearRun();
                } else {
                    S.startRound(s);
                    saveRun(s);
                }
            },
            resultCopy: () => resultCopy(summary, opp),
        });
        this._sm.push(scene);
    }

    // ---- Menus ----

    _quit() {
        saveRun(this._s);
        this._sm.pop();
    }

    _showHelp() {
        this._modal ??= new Modal(300);
        const traitRows = Object.values(TRAITS).map(t =>
            `<div style="margin-bottom:6px;"><b style="color:${t.color};">${esc(t.name)}</b> <span style="color:#778;">(${t.kind})</span> — ${esc(t.desc)}<br>
            ${t.breakpoints.map(bp => `<span style="color:#99a;font-size:11px;">(${bp.count}) ${esc(bp.text)}</span>`).join('<br>')}</div>`).join('');
        this._modal.show(`
            <div style="color:#ffcc44;font-weight:bold;font-size:15px;margin-bottom:8px;">Rift Arena</div>
            <div style="line-height:1.6;margin-bottom:10px;">
                Each round: buy units, place them on your half of the board, then fight the next lineup.
                Fights play out on their own. Win ${TROPHIES_TO_WIN} fights to clear the arena; each loss costs a life,
                and a fight that runs out of time is a draw.<br><br>
                <b>Gold</b>: income every round, +1 interest per 10 gold banked (up to 3), and a bonus for win or loss streaks.<br>
                <b>Level</b>: buy XP to field more units and see rarer ones in the shop.<br>
                <b>Skills</b>: every unit has a basic attack and one skill. Basic attacks and hits taken fill its mana bar (blue);
                when it's full the unit casts its skill. Mana items and traits make skills come sooner.<br>
                <b>Stars</b>: three copies merge into a stronger unit (bench or board), with a stronger skill (rank II, then III).<br>
                <b>Freeze</b> (❄) keeps a card through rerolls and into the next round.<br>
                <b>Items</b>: every few rounds you pick one of three items. Give it to a unit (up to 3 each) by clicking the item, then the unit.
                Take it off from the unit's panel. Selling or merging a unit returns its items. Opponents carry items too.<br>
                <b>Traits</b>: distinct units of a faction or role switch on bonuses at 2, 4 (and 6).
            </div>
            <div style="color:#fc8;font-size:10px;text-transform:uppercase;margin-bottom:6px;">Traits</div>
            ${traitRows}`, { width: 560 });
    }

    _showRunEnd() {
        const s = this._s;
        const won = s.trophies >= TROPHIES_TO_WIN;
        this._modal ??= new Modal(300);
        const best = activeTraits(s.board).filter(t => t.tier >= 0).map(t => `<span style="color:${t.trait.color};">${esc(t.trait.name)} ${t.count}</span>`).join(' · ');
        const history = s.history.map(h => `<span title="${esc(`Round ${h.round}: ${h.opponent ?? ''}`)}" style="color:${h.outcome === 'win' ? '#8f8' : h.outcome === 'loss' ? '#f77' : '#aaa'};">${h.outcome === 'win' ? 'W' : h.outcome === 'loss' ? 'L' : 'D'}</span>`).join(' ');
        const body = this._modal.show(`
            <div style="text-align:center;">
                <div style="font-size:28px;font-weight:bold;color:${won ? '#ffcc44' : '#f66'};margin-bottom:6px;">${won ? 'Arena Cleared!' : 'Run Over'}</div>
                <div style="margin-bottom:10px;color:#aab;">🏆 ${s.trophies}/${TROPHIES_TO_WIN} trophies in ${s.round} rounds</div>
                <div style="margin-bottom:8px;letter-spacing:2px;">${history}</div>
                ${best ? `<div style="margin-bottom:12px;font-size:11px;">Final traits: ${best}</div>` : ''}
                <div style="display:flex;gap:8px;justify-content:center;">
                    <button data-end="again" style="${BTN}width:auto;${BTN_GOLD}">New Run</button>
                    <button data-end="title" style="${BTN}width:auto;">Back to Title</button>
                </div>
            </div>`, { width: 420, dismissible: false });
        body.querySelector('[data-end="again"]').addEventListener('click', () => {
            this._modal.close();
            this._opts.onNewRun?.(this);
        });
        body.querySelector('[data-end="title"]').addEventListener('click', () => {
            this._modal.close();
            this._sm.pop();
        });
    }

    /** Swaps in a new run (after one ends). */
    restart(state) {
        this._s = state;
        this._selected = null;
        this._oppUnits = null;
        this.exit();
        this.enter(this._container, this._skin, this._sm);
    }
}

function faceNorth(u) { u.facing = 'north'; viewState(u).prevFacing = null; }
function faceSouth(u) { u.facing = 'south'; viewState(u).prevFacing = null; }

function resultCopy(summary, opp) {
    if (!summary) return null;
    const { outcome, over, victory, trophies, lives } = summary;
    const status = `🏆 ${trophies}/${TROPHIES_TO_WIN}  ·  ${'♥'.repeat(Math.max(0, lives)) || 'no lives left'}`;
    if (over) {
        return {
            title: victory ? 'ARENA CLEARED!' : 'RUN OVER',
            color: victory ? '#ffcc44' : '#f44',
            subtitle: victory ? `You beat ${opp?.name ?? 'them'} for your ${TROPHIES_TO_WIN}th trophy.` : `${opp?.name ?? 'They'} took your last life.`,
            html: `<div style="color:#ccd;font-size:13px;margin:4px 0;">${esc(status)}</div>`,
            button: 'Finish',
        };
    }
    const t = {
        win: { title: 'VICTORY!', color: '#ffcc44', subtitle: `+1 trophy against ${opp?.name ?? 'them'}.` },
        loss: { title: 'DEFEAT', color: '#f44', subtitle: `${opp?.name ?? 'They'} won. You lose a life.` },
        draw: { title: 'DRAW', color: '#aab', subtitle: 'Time ran out with both sides standing. Nothing changes.' },
    }[outcome];
    return { ...t, html: `<div style="color:#ccd;font-size:13px;margin:4px 0;">${esc(status)}</div>`, button: 'Next Round' };
}
