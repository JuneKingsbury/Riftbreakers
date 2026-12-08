// Particles and effect sprites for 2D canvas views. Same recipes as the 3D battle effects
// (tactical/battle-fx.js): BattleFx.burst() and BattleFx.sprite() take the same option names,
// so a preset written for one plays in the other. Positions are ground x/y plus a height z,
// all in "units" (the 3D view's tiles); `unit` sets how many world px a unit is.
//
// Built for crowds: particles live in fixed-size typed arrays (no allocation per spawn, a
// swap-remove on death), and each layer's capacity follows Settings > Graphics > Effects.
//
// @par Thread Safety:
//      Not thread-safe. Main thread only.
import { perfSettings, scaledParticleCount } from '../core/perf-settings.js';

/** Layers, drawn in this order. `soft`: a round glow dot; `add`: additive blending. */
export const LAYERS_2D = {
    debris: { size: 0.09, soft: false, add: false },
    cloud:  { size: 0.24, soft: true,  add: false },
    spark:  { size: 0.075, soft: false, add: true },
    mote:   { size: 0.11, soft: false, add: true },
    glow:   { size: 0.2,  soft: true,  add: true },
};

/** Particles per layer at each Effects level. */
export const LAYER_CAPACITY = { full: 900, reduced: 450, minimal: 160 };

const F = 13;   // floats per particle
// x y z vx vy vz life lifeSec gravity drag wobble phase alpha
const rand = (a, b) => a + Math.random() * (b - a);

class Layer2D {
    constructor(cap, opts) {
        this.cap = cap;
        this.opts = opts;
        this.n = 0;
        this.f = new Float32Array(cap * F);
        this.color = new Uint16Array(cap);
        this.floor = new Float32Array(cap);
    }

    add(x, y, z, vx, vy, vz, lifeSec, gravity, drag, wobble, alpha, colorIdx, floor) {
        if (this.n >= this.cap) return;
        const i = this.n++, o = i * F, f = this.f;
        f[o] = x; f[o + 1] = y; f[o + 2] = z; f[o + 3] = vx; f[o + 4] = vy; f[o + 5] = vz;
        f[o + 6] = 1; f[o + 7] = lifeSec; f[o + 8] = gravity; f[o + 9] = drag; f[o + 10] = wobble;
        f[o + 11] = Math.random() * 6.28; f[o + 12] = alpha;
        this.color[i] = colorIdx;
        this.floor[i] = floor;
    }

    update(dt) {
        const f = this.f;
        for (let i = this.n - 1; i >= 0; i--) {
            const o = i * F;
            f[o + 6] -= dt / f[o + 7];
            if (f[o + 6] <= 0) { this._remove(i); continue; }
            f[o + 5] -= f[o + 8] * dt;                 // gravity pulls z down
            const d = f[o + 9];
            if (d !== 1) { f[o + 3] *= d; f[o + 4] *= d; }
            f[o] += f[o + 3] * dt; f[o + 1] += f[o + 4] * dt; f[o + 2] += f[o + 5] * dt;
            const fl = this.floor[i];
            if (fl > -1e8 && f[o + 2] < fl) { f[o + 2] = fl; f[o + 5] = 0; f[o + 3] *= 0.5; f[o + 4] *= 0.5; }
        }
    }

    _remove(i) {
        const last = --this.n;
        if (i === last) return;
        this.f.copyWithin(i * F, last * F, last * F + F);
        this.color[i] = this.color[last];
        this.floor[i] = this.floor[last];
    }
}

export class Particles2D {
    /** @param {{unit?: number}} opts  world px per unit (default 16, one tile of 16px art) */
    constructor({ unit = 16 } = {}) {
        this.unit = unit;
        this.colors = [];
        this._colorIdx = new Map();
        this._dots = new Map();
        this.resize();
    }

    /** Re-reads the Effects setting and resizes the layers (drops live particles). */
    resize() {
        const cap = LAYER_CAPACITY[perfSettings().effects] ?? LAYER_CAPACITY.full;
        this.layers = Object.fromEntries(Object.entries(LAYERS_2D).map(([k, o]) => [k, new Layer2D(cap, o)]));
    }

    get count() {
        let n = 0;
        for (const l of Object.values(this.layers)) n += l.n;
        return n;
    }

    _color(c) {
        let i = this._colorIdx.get(c);
        if (i == null) { i = this.colors.length; this.colors.push(c); this._colorIdx.set(c, i); }
        return i;
    }

    /**
     * Spawns `count` particles at `at` ({x, y, z?}, world px). Options as BattleFx.burst, in
     * units (`dir` is {x, y} on the ground; BattleFx's {x, z} also works).
     */
    burst(at, { layer = 'spark', count = 6, colors = '#ffffff', dir = null, spread = Math.PI, speed = [0.6, 1.4],
        up = [0, 0.3], gravity = 0, life = [0.35, 0.6], radius = 0.05, floor = null, wobble = 0, alpha = 0.95, drag = 1 } = {}) {
        const L = this.layers[layer];
        if (!L) return;
        count = scaledParticleCount(count);
        if (count <= 0) return;
        const u = this.unit;
        const list = Array.isArray(colors) ? colors : [colors];
        const idx = list.map(c => this._color(c));
        const dy = dir ? (dir.y ?? dir.z ?? 0) : 0;
        const base = dir ? Math.atan2(dy, dir.x) : 0;
        const z0 = (at.z ?? 0);
        for (let i = 0; i < count; i++) {
            const a = dir ? base + (count > 1 ? (i / (count - 1) - 0.5) * 2 * spread : 0) + rand(-0.25, 0.25)
                          : (i / count) * Math.PI * 2 + rand(-0.6, 0.6);
            const s = rand(speed[0], speed[1]) * u;
            L.add(at.x + rand(-radius, radius) * u, at.y + rand(-radius, radius) * u, z0 + rand(0, radius) * u,
                Math.cos(a) * s, Math.sin(a) * s, rand(up[0], up[1]) * u,
                rand(life[0], life[1]), gravity * u, drag, wobble * u, alpha,
                idx[(Math.random() * idx.length) | 0], floor == null ? -1e9 : floor * u);
        }
    }

