// Rift Arena planning screen overlay: the top bar (round, lives, trophies, gold, level), the
// traits panel, the inspect panel and the shop along the bottom. Plain DOM over the 3D board;
// the scene (shop-scene.js) owns the state and passes actions through `handlers`.
//
// Two layouts (ui/layout.js isPortrait):
//   landscape  traits on the left, inspect on the right, the shop along the bottom
//   portrait   (a phone held upright) a compact two-line top bar, a scrolling strip of trait
//              chips under it, the inspect panel as a sheet over the shop while something is
//              picked, and the shop as a row of buttons over five narrow cards
// On touch screens, where nothing can be hovered, the first tap on a shop card shows it and a
// second tap buys it.
// Items wait in a strip over the board's lower left. Picking one with a unit selected equips
// it there; otherwise it stays picked until a unit is clicked. The inspect panel lists a
// unit's items, each with a button to take it off.
import { FONT, esc, abilityTooltip, abilityName, itemIconHtml, drawSprites } from '../run/ui-kit.js';
import { ABILITIES } from '../tactical/data-registry.js';
import { UNIT_BY_ID, STAR_GLYPH } from './data/units.js';
import { TRAITS } from './data/traits.js';
import { REROLL_COST, XP_COST, TROPHIES_TO_WIN, MAX_ITEMS_PER_UNIT, sellValue } from './data/economy.js';
import { ITEM_BY_ID } from './data/items.js';
import { activeTraits } from './synergy.js';
import { boardCap, xpToNext, interestOf } from './state.js';
import { drawPortraits } from './portraits.js';
import { isPortrait, isTouch } from '../ui/layout.js';

// Landscape panel sizes.
const TOP_H = 46;
const BOTTOM_H = 132;
const LEFT_W = 190;
const RIGHT_W = 230;
// Short landscape (a phone on its side): below this height the side panels float instead.
const SHORT_H = 560;
const SHORT_TOP_H = 40;
const SHORT_BOTTOM_H = 108;

const COST_COLOR = { 1: '#aab', 2: '#5c8', 3: '#59f', 4: '#c6f', 5: '#fb4' };
const PANEL = `position:absolute;background:rgba(8,8,20,0.92);border:1px solid #335;box-sizing:border-box;
    font-family:${FONT};font-size:12px;color:#ccc;pointer-events:auto;z-index:20;`;
const BTN = `font-family:${FONT};font-size:12px;cursor:pointer;border-radius:4px;padding:6px 10px;
    background:#151528;border:1px solid #447;color:#ccc;touch-action:manipulation;`;

const ITEM_TIER_COLOR = { 1: '#9cf', 2: '#fc6' };
const ITEM_TIER_NAME = { 1: 'Basic item', 2: 'Major item' };

/** An item's tip: name, tier, what it does and who it suits. */
export function itemTip(id) {
    const it = ITEM_BY_ID[id];
    if (!it) return '';
    const suits = it.suits.map(r => TRAITS[r].name).join(', ');
    return esc(`${it.name}\n${ITEM_TIER_NAME[it.tier]}\n${it.desc}\nGood on: ${suits}`);
}

/** An item's icon in a frame of its tier's colour. */
export function itemBadge(id, size = 24) {
    const it = ITEM_BY_ID[id];
    return `<span style="display:inline-flex;align-items:center;justify-content:center;width:${size + 4}px;height:${size + 4}px;flex-shrink:0;
        border:1px solid ${ITEM_TIER_COLOR[it?.tier] ?? '#556'};border-radius:4px;background:#0b0b1c;">${itemIconHtml(it?.icon, size)}</span>`;
}

const chip = (id) => {
    const t = TRAITS[id];
    return `<span style="color:${t.color};border:1px solid ${t.color}55;border-radius:3px;padding:0 3px;font-size:10px;white-space:nowrap;">${esc(t.name)}</span>`;
};

function traitTip(t) {
    const lines = [t.name, t.desc, ...t.breakpoints.map(bp => `(${bp.count}) ${bp.text}`)];
    return esc(lines.join('\n'));
}

