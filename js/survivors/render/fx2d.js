// Turns the sim's events (world.events) into what you see and hear: spark sprays on hits,
// debris on kills, lightning, aura pulses, damage numbers, screen shake and flashes, sounds,
// and the hero's attack motions. Colors and effect sprites come from the main game's presets
// (tactical/fx-presets.js) by each weapon's element, so a fire bolt here burns like Fire there.
import { Particles2D, FxSprites2D } from '../../systems/particles-2d.js';
import { stamp } from '../../systems/sprite-motion.js';
import { elementPalette, elementImpactSprite, PHYSICAL_SPARKS, DEATH_COLORS, BUFF_COLORS, HEAL_COLORS, POISON_COLORS } from '../../tactical/fx-presets.js';
import { WEAPONS } from '../data/weapons.js';
import { GEM_TIERS } from '../data/economy.js';
import { DamageNumbers } from './text-fx.js';
import { Sound } from '../../audio/sound.js';

const FIRE_SOUND = { cast: 'spell_cast', shot: 'arrow_fire' };
const BURN_COLORS = ['#ffe27a', '#ff9a2e', '#ff4a1e'];

export class Fx2D {
    constructor(bank) {
        this.bank = bank;
        this.particles = new Particles2D({ unit: 16 });
        this.sprites = new FxSprites2D((k) => bank.effect(k), { unit: 16 });
        this.numbers = new DamageNumbers();
        this.bolts = [];          // lightning polylines { pts, born }
        this.rings = [];          // aura pulses and novas { r, born, colors, x?, y?, grow? }
        this.arcs = [];           // blade sweeps { x, y, dir, r, angle, born, colors }
        this.onBoss = null;       // (event) -> shows the boss card
        this.onEvolve = null;     // (event) -> shows the evolution card
        this.shake = 0;           // world px, decays
        this.flash = 0;           // red screen flash 0..1
        this.banners = [];        // { text, sub, born, ms, color }
        this.killsThisFrame = 0;
        this.motionFor = null;    // (enemy) -> its sprite-motion state, for elites and bosses
    }

    _colors(slot, world) {
        const id = world.hero.weapons[slot]?.id;
        return elementPalette(WEAPONS[id]?.element) ?? PHYSICAL_SPARKS;
    }

    /** Plays and clears every queued event. `heroMotion`: the hero's sprite-motion state. */
    consume(world, now, heroMotion) {
        const evs = world.events;
        if (!evs?.length) return;
        this.killsThisFrame = 0;
        for (const ev of evs) this._play(ev, world, now, heroMotion);
        evs.length = 0;
    }

