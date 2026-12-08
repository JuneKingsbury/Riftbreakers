// Draws a Rift Horde stage on one 2D canvas, top-down: the realm's ground, hazards and zones,
// pickups, the crowd, the hero, weapons, enemy shots, effects, numbers and health bars. The
// sim's positions are interpolated between steps, so motion stays smooth at any display rate.
//
// Zoom keeps the stage fair on any screen: the world is drawn at a whole number of device
// pixels per sprite pixel (crisp pixel art), chosen so a phone held upright still shows at least
// MIN_VIEW_PORTRAIT world px across, and a wide screen at least MIN_VIEW_LANDSCAPE px top to bottom.
//
// Health bars use Riftbreak's bar look (systems/canvas-bars.js, from ui/bar-fx.js) and are drawn
// in CSS px over the world, the size the battle view's unit bars are.
import { compose, crowdMotion, flashAmount, motionState, MOTION } from '../../systems/sprite-motion.js';
import { drawComposed } from '../../systems/canvas-sprite.js';
import { barState, advanceBar, drawBar } from '../../systems/canvas-bars.js';
import { pixelRatio } from '../../core/perf-settings.js';
import { elementPalette, elementProjectileSprite, HP_BAR_COLORS, POISON_COLORS } from '../../tactical/fx-presets.js';
import { WEAPONS } from '../data/weapons.js';
import { GEM_TIERS, PICKUP_SPRITES } from '../data/economy.js';
import { gemTier } from '../sim/combat.js';
import { SpriteBank, SHOT_RINGS, HERO_ARROW_RINGS, EVOLVED_ARROW_RINGS } from './sprite-bank.js';
import { Ground } from './ground.js';
import { Fx2D } from './fx2d.js';
import { STICK_RADIUS } from '../input.js';

export const MIN_VIEW_PORTRAIT = 220;     // world px across, upright phone
export const MIN_VIEW_LANDSCAPE = 250;    // world px top to bottom, everything else

const HERO_SIZE = 16;
const BAR_W = 34, BAR_H = 5;              // the battle view's unit bars (.tac3d-bar), CSS px
const STATUS_MOTES_PER_FRAME = 40;
// Enemy arrows are drawn a little bigger than the hero's, so they're easy to see coming (world px).
const ENEMY_ARROW_SIZE = 13;
// Arrow Rain's arrows come down steeply, a little slanted (radians; the art points right).
const ARROW_FALL = Math.PI / 2 - 0.25;
const SHADOW = (() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 16; c.height = 6;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(0,0,0,0.32)';
    g.beginPath(); g.ellipse(8, 3, 7, 2.6, 0, 0, Math.PI * 2); g.fill();
    return c;
})();

const ref = (s) => { const i = s.indexOf(':'); return i < 0 ? ['effects', s] : [s.slice(0, i), s.slice(i + 1)]; };

/** Device px per world px for a canvas of cssW x cssH at device pixel ratio `dpr`. */
export function viewScale(cssW, cssH, dpr) {
    const portrait = cssH > cssW;
    const ideal = portrait ? cssW * dpr / MIN_VIEW_PORTRAIT : cssH * dpr / MIN_VIEW_LANDSCAPE;
    return ideal >= 2 ? Math.floor(ideal) : Math.max(0.5, ideal);
}