export class ShopUI {
    // handlers: { buy(slot), freeze(slot), reroll(), buyXp(), sell(), fight(), fillBoard(), quit(),
    //             help(), hoverShop(slot|null), deselect(), item(index), unequip(slot) }
    constructor(container, skinManager, handlers) {
        this._sm = skinManager;
        this._h = handlers;
        this.root = document.createElement('div');
        this.root.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:20;';
        this.root.innerHTML = `
            <div class="ab-top"></div>
            <div class="ab-traits"></div>
            <div class="ab-inspect"></div>
            <div class="ab-items"></div>
            <div class="ab-shop"></div>
            <div class="ab-toast" style="position:absolute;left:50%;transform:translateX(-50%);max-width:90%;text-align:center;
                background:rgba(30,10,10,0.95);border:1px solid #844;color:#fcc;padding:6px 14px;border-radius:4px;
                font-family:${FONT};font-size:12px;display:none;z-index:30;pointer-events:none;"></div>`;
        container.appendChild(this.root);
        this._top = this.root.querySelector('.ab-top');
        this._traits = this.root.querySelector('.ab-traits');
        this._inspect = this.root.querySelector('.ab-inspect');
        this._shop = this.root.querySelector('.ab-shop');
        this._items = this.root.querySelector('.ab-items');
        this._toast = this.root.querySelector('.ab-toast');
        this._inspectKey = null;
        this._pickedCard = null;   // touch: the shop card shown by a first tap
        this._mode = null;
        this._portrait = false;
        this._floating = false;
        this._lastPointer = null;  // 'touch' | 'mouse' | 'pen', from the last press anywhere on the overlay
        this._wire();
        this._layout();
    }

    destroy() {
        clearTimeout(this._toastTimer);
        this.root.remove();
    }

    /** True when the traits and inspect panels float over the board (portrait, short screens). */
    get floating() {
        return this._floating;
    }

    // ---- Layout ----

    // The screen shape: 'portrait' (taller than wide), 'short' (landscape but under
    // SHORT_H tall, a phone turned sideways) or 'wide'.
    static modeFor() {
        if (isPortrait()) return 'portrait';
        return window.innerHeight < SHORT_H ? 'short' : 'wide';
    }

    // Places the panels for the current screen shape. Returns true when the shape changed.
    // portrait and short both float the traits (a strip) and the inspect panel (a sheet shown
    // for picks only), so the board keeps the room.
    _layout() {
        const mode = ShopUI.modeFor();
        if (mode === this._mode) return false;
        this._mode = mode;
        this._portrait = mode === 'portrait';
        this._floating = mode !== 'wide';
        this._inspectKey = undefined;
        const topH = mode === 'short' ? SHORT_TOP_H : TOP_H;
        const shopH = mode === 'short' ? SHORT_BOTTOM_H : BOTTOM_H;
        if (this._portrait) {
            this._top.style.cssText = `${PANEL}top:0;left:0;right:0;border-width:0 0 1px 0;padding:4px 8px;`;
            this._shop.style.cssText = `${PANEL}left:0;right:0;bottom:0;border-width:1px 0 0 0;padding:6px;
                display:flex;flex-direction:column;gap:6px;`;
        } else {
            this._top.style.cssText = `${PANEL}top:0;left:0;right:0;height:${topH}px;border-width:0 0 1px 0;
                display:flex;align-items:center;gap:${mode === 'short' ? 12 : 18}px;padding:0 12px;`;
            this._shop.style.cssText = `${PANEL}left:0;right:0;bottom:0;height:${shopH}px;border-width:1px 0 0 0;
                display:flex;align-items:stretch;gap:8px;padding:${mode === 'short' ? '5px 8px' : '8px 10px'};`;
        }
        if (this._floating) {
            this._traits.style.cssText = `${PANEL}left:0;right:0;height:30px;border-width:0 0 1px 0;padding:3px 6px;
                display:flex;gap:4px;align-items:center;overflow-x:auto;overflow-y:hidden;white-space:nowrap;background:rgba(8,8,20,0.8);`;
            // Portrait: a sheet over the far (enemy) half, so the bench and your rows stay
            // tappable. Short: a card on the right.
            this._inspect.style.cssText = this._portrait
                ? `${PANEL}left:6px;right:6px;max-height:42%;padding:10px;overflow-y:auto;border-radius:8px;
                    display:none;box-shadow:0 4px 16px rgba(0,0,0,0.6);z-index:25;`
                : `${PANEL}right:6px;width:280px;bottom:${shopH + 6}px;padding:10px;overflow-y:auto;border-radius:8px;
                    display:none;box-shadow:0 4px 16px rgba(0,0,0,0.6);z-index:25;`;
        } else {
            this._traits.style.cssText = `${PANEL}top:${TOP_H}px;left:0;width:${LEFT_W}px;bottom:${BOTTOM_H}px;border-width:0 1px 0 0;
                padding:8px;overflow-y:auto;`;
            this._inspect.style.cssText = `${PANEL}top:${TOP_H}px;right:0;width:${RIGHT_W}px;bottom:${BOTTOM_H}px;border-width:0 0 0 1px;
                padding:10px;overflow-y:auto;`;
        }
        // The item strip: just above the shop, clear of the side panels.
        this._items.style.cssText = `${PANEL}bottom:${this._portrait ? 0 : shopH}px;left:${this._floating ? 6 : LEFT_W + 8}px;
            margin-bottom:6px;padding:4px 6px;border-radius:6px;display:none;align-items:center;gap:4px;flex-wrap:wrap;
            max-width:${this._floating ? 'calc(100% - 12px)' : `calc(100% - ${LEFT_W + RIGHT_W + 16}px)`};`;
        return true;
    }