    _play(ev, world, now, heroMotion) {
        const P = this.particles;
        switch (ev.type) {
            case 'hit': {
                const colors = this._colors(ev.slot, world);
                const h = world.hero;
                const dx = ev.x - h.x, dy = ev.y - h.y, d = Math.hypot(dx, dy) || 1;
                P.burst({ x: ev.x, y: ev.y, z: 6 }, { layer: 'spark', count: ev.crit ? 6 : 3, colors,
                    dir: { x: dx / d, y: dy / d }, spread: 0.7, speed: [1.2, 2.6], up: [0.4, 1.2], gravity: 4, life: [0.18, 0.32] });
                if (ev.crit) {
                    const el = WEAPONS[world.hero.weapons[ev.slot]?.id]?.element;
                    this.sprites.add(elementImpactSprite(el, 'cast'), { x: ev.x, y: ev.y, z: 8 }, { ms: 260, size: 0.8, grow: 0.3, popIn: 60, fadeFrom: 0.4 });
                    Sound.playSfx('hit_crit');
                } else Sound.playSfx('hit_enemy');
                // Chip damage (aura ticks, drains) adds up out of sight; numbers are for real hits.
                if (ev.dmg >= 2 || ev.crit) this.numbers.add(ev.x, ev.y, ev.dmg, ev.crit ? 'crit' : 'hit', ev.e?.uid, now);
                break;
            }
            case 'burn':
                P.burst({ x: ev.x, y: ev.y, z: 8 }, { layer: 'mote', count: 2, colors: BURN_COLORS, speed: [0, 0.3], up: [0.8, 1.4], gravity: -0.5, life: [0.3, 0.5], radius: 0.25 });
                if (ev.dmg >= 3) this.numbers.add(ev.x, ev.y, ev.dmg, 'burn', ev.e?.uid, now);
                break;
            case 'poison':
                P.burst({ x: ev.x, y: ev.y, z: 6 }, { layer: 'mote', count: 1, colors: POISON_COLORS, speed: [0, 0.2], up: [0.5, 0.9], gravity: -0.3, life: [0.3, 0.5], radius: 0.25 });
                if (ev.dmg >= 3) this.numbers.add(ev.x, ev.y, ev.dmg, 'poison', ev.e?.uid, now);
                break;
            case 'zoneLand': {
                const def = WEAPONS[world.hero.weapons[ev.slot]?.id];
                const colors = def?.color ? [def.color, '#ffffff'] : this._colors(ev.slot, world);
                if (def?.base.once) {
                    // A strike from above: the sprite slams down, light bursts out.
                    this.sprites.add(def.sprite ?? 'smite', { x: ev.x, y: ev.y, z: 10 }, { ms: 380, size: ev.r / 16 * 2.2, grow: 0.4, popIn: 60, fadeFrom: 0.35 });
                    this.shake = Math.max(this.shake, 1.5);
                }
                P.burst({ x: ev.x, y: ev.y, z: 2 }, { layer: def?.base.once ? 'glow' : 'spark', count: 10, colors,
                    speed: [ev.r / 16 * 1.2, ev.r / 16 * 2.2], up: [0.4, 1.2], gravity: 3, life: [0.25, 0.45] });
                if (def === WEAPONS.acid_flask) Sound.playSfx('spell_affliction');
                break;
            }
            case 'nova': {
                const colors = this._colors(ev.slot, world);
                this.rings.push({ r: ev.r, born: now, colors, x: ev.x, y: ev.y, grow: true });
                const el = WEAPONS[world.hero.weapons[ev.slot]?.id]?.element;
                P.burst({ x: ev.x, y: ev.y, z: 2 }, { layer: el === 'earth' ? 'debris' : 'mote', count: 18, colors,
                    speed: [ev.r / 16 * 1.6, ev.r / 16 * 2.4], up: [0.6, 1.6], gravity: el === 'earth' ? 8 : 1, floor: el === 'earth' ? 0 : null, life: [0.3, 0.55], drag: 0.95 });
                this.shake = Math.max(this.shake, el === 'earth' ? 3 : 1.5);
                Sound.playSfx(el === 'earth' ? 'terraform' : 'spell_cast');
                break;
            }
            case 'arc':
                this.arcs.push({ x: ev.x, y: ev.y, dir: ev.dir, r: ev.r, angle: ev.angle, born: now, colors: this._colors(ev.slot, world) });
                break;
            case 'hazard':
                P.burst({ x: ev.x, y: ev.y, z: 2 }, { layer: 'debris', count: 12, colors: ['#ff8a6a', '#c33', '#5a1a1a'], speed: [1, 2.2], up: [1, 2], gravity: 8, floor: 0, life: [0.3, 0.5], radius: 0.3 });
                P.burst({ x: ev.x, y: ev.y, z: 4 }, { layer: 'glow', count: 6, colors: ['#ffb08a', '#ff4a2a'], speed: [0.3, 0.8], up: [0.3, 0.8], life: [0.25, 0.4], radius: 0.4 });
                this.shake = Math.max(this.shake, 2);
                break;
            case 'bossWind':
                Sound.playSfx('spell_cast', { semitones: -7 });
                break;
            case 'bossAttack':
                if (ev.kind === 'burst') Sound.playSfx('spell_affliction');
                break;
            case 'coin':
                P.burst({ x: ev.x, y: ev.y, z: 4 }, { layer: 'spark', count: 4, colors: ['#fff6c0', '#ffd84a'], speed: [0.4, 0.9], up: [0.6, 1.2], gravity: 4, life: [0.2, 0.35] });
                Sound.playSfx('loot');
                break;
            case 'potion':
                P.burst({ x: world.hero.x, y: world.hero.y, z: 8 }, { layer: 'mote', count: 12, colors: HEAL_COLORS, speed: [0.2, 0.6], up: [0.8, 1.4], gravity: -0.5, life: [0.5, 0.8], radius: 0.4 });
                this.sprites.add('spell_heal', { x: world.hero.x, y: world.hero.y, z: 16 }, { ms: 600, size: 0.9, rise: 0.6, popIn: 100 });
                Sound.playSfx('spell_heal');
                break;
            case 'kill': {
                this.killsThisFrame++;
                const big = ev.rank !== 'normal';
                // Mass kills: only every few get the full puff, so a wipe doesn't flood the pools.
                if (big || this.killsThisFrame <= 12) {
                    P.burst({ x: ev.x, y: ev.y, z: 4 }, { layer: 'debris', count: big ? 18 : 6, colors: DEATH_COLORS,
                        speed: [0.6, big ? 2.6 : 1.6], up: [0.8, 2.0], gravity: 7, floor: 0, life: [0.4, 0.7], radius: 0.2 });
                    P.burst({ x: ev.x, y: ev.y, z: 6 }, { layer: 'cloud', count: big ? 6 : 2, colors: ['#d8d8e0', '#9a9aa8'],
                        speed: [0.1, 0.4], up: [0.2, 0.5], life: [0.35, 0.55], radius: 0.25, alpha: 0.5 });
                }
                if (big) {
                    this.sprites.add('death', { x: ev.x, y: ev.y, z: 10 }, { ms: 700, size: 0.9, rise: 0.8, fadeFrom: 0.5, popIn: 100 });
                    this.shake = Math.max(this.shake, ev.rank === 'boss' ? 10 : 4);
                }
                Sound.playSfx('enemy_down');
                break;
            }
            case 'pop':
                P.burst({ x: ev.x, y: ev.y, z: 6 }, { layer: 'spark', count: 3, colors: this._colors(ev.slot, world), speed: [0.4, 1.2], life: [0.15, 0.25] });
                break;
            case 'fire': {
                const def = WEAPONS[ev.id];
                if (def?.motion && heroMotion) stamp(heroMotion, def.motion === 'cast' ? 'cast' : 'attack', now);
                if (def?.behaviour === 'orbit') Sound.playSfx('spell_shield');
                else if (FIRE_SOUND[def?.motion]) Sound.playSfx(FIRE_SOUND[def.motion]);
                break;
            }
            case 'chain': {
                this.bolts.push({ pts: ev.pts, born: now });
                for (const p of ev.pts.slice(1)) {
                    P.burst({ x: p.x, y: p.y, z: 8 }, { layer: 'spark', count: 4, colors: elementPalette('thunder'), speed: [1, 2.4], up: [0.5, 1.5], gravity: 3, life: [0.15, 0.3] });
                }
                Sound.playSfx('thunder');
                break;
            }
            case 'aura': {
                const colors = this._colors(ev.slot, world);
                this.rings.push({ r: ev.r, born: now, colors });
                if (ev.hits) {
                    const h = world.hero;
                    P.burst({ x: h.x, y: h.y, z: 2 }, { layer: 'mote', count: 6, colors, speed: [ev.r / 16 * 1.2, ev.r / 16 * 1.6], up: [0.1, 0.3], life: [0.4, 0.6], radius: 0.2, drag: 0.94, alpha: 0.7 });
                }
                break;
            }
            case 'heroHit': {
                this.shake = Math.max(this.shake, 3);
                this.flash = 0.35;
                if (heroMotion) stamp(heroMotion, 'recoil', now);
                this.numbers.add(ev.x, ev.y - 6, ev.dmg, 'hurt', null, now);
                P.burst({ x: ev.x, y: ev.y, z: 8 }, { layer: 'spark', count: 6, colors: ['#ffffff', '#ff8a8a', '#ff4040'], speed: [1, 2], up: [0.6, 1.4], gravity: 4, life: [0.2, 0.35] });
                Sound.playSfx('hit_party');
                break;
            }
            case 'gem':
                P.burst({ x: ev.x, y: ev.y, z: 4 }, { layer: 'mote', count: 1, colors: GEM_TIERS[ev.tier]?.color ?? '#6cf', speed: [0, 0.2], up: [0.6, 1], life: [0.25, 0.35] });
                break;
            case 'levelup': {
                const h = world.hero;
                P.burst({ x: h.x, y: h.y, z: 10 }, { layer: 'glow', count: 16, colors: BUFF_COLORS, speed: [0.8, 1.8], up: [0.6, 1.6], gravity: 1, life: [0.5, 0.8] });
                this.sprites.add('spell_buff', { x: h.x, y: h.y, z: 18 }, { ms: 700, size: 1, rise: 0.8, popIn: 120 });
                Sound.playSfx('level_up');
                break;
            }
            case 'pick':
                Sound.playSfx(ev.choice?.isNew ? 'skill_learned' : 'equip');
                break;
            case 'chest':
                P.burst({ x: ev.x, y: ev.y, z: 6 }, { layer: 'glow', count: 14, colors: ['#fff6c0', '#ffd84a', '#ffaa33'], speed: [0.8, 2], up: [1, 2], gravity: 3, life: [0.5, 0.8] });
                Sound.playSfx('loot');
                break;
            case 'spawn':
                if (ev.rank === 'elite') this.banner(`${ev.name}`, 'An elite approaches', '#ffcc44', now);
                break;
            case 'swarm':
                this.banner(`${ev.name} swarm!`, null, '#ff9a6a', now);
                Sound.playSfx('battle_alert');
                break;
            case 'boss':
                this.onBoss?.(ev);
                this.shake = Math.max(this.shake, 6);
                Sound.playSfx('battle_alert');
                break;
            case 'bossPhase':
                this.banner(ev.name, ev.say, '#ff8a5a', now, 3200);
                this.shake = Math.max(this.shake, 6);
                { const m = ev.e && this.motionFor?.(ev.e); if (m) stamp(m, 'enrage', now); }
                Sound.playSfx('summon');
                break;
            case 'evolve': {
                const h = world.hero;
                P.burst({ x: h.x, y: h.y, z: 10 }, { layer: 'glow', count: 30, colors: ['#fff6c0', '#ffd84a', '#ffaa33'], speed: [1, 2.6], up: [0.8, 2], gravity: 1.5, life: [0.6, 1] });
                this.rings.push({ r: 70, born: now, colors: ['#fff6c0', '#ffd84a'], x: h.x, y: h.y, grow: true });
                this.shake = Math.max(this.shake, 4);
                this.onEvolve?.(ev);
                Sound.playSfx('promote');
                break;
            }
            case 'revive':
                P.burst({ x: ev.x, y: ev.y, z: 8 }, { layer: 'glow', count: 30, colors: HEAL_COLORS, speed: [1.2, 3], up: [0.6, 1.6], gravity: 1, life: [0.5, 0.9] });
                this.rings.push({ r: ev.r, born: now, colors: ['#ffffff', '#66ff88'], x: ev.x, y: ev.y, grow: true });
                this.sprites.add('spell_heal', { x: ev.x, y: ev.y, z: 20 }, { ms: 900, size: 1.4, rise: 1, popIn: 120 });
                this.banner('Second Wind!', 'You rise again', '#7f7', now, 2200);
                this.shake = Math.max(this.shake, 8);
                Sound.playSfx('spell_revive');
                break;
            case 'bossDash':
                this.shake = Math.max(this.shake, 2);
                break;
        }
    }