    update(dtSec) {
        const dt = Math.min(dtSec, 0.1);
        for (const l of Object.values(this.layers)) l.update(dt);
    }

    // A soft round dot of one color, for the big glowing layers.
    _dot(ci) {
        let d = this._dots.get(ci);
        if (d) return d;
        d = document.createElement('canvas');
        d.width = d.height = 16;
        const g = d.getContext('2d');
        // A white soft dot (as BattleFx's softDot), then recolored keeping its alpha.
        const grad = g.createRadialGradient(8, 8, 0, 8, 8, 8);
        grad.addColorStop(0, 'rgba(255,255,255,1)');
        grad.addColorStop(0.5, 'rgba(255,255,255,0.7)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grad;
        g.fillRect(0, 0, 16, 16);
        g.globalCompositeOperation = 'source-in';
        g.fillStyle = this.colors[ci];
        g.fillRect(0, 0, 16, 16);
        this._dots.set(ci, d);
        return d;
    }

    /**
     * Draws every layer. `ctx` is already transformed to world px. Height z lifts a particle
     * up the screen (top-down view with a slight tilt). `view` {x0, y0, x1, y1} culls.
     */
    draw(ctx, view = null) {
        const u = this.unit;
        const prevOp = ctx.globalCompositeOperation;
        for (const l of Object.values(this.layers)) {
            if (!l.n) continue;
            const o = l.opts;
            const size = Math.max(1, u * o.size * (o.soft ? 1.6 : 1));
            ctx.globalCompositeOperation = o.add ? 'lighter' : 'source-over';
            const f = l.f;
            let lastColor = -1;
            for (let i = 0; i < l.n; i++) {
                const p = i * F;
                const life = f[p + 6];
                const wob = f[p + 10] ? Math.sin(f[p + 11] + (1 - life) * 12) * f[p + 10] : 0;
                const x = f[p] + wob, y = f[p + 1] - f[p + 2];
                if (view && (x < view.x0 || x > view.x1 || y < view.y0 || y > view.y1)) continue;
                ctx.globalAlpha = f[p + 12] * Math.min(1, life * 1.6);
                const ci = l.color[i];
                if (o.soft) {
                    ctx.drawImage(this._dot(ci), x - size / 2, y - size / 2, size, size);
                } else {
                    if (ci !== lastColor) { ctx.fillStyle = this.colors[ci]; lastColor = ci; }
                    ctx.fillRect(x - size / 2, y - size / 2, size, size);
                }
            }
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = prevOp;
    }

    clear() {
        for (const l of Object.values(this.layers)) l.n = 0;
    }
}

/**
 * Skin effect sprites that grow, rise, slide, spin and fade in code (BattleFx.sprite options,
 * sizes in units). `image(key)` resolves an effects sprite, or null to skip it.
 */
export class FxSprites2D {
    constructor(image, { unit = 16, max = 160 } = {}) {
        this.image = image;
        this.unit = unit;
        this.max = max;
        this.list = [];
    }

    add(key, at, { ms = 400, size = 0.6, grow = 0, rise = 0, slide = null, rotation = 0, spin = 0,
        fadeFrom = 0.6, popIn = 0, additive = false, opacity = 1 } = {}) {
        const img = this.image(key);
        if (!img || this.list.length >= this.max) return null;
        const fx = { img, x: at.x, y: at.y, z: at.z ?? 0, age: 0, ms, size, grow, rise, slide, rotation, spin, fadeFrom, popIn, additive, opacity };
        this.list.push(fx);
        return fx;
    }

    update(dtMs) {
        for (let i = this.list.length - 1; i >= 0; i--) {
            const fx = this.list[i];
            fx.age += dtMs;
            if (fx.age >= fx.ms) { this.list[i] = this.list[this.list.length - 1]; this.list.pop(); }
        }
    }

    draw(ctx) {
        const u = this.unit;
        for (const fx of this.list) {
            const t = Math.min(1, fx.age / fx.ms);
            const pop = fx.popIn ? Math.min(1, fx.age / fx.popIn) : 1;
            const size = (fx.size + fx.grow * t) * (0.6 + 0.4 * (pop * (2 - pop))) * u;
            const ease = t * (2 - t);
            const x = fx.x + (fx.slide?.x ?? 0) * ease * u;
            const y = fx.y + (fx.slide?.y ?? 0) * ease * u - (fx.z + fx.rise * ease * u);
            const fade = t < fx.fadeFrom ? 1 : 1 - (t - fx.fadeFrom) / (1 - fx.fadeFrom);
            ctx.save();
            ctx.globalAlpha = fx.opacity * Math.max(0, fade);
            if (fx.additive) ctx.globalCompositeOperation = 'lighter';
            ctx.translate(x, y);
            const rot = fx.rotation + fx.spin * t;
            if (rot) ctx.rotate(rot);
            ctx.drawImage(fx.img, -size / 2, -size / 2, size, size);
            ctx.restore();
        }
    }

    clear() { this.list.length = 0; }
}