    // Stacks the floating panels under the measured top bar.
    _placePortrait() {
        const topH = this._top.offsetHeight;
        // Portrait: the shop's height varies, so the item strip is placed on top of it here.
        if (this._portrait) this._items.style.bottom = `${this._shop.offsetHeight}px`;
        if (!this._floating) {
            this._toast.style.top = `${topH + 14}px`;
            return;
        }
        this._traits.style.top = `${topH}px`;
        this._inspect.style.top = `${topH + this._traits.offsetHeight + 4}px`;
        this._toast.style.top = `${topH + 40}px`;
    }

    /** Space the board must leave free: { left, right, top, bottom } in pixels. */
    insets() {
        if (this._floating) {
            return { left: 0, right: 0, top: this._top.offsetHeight + this._traits.offsetHeight, bottom: this._shop.offsetHeight };
        }
        return { left: LEFT_W, right: RIGHT_W, top: TOP_H, bottom: BOTTOM_H };
    }

    // Clicks are delegated, so re-rendering never loses a handler.
    // A touch screen, by the device or by how the last press came in (some touch laptops and
    // emulators don't report a coarse pointer).
    _touch() {
        return this._lastPointer ? this._lastPointer === 'touch' : isTouch();
    }

    _wire() {
        this.root.addEventListener('pointerdown', (e) => { this._lastPointer = e.pointerType; }, true);
        this.root.addEventListener('click', (e) => {
            const el = e.target.closest('[data-act]');
            if (!el || el.disabled) return;
            const act = el.dataset.act;
            const slot = el.dataset.slot != null ? Number(el.dataset.slot) : null;
            if (act === 'freeze') { e.stopPropagation(); this._h.freeze(slot); return; }
            if (act === 'buy') {
                // No hover on touch: the first tap shows the card, a second tap buys it.
                if (this._touch() && this._pickedCard !== slot) {
                    this._pickedCard = slot;
                    this._h.hoverShop?.(slot);
                    this._markPicked();
                    return;
                }
                this._pickedCard = null;
                this._h.buy(slot);
                return;
            }
            if (act === 'closeInspect') { this._pickedCard = null; this._h.deselect?.(); return; }
            if (act === 'item' || act === 'unequip') { e.stopPropagation(); this._h[act]?.(slot); return; }
            this._h[act]?.();
        });
        this._shop.addEventListener('mouseover', (e) => {
            if (this._touch()) return;
            const card = e.target.closest('[data-act="buy"]');
            if (card) this._h.hoverShop?.(Number(card.dataset.slot));
        });
        this._shop.addEventListener('mouseleave', () => { if (!this._touch()) this._h.hoverShop?.(null); });
    }

    _markPicked() {
        this._shop.querySelectorAll('[data-act="buy"]').forEach(card => {
            const on = Number(card.dataset.slot) === this._pickedCard;
            card.style.outline = on ? '2px solid #fff' : '';
            const tag = card.querySelector('.ab-tap-buy');
            if (tag) tag.style.display = on ? 'block' : 'none';
        });
    }

    /** Forgets a card picked by a first tap (the board was touched instead). */
    clearPickedCard() {
        if (this._pickedCard == null) return;
        this._pickedCard = null;
        this._markPicked();
    }

    /** True when (clientX, clientY) is over the shop bar: dropping a unit there sells it. */
    isOverShop(clientX, clientY) {
        const r = this._shop.getBoundingClientRect();
        return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
    }

    setSellHint(on, value = 0) {
        this._shop.style.boxShadow = on ? 'inset 0 0 0 2px #c84' : '';
        const hint = this._shop.querySelector('.ab-sell-hint');
        if (hint) {
            hint.style.display = on ? 'flex' : 'none';
            hint.textContent = on ? `Drop to sell for ${value} gold` : '';
        }
    }