    banner(text, sub, color, now, ms = 2000) {
        this.banners = this.banners.filter(b => now - b.born < b.ms);
        if (this.banners.length >= 3) this.banners.shift();
        this.banners.push({ text, sub, color, born: now, ms });
    }

    update(dtMs) {
        this.particles.update(dtMs / 1000);
        this.sprites.update(dtMs);
        this.shake *= Math.exp(-dtMs / 90);
        if (this.shake < 0.2) this.shake = 0;
        this.flash = Math.max(0, this.flash - dtMs / 300);
    }

    /** Lightning and aura rings, drawn in world space under the particles. */
    drawWorld(ctx, now, hero) {
        this.rings = this.rings.filter(r => now - r.born < 350);
        for (const r of this.rings) {
            const t = (now - r.born) / 350;
            ctx.globalAlpha = (r.grow ? 0.8 : 0.45) * (1 - t);
            ctx.strokeStyle = r.colors[1] ?? r.colors[0];
            ctx.lineWidth = r.grow ? 3 * (1 - t) + 1 : 2;
            ctx.beginPath();
            // Novas ring out from where they burst; aura pulses follow the hero.
            const rad = r.grow ? r.r * (0.3 + 0.7 * Math.sqrt(t)) : r.r * (0.85 + 0.15 * t);
            ctx.arc(r.x ?? hero.x, r.y ?? hero.y, rad, 0, Math.PI * 2);
            ctx.stroke();
        }
        this.arcs = this.arcs.filter(a => now - a.born < 200);
        for (const a of this.arcs) {
            // A crescent sweeping across the arc, fading as it goes.
            const t = (now - a.born) / 200;
            const from = a.dir - a.angle / 2, sweep = a.angle * Math.min(1, t * 1.6);
            ctx.globalAlpha = 0.55 * (1 - t);
            ctx.fillStyle = a.colors[0];
            ctx.beginPath();
            ctx.arc(a.x, a.y - 6, a.r, from, from + sweep);
            ctx.arc(a.x, a.y - 6, a.r * 0.62, from + sweep, from, true);
            ctx.closePath();
            ctx.fill();
            ctx.globalAlpha = 0.9 * (1 - t);
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(a.x, a.y - 6, a.r, from, from + sweep);
            ctx.stroke();
        }
        this.bolts = this.bolts.filter(b => now - b.born < 180);
        for (const b of this.bolts) {
            const t = (now - b.born) / 180;
            for (const [w, color, a] of [[4, '#9ad8ff', 0.5], [1.5, '#ffffcc', 1]]) {
                ctx.globalAlpha = a * (1 - t);
                ctx.strokeStyle = color;
                ctx.lineWidth = w;
                ctx.beginPath();
                b.pts.forEach((p, i) => {
                    // Jagged: each leg kinks once, sideways.
                    if (i === 0) { ctx.moveTo(p.x, p.y); return; }
                    const q = b.pts[i - 1];
                    const mx = (p.x + q.x) / 2 + ((i * 37) % 11 - 5), my = (p.y + q.y) / 2 + ((i * 53) % 11 - 5);
                    ctx.lineTo(mx, my);
                    ctx.lineTo(p.x, p.y);
                });
                ctx.stroke();
            }
        }
        ctx.globalAlpha = 1;
    }

    clear() {
        this.particles.clear();
        this.sprites.clear();
        this.numbers.clear();
        this.bolts.length = 0;
        this.rings.length = 0;
        this.arcs.length = 0;
        this.banners.length = 0;
    }
}

