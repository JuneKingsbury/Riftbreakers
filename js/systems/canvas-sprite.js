// Canvas helpers for 16x16 skin sprites in 2D views: outlines, white hit silhouettes,
// mirrored copies, tints, and drawing a sprite about its feet with a sprite-motion transform.
//
// The outline is drawn by stamping a silhouette four times (from Riftrunners' js/anim.js), not
// with getImageData, so it also works on tainted canvases (pages opened over file://).

function canvasOf(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    return [c, g];
}

const dims = (src) => [src.naturalWidth || src.width, src.naturalHeight || src.height];

/** `src` filled with one color, keeping its shape (a white hit flash, an outline stamp). */
export function silhouette(src, color = '#fff') {
    const [w, h] = dims(src);
    const [c, g] = canvasOf(w, h);
    g.drawImage(src, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color;
    g.fillRect(0, 0, w, h);
    return c;
}

/** `src` with a 1px 4-neighbour ring of `color`; the result is 2px wider and taller. */
export function outline(src, color = '#000') {
    const [w, h] = dims(src);
    const sil = silhouette(src, color);
    const [c, g] = canvasOf(w + 2, h + 2);
    g.drawImage(sil, 0, 1); g.drawImage(sil, 2, 1); g.drawImage(sil, 1, 0); g.drawImage(sil, 1, 2);
    g.drawImage(src, 1, 1);
    return c;
}

/** `src` mirrored left to right. */
export function flipped(src) {
    const [w, h] = dims(src);
    const [c, g] = canvasOf(w, h);
    g.translate(w, 0);
    g.scale(-1, 1);
    g.drawImage(src, 0, 0);
    return c;
}

/** `src` multiplied by a CSS color, cut back to its own shape (as UnitSprites tints). */
export function tinted(src, tint) {
    const [w, h] = dims(src);
    const [c, g] = canvasOf(w, h);
    g.drawImage(src, 0, 0);
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = tint;
    g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(src, 0, 0);
    return c;
}

/** `src` scaled up by a whole number with hard pixel edges (pre-baked for fast blits). */
export function scaled(src, k) {
    const [w, h] = dims(src);
    const [c, g] = canvasOf(w * k, h * k);
    g.drawImage(src, 0, 0, w * k, h * k);
    return c;
}

/**
 * Draws `spr` standing at (footX, footY) with a compose()/crowdMotion() transform `a`.
 * `size` is the drawn height of a 16px body; outlined (18px) sprites keep their ring outside it.
 * `flash` (0..1) overlays `flashSpr` (the sprite's white silhouette) at that strength.
 */
export function drawComposed(ctx, spr, footX, footY, size, a, flip = false, flash = 0, flashSpr = null) {
    if (!spr) return;
    const [sw, sh] = dims(spr);
    const k = size / 16;
    const pad = (sw - 16 * Math.round(sw / 16)) / 2 * k;   // outlined sprites have a 1px ring
    const w = sw * k, h = sh * k;
    ctx.save();
    if (a.alpha !== 1) ctx.globalAlpha *= a.alpha;
    ctx.translate(Math.round(footX + a.dx * k), Math.round(footY + a.dy * k));
    if (a.rot) ctx.rotate(a.rot);
    const gy = (size + (a.grow || 0) * k) / size;
    ctx.scale(a.sx * (flip ? -1 : 1), a.sy * gy);
    ctx.drawImage(spr, -w / 2, -h + pad, w, h);
    if (flash > 0 && flashSpr) {
        ctx.globalAlpha *= flash;
        ctx.drawImage(flashSpr, -w / 2, -h + pad, w, h);
    }
    ctx.restore();
}