    toast(text, ms = 1800) {
        this._toast.textContent = text;
        this._toast.style.display = 'block';
        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => { this._toast.style.display = 'none'; }, ms);
    }

    update(s, { selectedUid = null, pickedItem = null } = {}) {
        this._layout();
        this._s = s;
        this._pickedItem = pickedItem;
        this._renderTop(s);
        this._renderTraits(s);
        this._renderShop(s, selectedUid);
        this._renderItems(s, selectedUid, pickedItem);
        this._placePortrait();
        if (this._pickedCard != null && !s.shop[this._pickedCard]) this._pickedCard = null;
        this._markPicked();
    }

    /** Re-lays out after a resize or rotation. Returns true when the screen shape changed. */
    relayout() {
        const changed = this._layout();
        if (changed && this._s) this.update(this._s, { selectedUid: this._lastSelected ?? null, pickedItem: this._pickedItem ?? null });
        else this._placePortrait();
        return changed;
    }

    // ---- Top bar ----

    _renderTop(s) {
        const cap = boardCap(s);
        const need = xpToNext(s);
        const hearts = '♥'.repeat(Math.max(0, s.lives));
        const opp = s.opponent;
        const xpBar = need
            ? `<span style="display:inline-block;width:${this._portrait ? 38 : 60}px;height:5px;background:#222;border:1px solid #333;vertical-align:middle;margin-left:4px;"><span style="display:block;height:100%;width:${Math.round(100 * s.xp / need)}%;background:#7bf;"></span></span> <span style="color:#889;font-size:10px;">${s.xp}/${need}</span>`
            : '<span style="color:#889;font-size:10px;">max</span>';
        const bits = {
            round: `<span style="white-space:nowrap;">R<b style="color:#fff;">${s.round}</b></span>`,
            lives: `<span style="color:#f66;white-space:nowrap;letter-spacing:1px;" data-tip="Lives\nA lost fight costs one. The run ends at none.">${hearts || '—'}</span>`,
            trophies: `<span style="white-space:nowrap;color:#fd6;" data-tip="Trophies\nWin ${TROPHIES_TO_WIN} fights to clear the arena.">🏆${s.trophies}/${TROPHIES_TO_WIN}</span>`,
            gold: `<span style="white-space:nowrap;color:#fc4;font-weight:bold;" data-tip="Gold\nIncome each round, plus 1 interest per 10 banked (max 3) and a streak bonus.\nNext interest: +${interestOf(s.gold)}">◉${s.gold}</span>`,
            level: `<span style="white-space:nowrap;" data-tip="Level\nYour level sets how many units fit on the board and which costs the shop rolls.">Lv<b style="color:#7bf;">${s.level}</b>${xpBar}</span>`,
            board: `<span style="white-space:nowrap;${s.board.length < cap ? 'color:#8f8;' : ''}" data-tip="Board\nUnits on the board / allowed at your level.">⚑${s.board.length}/${cap}</span>`,
            opp: `<span style="flex:1;min-width:0;color:#f99;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;${this._portrait ? '' : 'text-align:right;'}"
                data-tip="Next opponent\nTheir lineup stands in the far half of the board.">vs ${esc(opp?.name ?? '?')}</span>`,
        };
        const small = `${BTN}padding:${this._portrait ? '5px 10px' : '4px 8px'};`;
        if (this._portrait) {
            this._top.innerHTML = `
                <div style="display:flex;align-items:center;gap:10px;font-size:13px;">
                    ${bits.round}${bits.lives}${bits.trophies}<span style="flex:1;"></span>${bits.gold}
                </div>
                <div style="display:flex;align-items:center;gap:10px;margin-top:3px;font-size:11px;">
                    ${bits.level}${bits.board}${bits.opp}
                    <button data-act="help" style="${small}">?</button>
                    <button data-act="quit" style="${small}color:#aab;">Quit</button>
                </div>`;
        } else {
            this._top.innerHTML = `
                <div style="color:#ffcc44;font-weight:bold;font-size:14px;white-space:nowrap;">Rift Arena</div>
                ${bits.round}${bits.lives}${bits.trophies}${bits.gold}${bits.level}${bits.board}${bits.opp}
                <button data-act="help" style="${small}">?</button>
                <button data-act="quit" style="${small}color:#aab;" data-tip="Save and quit\nYour run is kept; continue it from Settings.">Quit</button>`;
        }
    }

    // ---- Traits ----

    _renderTraits(s) {
        const mine = activeTraits(s.board);
        if (this._floating) {
            // A strip of chips: active traits lit, the rest dim. Tap one for its bonuses.
            this._traits.innerHTML = mine.length
                ? mine.map(t => {
                    const on = t.tier >= 0;
                    const goal = t.next ?? t.trait.breakpoints[t.trait.breakpoints.length - 1].count;
                    return `<span data-tip="${traitTip(t.trait)}" style="flex-shrink:0;padding:3px 6px;border-radius:4px;font-size:11px;
                        border:1px solid ${on ? t.trait.color : '#334'};color:${on ? t.trait.color : '#889'};background:${on ? t.trait.color + '22' : 'transparent'};">
                        ${esc(t.trait.name)} ${t.count}/${goal}</span>`;
                }).join('')
                : '<span style="color:#667;font-size:11px;">Traits: put units on the board.</span>';
            return;
        }
        const theirs = activeTraits(s.opponent?.board ?? []).filter(t => t.tier >= 0);
        const row = (t) => {
            const on = t.tier >= 0;
            const marks = t.trait.breakpoints.map((bp, i) => `<span style="color:${i <= t.tier ? t.trait.color : '#556'};">${bp.count}</span>`).join('<span style="color:#445;">›</span>');
            return `<div data-tip="${traitTip(t.trait)}" style="display:flex;align-items:center;gap:6px;padding:4px 5px;margin-bottom:3px;cursor:help;
                    border:1px solid ${on ? t.trait.color + '88' : '#223'};border-radius:4px;background:${on ? t.trait.color + '18' : 'transparent'};">
                <span style="min-width:18px;text-align:center;font-weight:bold;color:${on ? t.trait.color : '#778'};">${t.count}</span>
                <span style="flex:1;color:${on ? '#eee' : '#889'};">${esc(t.trait.name)}</span>
                <span style="font-size:10px;">${marks}</span>
            </div>`;
        };
        this._traits.innerHTML = `
            <div style="color:#fc8;font-size:10px;text-transform:uppercase;margin-bottom:6px;">Your traits</div>
            ${mine.length ? mine.map(row).join('') : '<div style="color:#667;font-size:11px;line-height:1.5;">Put units on the board. Distinct units of the same faction or role turn on bonuses.</div>'}
            ${theirs.length ? `<div style="color:#f99;font-size:10px;text-transform:uppercase;margin:12px 0 6px;">Their traits</div>${theirs.map(row).join('')}` : ''}
            <div style="color:#556;font-size:10px;line-height:1.6;margin-top:12px;border-top:1px solid #223;padding-top:8px;">
                ${isTouch()
                    ? 'Tap a unit, then a tile or bench slot to move it. Drag to pan, pinch to zoom.'
                    : 'Click a unit, then a tile or bench slot to move it. Drag works too; drop on the shop to sell.<br>R reroll · X buy XP · S sell · Space fight · Q/E rotate'}
            </div>`;
    }

    // ---- Shop ----

    _card(s, c, i) {
        const compact = this._portrait;
        if (!c) {
            return `<div style="flex:1;min-width:0;border:1px dashed #223;border-radius:6px;display:flex;align-items:center;justify-content:center;color:#334;${compact ? 'min-height:84px;' : ''}">sold</div>`;
        }
        const d = UNIT_BY_ID[c.unitId];
        const poor = s.gold < d.cost;
        const owned = [...s.board, ...s.bench.filter(Boolean)].filter(u => u.unitId === d.id && u.star === 1).length;
        const ownedHtml = owned ? `<span style="color:#8f8;font-weight:normal;font-size:10px;">${'●'.repeat(owned)}${owned >= 2 ? '★' : ''}</span>` : '';
        const freeze = `<button data-act="freeze" data-slot="${i}" title="${c.frozen ? 'Thaw' : 'Freeze: keep this card through rerolls and rounds'}"
            style="position:absolute;top:2px;right:2px;padding:${compact ? '3px 6px' : '0 4px'};font-size:11px;cursor:pointer;border-radius:3px;touch-action:manipulation;
            background:${c.frozen ? '#1a3a5a' : '#111'};border:1px solid ${c.frozen ? '#6cf' : '#334'};color:${c.frozen ? '#9df' : '#556'};">❄</button>`;
        const frame = `data-act="buy" data-slot="${i}" style="flex:1;min-width:0;position:relative;cursor:${poor ? 'not-allowed' : 'pointer'};touch-action:manipulation;
            border:2px solid ${c.frozen ? '#6cf' : COST_COLOR[d.cost]};border-radius:6px;padding:${compact ? '4px 3px' : '5px 6px'};
            background:${c.frozen ? '#0a1a2a' : '#0d0d20'};opacity:${poor ? 0.5 : 1};display:flex;flex-direction:column;gap:3px;${compact ? 'align-items:center;' : ''}"`;
        const tapTag = `<div class="ab-tap-buy" style="display:none;position:absolute;left:0;right:0;bottom:0;background:#2a3a14;color:#cf8;
            font-size:10px;text-align:center;padding:2px 0;border-radius:0 0 4px 4px;">Tap to buy</div>`;
        if (compact) {
            return `<div ${frame}>
                <canvas data-arena-unit="${d.id}" width="36" height="36" style="image-rendering:pixelated;background:#080818;border-radius:3px;"></canvas>
                <div style="font-size:10px;font-weight:bold;color:#eee;width:100%;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(d.name)}</div>
                <div style="color:${COST_COLOR[d.cost]};font-weight:bold;font-size:11px;">◉${d.cost} ${ownedHtml}</div>
                <div style="width:6px;height:6px;"></div>
                <div style="position:absolute;left:3px;bottom:3px;width:6px;height:6px;border-radius:50%;background:${TRAITS[d.faction].color};" title="${esc(TRAITS[d.faction].name)}"></div>
                <div style="position:absolute;right:3px;bottom:3px;width:6px;height:6px;border-radius:1px;background:${TRAITS[d.role].color};" title="${esc(TRAITS[d.role].name)}"></div>
                ${freeze}${tapTag}
            </div>`;
        }
        return `<div ${frame}>
            <div style="display:flex;gap:6px;align-items:center;">
                <canvas data-arena-unit="${d.id}" width="40" height="40" style="image-rendering:pixelated;background:#080818;border-radius:3px;flex-shrink:0;"></canvas>
                <div style="min-width:0;">
                    <div style="font-weight:bold;color:#eee;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(d.name)}</div>
                    <div style="color:${COST_COLOR[d.cost]};font-weight:bold;">◉ ${d.cost} ${ownedHtml}</div>
                </div>
            </div>
            <div style="display:flex;gap:3px;flex-wrap:wrap;">${chip(d.faction)}${chip(d.role)}</div>
            ${freeze}${tapTag}
        </div>`;
    }

    _renderShop(s, selectedUid) {
        this._lastSelected = selectedUid;
        const cards = s.shop.map((c, i) => this._card(s, c, i)).join('');
        const selected = selectedUid != null ? [...s.board, ...s.bench.filter(Boolean)].find(u => u.uid === selectedUid) : null;
        const sellGold = selected ? sellValue(UNIT_BY_ID[selected.unitId].cost, selected.star) : 0;
        const need = xpToNext(s);
        const off = 'opacity:0.4;';
        const btn = {
            reroll: `<button data-act="reroll" ${s.gold < REROLL_COST ? 'disabled' : ''} style="${BTN}${s.gold < REROLL_COST ? off : ''}">⟳ Reroll <span style="color:#fc4;">◉${REROLL_COST}</span></button>`,
            xp: `<button data-act="buyXp" ${s.gold < XP_COST || !need ? 'disabled' : ''} style="${BTN}${s.gold < XP_COST || !need ? off : ''}">▲ XP <span style="color:#fc4;">◉${XP_COST}</span></button>`,
            sell: `<button data-act="sell" ${selected ? '' : 'disabled'} style="${BTN}${selected ? 'color:#fb8;border-color:#a64;' : off}">✕ Sell${selected ? ` <span style="color:#fc4;">+${sellGold}</span>` : ''}</button>`,
            fill: `<button data-act="fillBoard" style="${BTN}" data-tip="Fill the board\nMoves bench units onto free tiles, up to your board size.">⇡ Fill</button>`,
            fight: `<button data-act="fight" style="${BTN}font-size:15px;font-weight:bold;color:#fdd;background:#3a1418;border-color:#a44;">⚔ Fight!</button>`,
        };
        const sellHint = `<div class="ab-sell-hint" style="display:none;position:absolute;inset:0;align-items:center;justify-content:center;
            background:rgba(40,16,8,0.85);border-radius:6px;color:#fc8;font-weight:bold;font-size:14px;pointer-events:none;"></div>`;
        if (this._portrait) {
            // Buttons tall enough for a thumb, then the five cards.
            const grow = (html) => html.replace('style="', 'style="flex:1;min-width:0;min-height:40px;padding:6px 2px;white-space:nowrap;overflow:hidden;');
            this._shop.innerHTML = `
                <div style="display:flex;gap:5px;">${grow(btn.reroll)}${grow(btn.xp)}${grow(btn.sell)}${grow(btn.fill)}${grow(btn.fight).replace('flex:1;', 'flex:1.4;')}</div>
                <div style="display:flex;gap:5px;position:relative;">${cards}${sellHint}</div>`;
        } else {
            this._shop.innerHTML = `
                <div style="display:flex;flex-direction:column;gap:5px;width:120px;flex-shrink:0;">
                    ${btn.reroll}${btn.xp.replace('▲ XP', '▲ Buy XP')}${btn.sell}
                </div>
                <div style="flex:1;display:flex;gap:8px;min-width:0;position:relative;">${cards}${sellHint}</div>
                <div style="display:flex;flex-direction:column;gap:5px;width:130px;flex-shrink:0;">
                    ${btn.fill.replace('⇡ Fill', '⇡ Fill board')}${btn.fight.replace('style="', 'style="flex:1;')}
                </div>`;
        }
        drawPortraits(this._shop, UNIT_BY_ID, this._sm);
    }

    // ---- Items ----

    _renderItems(s, selectedUid, pickedItem) {
        const items = s.items ?? [];
        this._items.style.display = items.length ? 'flex' : 'none';
        if (!items.length) { this._items.innerHTML = ''; return; }
        const hint = pickedItem != null
            ? 'Click a unit to equip it'
            : selectedUid != null ? 'Click an item to equip it' : 'Items: pick one, then a unit';
        this._items.innerHTML = `
            <span style="color:#fc8;font-size:10px;margin-right:2px;white-space:nowrap;">${hint}</span>
            ${items.map((id, i) => `<span data-tip="${itemTip(id)}"><button data-act="item" data-slot="${i}" style="padding:0;cursor:pointer;background:none;touch-action:manipulation;
                border:2px solid ${pickedItem === i ? '#fff' : 'transparent'};border-radius:6px;">${itemBadge(id, this._portrait ? 22 : 24)}</button></span>`).join('')}`;
        drawSprites(this._items, [], this._sm);
    }

    // ---- Inspect ----

    /**
     * Shows a unit in the inspect panel. info: { entry: {unitId, star}, unit (battle unit with
     * its traits), side: 'mine'|'theirs'|'shop' }, or null for the default help (landscape)
     * or nothing (portrait, where the panel closes).
     */
    showInspect(info) {
        const key = info ? `${info.side}:${info.entry.uid ?? info.entry.unitId}:${info.entry.star}:${info.unit?.maxHp}:${(info.entry.items ?? []).join()}` : null;
        if (key === this._inspectKey) return;
        this._inspectKey = key;
        if (this._floating) {
            this._inspect.style.display = info ? 'block' : 'none';
            if (!info) { this._inspect.innerHTML = ''; return; }
        }
        if (!info) {
            this._inspect.innerHTML = `
                <div style="color:#fc8;font-size:10px;text-transform:uppercase;margin-bottom:6px;">How it works</div>
                <div style="color:#99a;line-height:1.6;font-size:11px;">
                    Buy units from the shop below. They land on your bench (the planks behind the board).<br><br>
                    Place them on your half of the board (the three rows nearest you). Fights play out on their own.<br><br>
                    Three copies of a unit merge into a stronger <span style="color:#fd6;">${STAR_GLYPH}${STAR_GLYPH}</span> version, three of those into <span style="color:#fd6;">${STAR_GLYPH}${STAR_GLYPH}${STAR_GLYPH}</span>.<br><br>
                    Win to earn trophies; losing costs a life. Bank gold for interest, and level up to field more units and find rarer ones.
                </div>`;
            return;
        }
        const d = UNIT_BY_ID[info.entry.unitId];
        const u = info.unit;
        const star = info.entry.star ?? 1;
        const stat = (label, v, tip) => `<div data-tip="${esc(tip)}" style="display:flex;justify-content:space-between;"><span style="color:#889;">${label}</span><b style="color:#ddd;">${v}</b></div>`;
        const basic = u?.mana?.basic, skill = u?.mana?.skill;
        const passives = [u?.reaction, u?.support, u?.movement, ...(u?.bonusPassives ?? [])].filter((k, i, a) => k && a.indexOf(k) === i && ABILITIES[k]);
        const side = info.side === 'theirs' ? '<span style="color:#f88;">Opponent</span>' : info.side === 'shop' ? `<span style="color:#9cf;">In the shop${this._touch() ? ' · tap the card again to buy' : ''}</span>` : '';
        // Portrait: stats in four columns and the skill lists side by side, to stay short.
        const cols = this._portrait ? 4 : 2;
        const abilityList = (title, keys, mark, color) => keys.length ? `<div style="min-width:0;flex:1;">
            <div style="color:#fc8;font-size:10px;text-transform:uppercase;margin-bottom:3px;">${title}</div>
            ${keys.map(k => `<div data-tip="${esc(`${abilityName(k)}\n${abilityTooltip(k)}`)}" style="color:${color};margin-bottom:2px;cursor:help;">${mark} ${esc(abilityName(k))}</div>`).join('')}
        </div>` : '';
        this._inspect.innerHTML = `
            ${this._floating ? `<button data-act="closeInspect" style="${BTN}position:absolute;top:6px;right:6px;padding:4px 10px;">✕</button>` : ''}
            <div style="display:flex;gap:8px;align-items:center;margin-bottom:6px;">
                <canvas data-arena-unit="${d.id}" width="48" height="48" style="image-rendering:pixelated;background:#080818;border:1px solid ${COST_COLOR[d.cost]};border-radius:4px;"></canvas>
                <div style="min-width:0;">
                    <div style="font-weight:bold;color:#fff;font-size:13px;">${esc(d.name)}</div>
                    <div style="color:#fd6;">${STAR_GLYPH.repeat(star)} <span style="color:${COST_COLOR[d.cost]};">◉${d.cost}</span></div>
                    <div style="font-size:10px;">${side}</div>
                </div>
            </div>
            <div style="display:flex;gap:4px;margin-bottom:8px;">${chip(d.faction)}${chip(d.role)}</div>
            ${u ? `<div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:2px 12px;margin-bottom:8px;">
                ${stat('HP', u.maxHp, 'Max HP')}${stat('SPD', u.spd, 'Speed: how fast its turn gauge fills')}
                ${stat('ATK', u.atk, 'Attack: physical damage')}${stat('DEF', u.def, 'Defense against physical damage')}
                ${stat('MAT', u.mat, 'Magic attack')}${stat('MDF', u.mdf, 'Magic defense')}
                ${stat('Move', u.move, 'Tiles per turn')}${stat('Crit', `${u.crit}%`, 'Critical hit chance')}
            </div>` : ''}
            ${skill ? `<div data-tip="${esc(`${abilityName(skill)}\n${abilityTooltip(skill)}`)}" style="cursor:help;margin-bottom:8px;padding:5px 6px;border:1px solid #47a;border-radius:4px;background:#0c1630;">
                <div style="display:flex;justify-content:space-between;gap:6px;">
                    <span style="color:#fc8;font-size:10px;text-transform:uppercase;">Skill</span>
                    <span style="color:#7bf;font-size:10px;white-space:nowrap;">${u.maxMp} mana${u.mp ? ` · starts ${u.mp}` : ''}</span>
                </div>
                <div style="color:#fff;font-weight:bold;">${esc(abilityName(skill))}</div>
                <div style="color:#aab;font-size:10px;line-height:1.4;">${esc(ABILITIES[skill]?.desc ?? '')}</div>
            </div>` : ''}
            <div style="display:flex;gap:12px;${this._portrait ? '' : 'flex-direction:column;'}">
                ${abilityList('Basic attack', basic ? [basic] : [], '•', '#cde')}
                ${abilityList('Passives', passives, '◇', '#bca')}
            </div>
            ${this._itemRows(info)}
            <div style="color:#667;font-size:10px;margin-top:8px;line-height:1.5;">Basic attacks and hits taken fill its mana; at full mana it casts its skill. More stars, a stronger skill.</div>
            ${info.side === 'mine' ? `<div style="color:#778;font-size:10px;margin-top:8px;">Sells for <span style="color:#fc4;">◉${sellValue(d.cost, star)}</span></div>` : ''}`;
        drawPortraits(this._inspect, UNIT_BY_ID, this._sm);
        drawSprites(this._inspect, [], this._sm);
    }

    // A unit's items in the inspect panel; your own have a button to take each off.
    _itemRows(info) {
        const items = info.entry.items ?? [];
        const mine = info.side === 'mine';
        if (!items.length && !(mine && this._s?.items?.length)) return '';
        const rows = items.map((id, i) => `<div data-tip="${itemTip(id)}" style="display:flex;align-items:center;gap:6px;margin-bottom:3px;">
                ${itemBadge(id, 18)}
                <span style="flex:1;min-width:0;color:#ddd;">${esc(ITEM_BY_ID[id]?.name ?? id)}</span>
                ${mine ? `<button data-act="unequip" data-slot="${i}" title="Take it off" style="${BTN}padding:1px 6px;font-size:10px;">✕</button>` : ''}
            </div>`).join('');
        const room = mine && items.length < MAX_ITEMS_PER_UNIT && this._s?.items?.length
            ? `<div style="color:#778;font-size:10px;">Click an item in the strip to equip it (${items.length}/${MAX_ITEMS_PER_UNIT}).</div>` : '';
        return `<div style="margin-top:8px;">
            <div style="color:#fc8;font-size:10px;text-transform:uppercase;margin-bottom:3px;">Items</div>
            ${rows}${room}
        </div>`;
    }
}