export class Renderer2D {
    constructor(canvas, skinManager, world, appearance) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.world = world;
        this.appearance = appearance;
        this.bank = new SpriteBank(skinManager);
        this.ground = new Ground(skinManager, world.waves.look);
        this.fx = new Fx2D(this.bank);
        this.heroMotion = motionState('Swing', 7);
        this.motions = new Map();       // enemy uid -> motion state (elites and bosses)
        this.barStates = new Map();     // 'hero' | enemy uid -> bar ghost state
        this.fx.motionFor = (e) => this._motion(e);
        this._list = [];
        this._bars = [];
        this._motes = 0;
        this._crowd = { rot: 0, dx: 0, dy: 0, sx: 1, sy: 1, alpha: 1, grow: 0 };
        this.cssW = 0; this.cssH = 0; this.scale = 1; this.dpr = 1;
        this.lastNow = 0;
        this.dtMs = 16;
        this.cam = { x: 0, y: 0 };
        this._ox = 0; this._oy = 0;
    }

    /** Fits the canvas to its box. Returns the visible half extents in world px. */
    resize() {
        const r = this.canvas.getBoundingClientRect();
        const dpr = pixelRatio();
        const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
        if (w !== this.cssW || h !== this.cssH || dpr !== this.dpr) {
            this.cssW = w; this.cssH = h; this.dpr = dpr;
            this.canvas.width = Math.round(w * dpr);
            this.canvas.height = Math.round(h * dpr);
            this.scale = viewScale(w, h, dpr);
        }
        return { hw: this.canvas.width / this.scale / 2, hh: this.canvas.height / this.scale / 2 };
    }

    /** CSS px per world px (for sizing things drawn in world space to stay readable). */
    get cssScale() { return this.scale / this.dpr; }

    _motion(e) {
        let m = this.motions.get(e.uid);
        if (!m) { m = motionState('Swing', e.seed); this.motions.set(e.uid, m); }
        return m;
    }

    _img(s) {
        const [cat, key] = ref(s);
        return cat === 'effects' ? this.bank.effect(key) : this.bank.sprite(cat, key);
    }

    /**
     * Draws a frame. `alpha` (0..1): how far between the last two sim steps; `input`: the
     * InputState, for the joystick ring.
     */
    draw(now, alpha, input) {
        const dtMs = this.lastNow ? Math.min(100, now - this.lastNow) : 16;
        this.lastNow = now;
        this.dtMs = dtMs;
        const world = this.world, ctx = this.ctx, h = world.hero;
        this.fx.consume(world, now, this.heroMotion);
        this.fx.update(dtMs);

        const lerp = (a, b) => a + (b - a) * alpha;
        const hx = lerp(h.px, h.x), hy = lerp(h.py, h.y);
        this.cam.x = hx; this.cam.y = hy - 6;
        const W = this.canvas.width, H = this.canvas.height, s = this.scale;
        const sx = this.fx.shake ? (Math.random() - 0.5) * this.fx.shake * 2 : 0;
        const sy = this.fx.shake ? (Math.random() - 0.5) * this.fx.shake * 2 : 0;
        const ox = Math.round(W / 2 - (this.cam.x + sx) * s), oy = Math.round(H / 2 - (this.cam.y + sy) * s);
        this._ox = ox; this._oy = oy;
        const vw = W / s / 2, vh = H / s / 2;
        const view = { x0: this.cam.x - vw - 24, x1: this.cam.x + vw + 24, y0: this.cam.y - vh - 24, y1: this.cam.y + vh + 40 };

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.fillStyle = this.ground.bg;
        ctx.fillRect(0, 0, W, H);
        ctx.setTransform(s, 0, 0, s, ox, oy);
        ctx.imageSmoothingEnabled = false;
        this.ground.draw(ctx, view.x0, view.y0, view.x1, view.y1);

        this._bars.length = 0;
        this._motes = 0;
        this._drawHazards(ctx, now);
        this._drawZones(ctx, now);
        this._drawAuras(ctx, hx, hy, now);
        this._drawGems(ctx, view, now);
        this._drawUnits(ctx, view, now, alpha, hx, hy);
        this._drawTethers(ctx, hx, hy, alpha, now);
        this._drawOrbits(ctx, hx, hy);
        this._drawProjectiles(ctx, view, alpha);
        this._drawShots(ctx, view, alpha);
        this.fx.drawWorld(ctx, now, { x: hx, y: hy });
        this.fx.particles.draw(ctx, view);
        this.fx.sprites.draw(ctx);
        this.fx.numbers.draw(ctx, now, this.cssScale);

        // CSS px space: health bars, joystick. Device px: the hurt flash.
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        this._drawBars(ctx);
        if (input?.stick) this._drawStick(ctx, input.stick);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (this.fx.flash > 0) {
            ctx.fillStyle = `rgba(255,30,30,${(this.fx.flash * 0.35).toFixed(3)})`;
            ctx.fillRect(0, 0, W, H);
        }
        // Forget the animation state of enemies that are gone.
        if (this.motions.size > 64 || this.barStates.size > 64) {
            const live = new Set();
            for (const e of world.pools.enemies.items) if (e.alive) live.add(e.uid);
            for (const uid of this.motions.keys()) if (!live.has(uid)) this.motions.delete(uid);
            for (const k of this.barStates.keys()) if (k !== 'hero' && !live.has(k)) this.barStates.delete(k);
        }
    }

    // ---- Ground layer: hazards, zones, auras, pickups -----------------------------------------

    _drawHazards(ctx, now) {
        for (const z of this.world.hazards) {
            const t = 1 - z.fuse / z.total;
            ctx.globalAlpha = 0.18 + 0.12 * Math.sin(now / 60);
            ctx.fillStyle = '#ff3a2a';
            ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = 0.45;
            ctx.beginPath(); ctx.arc(z.x, z.y, z.r * t, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = 0.9;
            ctx.strokeStyle = '#ff8a6a';
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.globalAlpha = 1;
    }

    _drawZones(ctx, now) {
        const ws = this.world.hero.weapons;
        for (const z of this.world.pools.zones.items) {
            if (!z.alive) continue;
            const id = ws[z.slot]?.id;
            const def = WEAPONS[id];
            if (!def) continue;
            const colors = def.color ? [def.color, def.color] : (elementPalette(def.element) ?? ['#fff', '#ccc']);
            if (z.delay > 0) {
                const t = 1 - z.delay / (def.base.delay || 0.3);
                ctx.globalAlpha = 0.25 + 0.5 * t;
                ctx.strokeStyle = colors[0];
                ctx.lineWidth = 1;
                ctx.setLineDash([2, 3]);
                ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); ctx.stroke();
                ctx.setLineDash([]);
                if (id === 'acid_flask') {
                    // The flask in flight: an arc from where it was thrown.
                    const x = z.fromX + (z.x - z.fromX) * t, y = z.fromY + (z.y - z.fromY) * t - Math.sin(t * Math.PI) * 30;
                    const flask = this._img('items:health_potion');
                    ctx.globalAlpha = 1;
                    if (flask) ctx.drawImage(flask, x - 5, y - 10, 10, 10);
                }
                continue;
            }
            const fade = Math.min(1, z.life / 0.3);
            ctx.globalAlpha = 0.28 * fade;
            ctx.fillStyle = colors[1] ?? colors[0];
            ctx.beginPath(); ctx.ellipse(z.x, z.y, z.r, z.r * 0.8, 0, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = 0.6 * fade;
            ctx.strokeStyle = colors[0];
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.globalAlpha = fade;
            if (def.sprite && !def.base.once) {
                const img = this._img(def.sprite);
                if (img) {
                    ctx.save();
                    ctx.translate(z.x, z.y - 4);
                    ctx.rotate(now / 300);
                    ctx.globalAlpha = 0.75 * fade;
                    const sz = Math.min(24, z.r * 0.8);
                    ctx.drawImage(img, -sz / 2, -sz / 2, sz, sz);
                    ctx.restore();
                }
            }
            // Arrow rain: arrows dropping into the patch.
            if (id === 'arrow_rain') {
                const arrow = this._img('projectile_arrow');
                for (let i = 0; i < 4 && arrow; i++) {
                    const ph = ((now / 260 + i * 0.27 + z.i * 0.13) % 1);
                    const ax = z.x + Math.sin(i * 2.3 + z.i) * z.r * 0.7, ay = z.y + Math.cos(i * 1.7 + z.i) * z.r * 0.5;
                    ctx.save();
                    // Dropping in at a slant, head first, along the angle they're drawn at.
                    const fall = (1 - ph) * 26;
                    ctx.translate(ax - Math.cos(ARROW_FALL) * fall, ay - Math.sin(ARROW_FALL) * fall);
                    ctx.rotate(ARROW_FALL);
                    ctx.globalAlpha = fade * (ph < 0.85 ? 1 : (1 - ph) / 0.15);
                    ctx.drawImage(arrow, -5, -5, 10, 10);
                    ctx.restore();
                }
            }
            if (this._motes < STATUS_MOTES_PER_FRAME && Math.random() < 0.25) {
                this._motes++;
                this.fx.particles.burst({ x: z.x + (Math.random() - 0.5) * z.r * 1.4, y: z.y + (Math.random() - 0.5) * z.r, z: 1 },
                    { layer: 'mote', count: 1, colors, speed: [0, 0.1], up: [0.3, 0.7], gravity: -0.3, life: [0.4, 0.7], radius: 0.05, alpha: 0.75 });
            }
        }
        ctx.globalAlpha = 1;
    }

    _drawAuras(ctx, hx, hy, now) {
        for (const w of this.world.hero.weapons) {
            const def = WEAPONS[w.id];
            if (def.behaviour !== 'aura') continue;
            const colors = elementPalette(def.element) ?? ['#fff'];
            const r = w.stats.radius;
            ctx.globalAlpha = 0.10 + 0.03 * Math.sin(now / 300);
            ctx.fillStyle = colors[1] ?? colors[0];
            ctx.beginPath(); ctx.arc(hx, hy, r, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = 0.35;
            ctx.strokeStyle = colors[0];
            ctx.lineWidth = 1;
            ctx.setLineDash([3, 4]);
            ctx.lineDashOffset = -now / 60;
            ctx.stroke();
            ctx.setLineDash([]);
        }
        ctx.globalAlpha = 1;
    }

    _drawGems(ctx, view, now) {
        for (const g of this.world.pools.gems.items) {
            if (!g.alive || g.x < view.x0 || g.x > view.x1 || g.y < view.y0 || g.y > view.y1) continue;
            const bob = Math.sin(now / 220 + g.i) * 1.2;
            let img, size;
            if (g.type === 'xp') {
                const tier = gemTier(g.value);
                img = this._img(GEM_TIERS[tier].sprite);
                size = 7 + tier * 2;
                // A glint now and then, so a field of gems twinkles.
                if (((now / 90 + g.i * 7) | 0) % 37 === 0 && this._motes < STATUS_MOTES_PER_FRAME) {
                    this._motes++;
                    this.fx.particles.burst({ x: g.x, y: g.y - 4, z: 2 }, { layer: 'spark', count: 1, colors: GEM_TIERS[tier].color, speed: [0, 0.1], up: [0.2, 0.4], life: [0.2, 0.3], radius: 0.1 });
                }
            } else {
                img = this._img(PICKUP_SPRITES[g.type]);
                size = g.type === 'chest' ? 16 : g.type === 'coin' ? 9 : 11;
            }
            if (SHADOW) ctx.drawImage(SHADOW, g.x - size * 0.35, g.y - 2, size * 0.7, 3);
            if (img) ctx.drawImage(img, Math.round(g.x - size / 2), Math.round(g.y - size + bob), size, size);
            else { ctx.fillStyle = '#8ef'; ctx.fillRect(g.x - 2, g.y - 5 + bob, 4, 4); }
        }
    }

    // ---- Units ---------------------------------------------------------------------------------

    _drawUnits(ctx, view, now, alpha, hx, hy) {
        const list = this._list;
        list.length = 0;
        for (const e of this.world.pools.enemies.items) {
            if (!e.alive) continue;
            const x = e.px + (e.x - e.px) * alpha, y = e.py + (e.y - e.py) * alpha;
            if (x < view.x0 || x > view.x1 || y < view.y0 || y > view.y1) continue;
            e._dx = x; e._dy = y;
            list.push(e);
        }
        const hero = this.world.hero;
        hero._dx = hx; hero._dy = hy;
        list.push(hero);
        list.sort((a, b) => a._dy - b._dy);
        const t = this.world.t;
        for (const u of list) {
            if (u === hero) { this._drawHero(ctx, hx, hy, now); continue; }
            const k = u.k;
            const v = this.bank.kind(k, u.phase);
            const size = 16 * k.scale;
            if (SHADOW) ctx.drawImage(SHADOW, u._dx - 8 * k.scale, u._dy - 5 * k.scale, 16 * k.scale, 6 * k.scale);
            if (!v) { ctx.fillStyle = '#a44'; ctx.fillRect(u._dx - 5, u._dy - 12, 10, 12); continue; }
            // Sprites always face the way they're drawn (as in the battle view); `face` only
            // turns the direction attacks lunge.
            const facing = u.face < 0 ? -1 : 1;
            const hitAge = (t - u.hitAt) * 1000;
            let a, flash;
            if (u.rank === 'normal') {
                a = crowdMotion(this._crowd, u.stunT > 0 ? 0 : u.dist, hitAge, u.seed);
                flash = hitAge < MOTION.flashMs ? 0.75 * (1 - hitAge / MOTION.flashMs) : 0;
            } else {
                const m = this._motion(u);
                m.hp = u.hp; m.maxHp = u.maxHp;
                if (hitAge < 30 && !m.shots.recoil) { m.shots.recoil = { start: now, dur: MOTION.recoilMs }; m.flashStart = now; }
                a = compose(m, { now, facing, speed: u.stunT > 0 ? 0 : 1, phase: u.dist / MOTION.walkCyclePx * Math.PI * 2 });
                flash = flashAmount(m, now);
                if (u.windT > 0) { a.sx *= 1 + 0.12 * Math.sin(now / 40); a.dy -= 1; }
            }
            if (u.stunT > 0 && !u.frozen) a.rot += Math.sin(now / 50) * 0.12;
            drawComposed(ctx, v.img, u._dx, u._dy, size, a, false, flash, v.sil);
            // Frozen solid: an icy sheen over the sprite.
            if (u.frozen) drawComposed(ctx, v.img, u._dx, u._dy, size, a, false, 0.5, this.bank.tintedSil(v, '#9cf'));
            this._statusMotes(u);
            if (u.confuseT > 0) {
                const star = this.bank.effect('mental_break');
                if (star) ctx.drawImage(star, u._dx - 4 + Math.sin(now / 120) * 3, u._dy - size - 9, 8, 8);
            }
            if (u.rank !== 'normal') this._bar(u.uid, u._dx, u._dy - size - 3, u.hp / u.maxHp, HP_BAR_COLORS.enemy, u.rank === 'boss' ? 1.6 : 1);
            if (u.windT > 0) {
                const danger = this.bank.effect('danger');
                if (danger) ctx.drawImage(danger, u._dx - 6, u._dy - size - 20, 12, 12);
            }
        }
    }

    // Status motes rising off enemies: burning, poisoned, weakened, slowed (capped per frame).
    _statusMotes(u) {
        if (this._motes >= STATUS_MOTES_PER_FRAME) return;
        let colors = null;
        if (u.burnT > 0) colors = ['#ffe27a', '#ff9a2e', '#ff4a1e'];
        else if (u.poisonT > 0) colors = POISON_COLORS;
        else if (u.weakT > 0) colors = ['#c08cff', '#7a3ae0'];
        else if (u.slowT > 0) colors = ['#ffffff', '#a8e8ff'];
        if (!colors || Math.random() > 0.12) return;
        this._motes++;
        this.fx.particles.burst({ x: u._dx, y: u._dy, z: 6 * u.k.scale }, { layer: 'mote', count: 1, colors,
            speed: [0, 0.15], up: [0.5, 0.9], gravity: -0.3, life: [0.35, 0.55], radius: 0.25, alpha: 0.85 });
    }

    _drawHero(ctx, x, y, now) {
        const h = this.world.hero;
        const spr = this.bank.heroSprite(this.appearance);
        if (SHADOW) ctx.drawImage(SHADOW, x - 8, y - 5, 16, 6);
        const m = this.heroMotion;
        m.hp = h.hp; m.maxHp = h.maxHp;
        const face = h.faceX < -0.05 ? -1 : h.faceX > 0.05 ? 1 : (m._face ?? 1);
        m._face = face;
        const a = compose(m, { now, facing: face, speed: h.moving ? 1 : 0, phase: h.dist / MOTION.walkCyclePx * Math.PI * 2, keepBody: true });
        // Blink while it can't be hurt.
        if (h.iframes > 0 && Math.floor(now / 70) % 2) a.alpha *= 0.45;
        if (spr) drawComposed(ctx, spr.img, x, y, HERO_SIZE, a, false, flashAmount(m, now), spr.sil);
        else { ctx.fillStyle = '#4af'; ctx.fillRect(x - 5, y - 14, 10, 14); }
        this._bar('hero', x, y + 2, h.hp / h.maxHp, HP_BAR_COLORS.player, 1, true);
    }

    // Queues a health bar at world (x, y): centered, drawn later in CSS px.
    _bar(key, x, y, frac, color, widthMul = 1, below = false) {
        let st = this.barStates.get(key);
        if (!st) { st = barState(frac); this.barStates.set(key, st); }
        advanceBar(st, frac, this.dtMs);
        this._bars.push({ x, y, st, color, w: Math.round(BAR_W * widthMul), below });
    }

    _drawBars(ctx) {
        const s = this.scale, d = this.dpr;
        for (const b of this._bars) {
            const cx = (b.x * s + this._ox) / d, cy = (b.y * s + this._oy) / d;
            const y = b.below ? cy + 2 : cy - BAR_H - 2;
            drawBar(ctx, cx - b.w / 2, y, b.w, BAR_H, b.st, b.color);
        }
    }

    // ---- Weapons ---------------------------------------------------------------------------------

    _drawTethers(ctx, hx, hy, alpha, now) {
        const items = this.world.pools.enemies.items;
        for (const w of this.world.hero.weapons) {
            const def = WEAPONS[w.id];
            if (def.behaviour !== 'tether' || !w.beams?.length) continue;
            const colors = elementPalette(def.element) ?? ['#fff', '#ccc', '#888'];
            for (const b of w.beams) {
                const e = items[b.i];
                if (!e.alive || e.uid !== b.uid) continue;
                const ex = e.px + (e.x - e.px) * alpha, ey = e.py + (e.y - e.py) * alpha - 6 * e.k.scale;
                const sx = hx, sy = hy - 8;
                const nx = -(ey - sy), ny = ex - sx, nl = Math.hypot(nx, ny) || 1;
                for (const [lw, color, a] of [[3, colors[2] ?? colors[1], 0.45], [1, colors[0], 0.9]]) {
                    ctx.globalAlpha = a;
                    ctx.strokeStyle = color;
                    ctx.lineWidth = lw;
                    ctx.beginPath();
                    ctx.moveTo(sx, sy);
                    const segs = 6;
                    for (let i = 1; i <= segs; i++) {
                        const t = i / segs;
                        const wob = i < segs ? Math.sin(now / 70 + i * 1.9) * 2.5 : 0;
                        ctx.lineTo(sx + (ex - sx) * t + nx / nl * wob, sy + (ey - sy) * t + ny / nl * wob);
                    }
                    ctx.stroke();
                }
                if (this._motes < STATUS_MOTES_PER_FRAME && Math.random() < 0.3) {
                    this._motes++;
                    // Life flowing back along the beam.
                    this.fx.particles.burst({ x: ex, y: ey + 6, z: 6 }, { layer: 'mote', count: 1, colors,
                        dir: { x: sx - ex, y: sy - ey }, spread: 0.1, speed: [2.5, 3.2], up: [0, 0.1], life: [0.25, 0.35], radius: 0.05 });
                }
            }
        }
        ctx.globalAlpha = 1;
    }

    _drawOrbits(ctx, hx, hy) {
        for (const w of this.world.hero.weapons) {
            const def = WEAPONS[w.id];
            if (def.behaviour !== 'orbit' || !w.on) continue;
            const isHero = def.look === 'hero';
            const hero = isHero ? this.bank.heroSprite(this.appearance) : null;
            const img = isHero ? hero?.img : this.bank.effect(def.sprite);
            const n = Math.max(1, Math.round(w.stats.count));
            const fade = Math.min(1, w.timer / 0.25);   // shrink away at the end of the on-time
            const size = isHero ? 16 * (0.6 + 0.4 * fade) : w.stats.size * 1.8 * (0.6 + 0.4 * fade);
            const colors = elementPalette(def.element) ?? ['#fff', '#ccc'];
            for (let i = 0; i < n; i++) {
                const a = w.angle + i * Math.PI * 2 / n;
                const x = hx + Math.cos(a) * w.stats.radius, y = hy + Math.sin(a) * w.stats.radius - 6;
                ctx.globalAlpha = 0.35 * fade;
                ctx.globalCompositeOperation = 'lighter';
                ctx.fillStyle = colors[1];
                ctx.beginPath(); ctx.arc(x, y, size * 0.5, 0, Math.PI * 2); ctx.fill();
                ctx.globalCompositeOperation = 'source-over';
                if (!img) continue;
                if (isHero) {
                    // A see-through copy of the hero, washed in the illusion's color.
                    ctx.globalAlpha = 0.55 * fade;
                    ctx.drawImage(img, x - size / 2, y - size / 2 - 2, size, size);
                    ctx.globalAlpha = 0.3 * fade;
                    ctx.drawImage(this.bank.tintedSil(hero, colors[1]), x - size / 2, y - size / 2 - 2, size, size);
                } else {
                    ctx.globalAlpha = fade;
                    ctx.drawImage(img, x - size / 2, y - size / 2, size, size);
                }
            }
            ctx.globalAlpha = 1;
        }
    }

    _drawProjectiles(ctx, view, alpha) {
        const ws = this.world.hero.weapons;
        for (const p of this.world.pools.projectiles.items) {
            if (!p.alive) continue;
            const x = p.px + (p.x - p.px) * alpha, y = p.py + (p.y - p.py) * alpha;
            if (x < view.x0 || x > view.x1 || y < view.y0 || y > view.y1) continue;
            const def = WEAPONS[ws[p.slot]?.id];
            if (!def) continue;
            const key = p.boomerang ? (def.icon ?? 'slash') : def.sprite ?? elementProjectileSprite(def.element, def.motion === 'shot' ? 'shot' : 'cast');
            const colors = elementPalette(def.element) ?? ['#fff', '#ccc'];
            if (key === 'projectile_arrow') {
                // Arrows: no glow, just the arrow ringed black then white (gold once evolved),
                // as enemy arrows are ringed black then red.
                const rings = def.evolved ? EVOLVED_ARROW_RINGS : HERO_ARROW_RINGS;
                const arrow = this.bank.ringed(key, rings[0], rings[1]);
                if (arrow) {
                    const as = 10 * (arrow.width / 16);
                    ctx.save();
                    ctx.translate(x, y);
                    ctx.rotate(Math.atan2(p.vy, p.vx));     // art points right: head first
                    ctx.drawImage(arrow, -as / 2, -as / 2, as, as);
                    ctx.restore();
                }
                continue;
            }
            const img = this.bank.effect(key);
            const size = Math.max(10, (p.stats.size ?? 5) * 2);
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = 0.45;
            ctx.fillStyle = colors[1] ?? colors[0];
            ctx.beginPath(); ctx.arc(x, y, size * 0.45, 0, Math.PI * 2); ctx.fill();
            if (def.evolved) {
                // Evolved weapons burn gold around their own colour.
                ctx.globalAlpha = 0.35;
                ctx.fillStyle = '#ffd84a';
                ctx.beginPath(); ctx.arc(x, y, size * 0.7, 0, Math.PI * 2); ctx.fill();
            }
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = 1;
            if (img) {
                ctx.save();
                ctx.translate(x, y);
                // Projectile art points right (as the battle view draws it), so its angle is the
                // flight direction and the head leads. Blades spin.
                if (def.look === 'orb') {
                    // A round spirit: no heading to show, so it bobs and pulses as it drifts.
                    const t = this.lastNow / 140 + p.i;
                    ctx.translate(0, Math.sin(t) * 1.2);
                    ctx.scale(1 + 0.08 * Math.sin(t * 1.7), 1 + 0.08 * Math.sin(t * 1.7));
                } else ctx.rotate(p.boomerang ? p.spin : Math.atan2(p.vy, p.vx));
                ctx.drawImage(img, -size / 2, -size / 2, size, size);
                ctx.restore();
            } else {
                ctx.fillStyle = colors[0];
                ctx.beginPath(); ctx.arc(x, y, size * 0.25, 0, Math.PI * 2); ctx.fill();
            }
            if (Math.random() < 0.3) {
                this.fx.particles.burst({ x, y, z: 0 }, { layer: 'mote', count: 1, colors, speed: [0, 0.15], up: [0, 0.2], life: [0.2, 0.3], radius: 0.05, alpha: 0.7 });
            }
        }
    }

    // Enemy shots: arrows from archers, dark orbs from casters and bosses. Each is ringed twice,
    // black then bright red (SHOT_RINGS), so it stands out against any ground and any crowd.
    _drawShots(ctx, view, alpha) {
        const arrow = this.bank.shotArrow();
        // The ringed arrow is 4px wider than the 16px art: draw it so the arrow keeps its size.
        const as = arrow ? ENEMY_ARROW_SIZE * (arrow.width / 16) : 0;
        for (const s of this.world.pools.shots.items) {
            if (!s.alive) continue;
            const x = s.px + (s.x - s.px) * alpha, y = s.py + (s.y - s.py) * alpha;
            if (x < view.x0 || x > view.x1 || y < view.y0 || y > view.y1) continue;
            if (s.arrow && arrow) {
                ctx.save();
                ctx.translate(x, y);
                ctx.rotate(Math.atan2(s.vy, s.vx));     // art points right: head first
                ctx.drawImage(arrow, -as / 2, -as / 2, as, as);
                ctx.restore();
                continue;
            }
            const r = s.size;
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = 0.5;
            ctx.fillStyle = '#ff3a6a';
            ctx.beginPath(); ctx.arc(x, y, r * 1.6 + 2, 0, Math.PI * 2); ctx.fill();
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = 1;
            // Outer red ring, inner black ring, then the dark core with its glint.
            ctx.fillStyle = SHOT_RINGS[1];
            ctx.beginPath(); ctx.arc(x, y, r + 2, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = SHOT_RINGS[0];
            ctx.beginPath(); ctx.arc(x, y, r + 1, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#2a0a1a';
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#ff9ab0';
            ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.4, 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = 1;
    }

    // In CSS px.
    _drawStick(ctx, st) {
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(st.x0, st.y0, STICK_RADIUS, 0, Math.PI * 2); ctx.stroke();
        let dx = st.x - st.x0, dy = st.y - st.y0;
        const l = Math.hypot(dx, dy);
        if (l > STICK_RADIUS) { dx *= STICK_RADIUS / l; dy *= STICK_RADIUS / l; }
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(st.x0 + dx, st.y0 + dy, 18, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
    }
}
