// The flame beside the New Run screen's Rift Pressure multiplier: a small pixel-art fire that
// grows with the multiplier. It is three nested teardrops (outer, middle, core), each row
// flickering in width, with sparks rising off the tip. As the pressure climbs it gets taller,
// wider and hotter: deep red and orange at first, a white-hot core and more sparks near the top.
// With no pressure it's out.
//
// The screen redraws its HTML on every change, so the loop belongs to its canvas: it stops by
// itself once that canvas leaves the page. Players who ask for reduced motion get one still
// frame.

const PIXEL = 2;   // canvas pixels per art pixel

// [outer, middle, core] colors, cool to hot.
const PALETTES = [
    ['#a3260f', '#e8601c', '#ffb347'],
    ['#c9341a', '#ff8a24', '#ffe08a'],
    ['#e2461e', '#ffb040', '#ffffff'],
];

const reducedMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

/** How big and hot the flame is for a multiplier: 0 at ×1 (out), 1 at full pressure (×4.3). */
export function flameStrength(mult) {
    return Math.max(0, Math.min(1, (mult - 1) / 3.3));
}

/** The canvas's size in CSS pixels for a multiplier: none at ×1, growing to full size. */
export function flameSize(mult) {
    const s = flameStrength(mult);
    return s > 0 ? Math.round(22 + 34 * s) : 0;
}

/**
 * Half-width (0-1 of the base) of a teardrop at height `h` (0 at the base, 1 at the tip):
 * rounded at the bottom, widest a quarter of the way up, tapering to a point.
 */
function teardrop(h) {
    if (h <= 0 || h >= 1) return 0;
    return h < 0.25 ? Math.sqrt(h / 0.25) : Math.pow((1 - h) / 0.75, 0.85);
}

/**
 * Starts the flame on `canvas` for `mult`. Safe to call on a canvas that isn't in the page
 * yet. Returns a stop function.
 */
export function mountHeatFlame(canvas, mult) {
    const strength = flameStrength(mult);
    const size = flameSize(mult);
    if (!canvas || !size) return () => {};
    canvas.width = canvas.height = Math.ceil(size / PIXEL) * PIXEL;
    canvas.style.width = canvas.style.height = `${size}px`;
    canvas.style.imageRendering = 'pixelated';
    const g = canvas.getContext?.('2d');
    if (!g) return () => {};
    const cells = canvas.width / PIXEL;
    const palette = PALETTES[Math.min(PALETTES.length - 1, Math.floor(strength * PALETTES.length))];
    const height = cells * (0.7 + 0.25 * strength);        // the outer flame's height in cells
    const halfBase = cells * (0.2 + 0.1 * strength);         // its widest half-width
    const layers = [[1, 0], [0.68, 0.06], [0.38, 0.1]];      // [scale, lift off the base]
    const sparks = [];
    const maxSparks = Math.round(2 + 8 * strength);
    const mid = cells / 2;

    const draw = (t) => {
        g.clearRect(0, 0, canvas.width, canvas.height);
        layers.forEach(([scale, lift], li) => {
            g.fillStyle = palette[li];
            const h = height * scale;
            const base = cells - 1 - lift * cells;
            for (let row = 0; row < h; row++) {
                const y = row / h;
                // Each row's edge flickers on its own, a little more toward the tip.
                const flicker = 1 + 0.18 * Math.sin(t * 11 + row * 1.7 + li) * (0.4 + y);
                const sway = Math.sin(t * 4 + row * 0.35) * y * 1.2;
                const w = Math.round(teardrop(y) * halfBase * scale * flicker);
                if (w <= 0) continue;
                g.fillRect(Math.round(mid + sway - w) * PIXEL, Math.round(base - row) * PIXEL, w * 2 * PIXEL, PIXEL);
            }
        });
        g.fillStyle = palette[2];
        for (const s of sparks) {
            g.globalAlpha = Math.max(0, 1 - s.life / s.ttl);
            g.fillRect(Math.round(s.x) * PIXEL, Math.round(s.y) * PIXEL, PIXEL, PIXEL);
        }
        g.globalAlpha = 1;
    };

    if (reducedMotion()) { draw(0); return () => {}; }

    let last = null, frame = null, stopped = false;
    const step = (now) => {
        if (stopped || !canvas.isConnected) { stopped = true; return; }
        const dt = last == null ? 0 : Math.min(0.05, (now - last) / 1000);
        last = now;
        if (sparks.length < maxSparks && Math.random() < 0.15 + 0.3 * strength) {
            sparks.push({ x: mid + (Math.random() - 0.5) * halfBase, y: cells - height * 0.75, life: 0, ttl: 0.4 + Math.random() * 0.5, vx: (Math.random() - 0.5) * 4 });
        }
        for (const s of sparks) { s.life += dt; s.y -= cells * 0.9 * dt; s.x += s.vx * dt; }
        for (let i = sparks.length - 1; i >= 0; i--) if (sparks[i].life >= sparks[i].ttl || sparks[i].y < 0) sparks.splice(i, 1);
        draw(now / 1000);
        frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => { stopped = true; if (frame != null) cancelAnimationFrame(frame); };
}
