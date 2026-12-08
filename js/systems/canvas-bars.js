// Riftbreak's bar look (js/ui/bar-fx.js) for bars drawn on a 2D canvas: a dark track with a
// 1px black edge, a flat fill with the pixel-art dithered sheen (white highlight strip along
// the top, black shadow strip along the bottom, from the same masks), and the white "ghost"
// that holds at the old value after a drop and then recedes.
//
// Draw in CSS px (ctx scaled by the device pixel ratio) so a dither cell is 1 CSS px, exactly
// as on the DOM bars. The ghost's timing follows drainBar's (fast fill, slow ghost, short hold).
import { TOP_MASK, BOT_MASK, FILL_MS, GHOST_MS, GHOST_DELAY_MS } from '../ui/bar-fx.js';

let tiles = null;
const patterns = new WeakMap();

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

function pattern(ctx, which) {
    if (!tiles) tiles = { top: buildTile(TOP_MASK, '255,255,255'), bottom: buildTile(BOT_MASK, '0,0,0') };
    let m = patterns.get(ctx);
    if (!m) { m = {}; patterns.set(ctx, m); }
    return m[which] ?? (m[which] = ctx.createPattern(tiles[which], 'repeat'));
}

function strip(ctx, which, x, y, w, h) {
    if (w <= 0 || h <= 0) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = pattern(ctx, which);
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
}

/** A flat fill with the dithered sheen (top 2px highlight, bottom 1px shadow when it fits). */
export function drawBarFill(ctx, x, y, w, h, color) {
    if (w <= 0 || h <= 0) return;
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
    strip(ctx, 'top', x, y, w, Math.min(TOP_MASK.length, h));
    if (h >= TOP_MASK.length + BOT_MASK.length) strip(ctx, 'bottom', x, y + h - BOT_MASK.length, w, BOT_MASK.length);
}

/** A bar's animated state: the shown fill and the ghost, both 0..1. */
export function barState(frac = 1) {
    return { fill: frac, ghost: frac, hold: 0 };
}

/**
 * Moves a bar's shown values toward `frac` over `dtMs`: the fill eases in about FILL_MS; after
 * a drop the ghost holds GHOST_DELAY_MS, then drains over about GHOST_MS. A rise snaps the ghost.
 */
export function advanceBar(st, frac, dtMs) {
    frac = Math.max(0, Math.min(1, Number.isFinite(frac) ? frac : 0));
    if (frac < st.fill - 1e-4 && st.ghost < st.fill) st.ghost = st.fill;
    if (frac < st.fill - 1e-4) st.hold = GHOST_DELAY_MS;
    const k = 1 - Math.exp(-dtMs / (FILL_MS / 3));
    st.fill += (frac - st.fill) * k;
    if (Math.abs(st.fill - frac) < 0.002) st.fill = frac;
    if (st.ghost <= st.fill) { st.ghost = st.fill; st.hold = 0; return st; }
    if (st.hold > 0) { st.hold -= dtMs; return st; }
    st.ghost += (st.fill - st.ghost) * (1 - Math.exp(-dtMs / (GHOST_MS / 3)));
    if (st.ghost - st.fill < 0.002) st.ghost = st.fill;
    return st;
}

/** Draws a whole bar: track, black edge, ghost, sheened fill. (x, y) is its top-left, CSS px. */
export function drawBar(ctx, x, y, w, h, st, color) {
    x = Math.round(x); y = Math.round(y);
    ctx.fillStyle = '#000';
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);          // box-shadow: 0 0 0 1px #000
    ctx.fillStyle = '#111';
    ctx.fillRect(x, y, w, h);
    if (st.ghost > st.fill) {
        ctx.fillStyle = '#fff';
        ctx.fillRect(x, y, Math.round(w * st.ghost), h);
    }
    drawBarFill(ctx, x, y, Math.round(w * st.fill), h, color);
}
