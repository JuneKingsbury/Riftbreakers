// Damage numbers for a crowd: digits are pre-drawn once into small canvases (white, crit
// yellow, burn orange, hurt red; each with a dark outline), and each number is a few blits.
// Numbers pop in, rise and fade (the Riftrunners/Rifthold float). Repeated hits on one target
// within a moment add up into one number, and past MAX the newest replace the oldest.

const MAX = 90;
const LIFE_MS = 650;
const MERGE_MS = 120;
const STYLES = { hit: '#ffffff', crit: '#ffe14a', burn: '#ff9a3a', poison: '#9ee05a', hurt: '#ff5050', heal: '#66ff88' };
const GLYPHS = '0123456789+-';

function bakeGlyphs(color) {
    const H = 12, W = 9;
    const out = {};
    for (const ch of GLYPHS) {
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const g = c.getContext('2d');
        g.font = 'bold 11px monospace';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineWidth = 3;
        g.strokeStyle = 'rgba(0,0,0,0.85)';
        g.strokeText(ch, W / 2, H / 2 + 1);
        g.fillStyle = color;
        g.fillText(ch, W / 2, H / 2 + 1);
        out[ch] = c;
    }
    return out;
}

export class DamageNumbers {
    constructor() {
        this.glyphs = Object.fromEntries(Object.entries(STYLES).map(([k, c]) => [k, bakeGlyphs(c)]));
        this.list = [];
    }

    /** Shows `value` over (x, y) world px. `style`: hit | crit | burn | hurt | heal. `key`: merge target. */
    add(x, y, value, style = 'hit', key = null, now = 0) {
        if (key != null) {
            for (const n of this.list) {
                if (n.key === key && n.style === style && now - n.born < MERGE_MS) { n.value += value; n.text = String(n.value); n.born = now; return; }
            }
        }
        if (this.list.length >= MAX) this.list.shift();
        this.list.push({ x: x + (Math.random() - 0.5) * 6, y, value, text: String(value), style, key, born: now });
    }

    /** Draws at world scale; numbers keep a readable size whatever the zoom (`scale`: css px per world px). */
    draw(ctx, now, scale = 3) {
        const k = 1.25 / scale;                    // a glyph is about 15 css px tall
        for (let i = this.list.length - 1; i >= 0; i--) {
            const n = this.list[i];
            const t = (now - n.born) / LIFE_MS;
            if (t >= 1) { this.list.splice(i, 1); continue; }
            const pop = t < 0.15 ? 0.7 + 2 * t : 1 + (n.style === 'crit' ? 0.3 : 0);
            const s = k * pop;
            const y = n.y - 14 - t * 16;
            ctx.globalAlpha = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
            const g = this.glyphs[n.style] ?? this.glyphs.hit;
            const w = 7 * s;
            let x = n.x - (n.text.length * w) / 2;
            for (const ch of n.text) {
                const img = g[ch];
                if (img) ctx.drawImage(img, x, y - 6 * s, 9 * s, 12 * s);
                x += w;
            }
        }
        ctx.globalAlpha = 1;
    }

    clear() { this.list.length = 0; }
}
