// Shared look for every bar in the game (HP, MP, XP, CT, charge, progress), ported from
// Rifthold's js/ui/bar-fx.js so the two games' bars match.
//
// Two effects:
//  - A pixel-art DITHERED sheen on every fill: an ordered-dither highlight strip along the top
//    edge and a dither shadow strip along the bottom, flat color between. Give a fill element
//    the `bar-fx` class (css/style.css) and the sheen is laid over it by a pseudo-element, so
//    it survives inline `background` changes. The two tiles are built here once and handed to
//    CSS as the --bar-dither-top / --bar-dither-bottom custom properties.
//  - The white "ghost" recede on live bars (drainBar): when a value drops, the colored fill
//    falls fast while a white edge lingers at the old value and recedes slowly, so the size of a
//    hit stays readable for a moment.

// Each tile repeats along the bar's edge at 1 CSS px per cell.
// White highlight (2px): row 0 ~50% coverage, row 1 ~25% offset (a fading top-light).
export const TOP_MASK = [
    [0.55, 0, 0.55, 0],
    [0, 0.45, 0, 0],
];
// Black shadow (1px): single row, ~50% coverage.
export const BOT_MASK = [
    [0, 0.4, 0, 0.4],
];

function buildTile(mask, rgb) {
    const c = document.createElement('canvas');
    c.width = mask[0].length;
    c.height = mask.length;
    const g = c.getContext('2d');
    mask.forEach((row, y) => row.forEach((a, x) => {
        if (a > 0) { g.fillStyle = `rgba(${rgb},${a})`; g.fillRect(x, y, 1, 1); }
    }));
    return c;
}

/** Puts the dither tiles in CSS custom properties on :root. Safe to call more than once. */
export function installBarDitherCss() {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (root.style.getPropertyValue('--bar-dither-top')) return;
    root.style.setProperty('--bar-dither-top', `url(${buildTile(TOP_MASK, '255,255,255').toDataURL()})`);
    root.style.setProperty('--bar-dither-bottom', `url(${buildTile(BOT_MASK, '0,0,0').toDataURL()})`);
}

// Timings of the recede, close to Rifthold's per-frame decay (fill ~0.25/frame, ghost ~0.05).
export const FILL_MS = 200, GHOST_MS = 900, GHOST_DELAY_MS = 120;

/**
 * Sets a live bar's fill to `pct` (0-100), and its color when given. When the value drops, the
 * white `ghost` (a layer behind the fill, in the same track) holds at the old value and then
 * recedes; when it rises, the ghost snaps along behind the fill. The first call just snaps.
 * @param {HTMLElement} fill
 * @param {?HTMLElement} ghost
 * @param {number} pct
 * @param {string} [color]
 */
export function drainBar(fill, ghost, pct, color) {
    if (!fill) return;
    pct = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0;
    const first = fill.dataset.pct == null;
    const prev = first ? pct : parseFloat(fill.dataset.pct);
    if (color) fill.style.background = color;
    if (pct === prev && !first) return;
    fill.dataset.pct = pct;
    fill.style.transition = first ? 'none' : `width ${FILL_MS}ms ease-out`;
    fill.style.width = pct + '%';
    if (!ghost) return;
    if (pct < prev) {
        // Hold at the old value (or wherever the last recede had got to), then drain.
        const at = Math.max(prev, parseFloat(ghost.style.width) || 0);
        ghost.style.transition = 'none';
        ghost.style.width = at + '%';
        void ghost.offsetWidth;   // apply the snap before the transition starts
        ghost.style.transition = `width ${GHOST_MS}ms cubic-bezier(.3,.6,.4,1) ${GHOST_DELAY_MS}ms`;
        ghost.style.width = pct + '%';
    } else {
        ghost.style.transition = 'none';
        ghost.style.width = pct + '%';
    }
}

/**
 * A static bar's markup: a track with a sheened fill. For live bars, use the same classes plus a
 * `bar-fx-ghost` layer, and drive them with drainBar.
 * @param {number} frac    0..1
 * @param {string} color
 * @param {string} [track] Extra inline style for the track (size, background, border...).
 */
export function barHtml(frac, color, track = '') {
    const pct = Math.round(Math.max(0, Math.min(1, frac || 0)) * 100);
    return `<div class="bar-fx-track" style="${track}"><div class="bar-fx" style="width:${pct}%;background:${color};"></div></div>`;
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installBarDitherCss, { once: true });
    else installBarDitherCss();
}
