// Procedural motion for single-frame sprites in a 2D canvas view: attack swings, hit recoil,
// dodges, deaths, walk sway and breathing. Every sprite in the skin is one frame, so this is
// all the animation there is.
//
// Ported from Riftrunners' js/anim.js `compose` (itself from Rifthold's ui-arcane.js
// `_composeEntityAnim`). The reaction timings match the 3D battle view (battle-view3d.js:
// RECOIL_MS, DODGE_MS, FLASH_MS, TOPPLE_MS), so a hit reads the same in every view.
// Pure math: no DOM, no canvas. A view draws the result with drawComposed (canvas-sprite.js).

/** Tuning, in sprite pixels (16 px to a body) and ms. */
export const MOTION = {
    breathePeriodMs: 3200, breathePx: 0.7,
    walkSwayRad: 0.09, walkCyclePx: 14,          // sprite px travelled per sway cycle
    footstepBobPx: 0.8, travelLeanRad: 0.06,
    idleShiftPeriodMs: 2600, idleShiftRad: 0.02,
    attackMs: 320, attackSwingRad: 0.35, attackStabPx: 3.5,
    critSwingRad: 0.6, critPunch: 0.15,
    recoilMs: 260, recoilPx: 2,
    deathMs: 450, deathRad: 1.35,
    dodgeMs: 240, dodgePx: 3,
    castMs: 360, castPx: 1.5,
    enrageMs: 520, enragePx: 2.5, enrageScale: 0.2,
    blockMs: 300, blockPx: 1.5, blockScale: 0.12,
    flashMs: 200,
    lowHp: 0.3, lowHpBreath: 2.2,
    priority: { death: 100, enrage: 60, crit: 50, attack: 40, cast: 40, dodge: 30, block: 25, recoil: 20 },
};

const SHOTS = ['enrage', 'crit', 'attack', 'cast', 'dodge', 'block', 'recoil'];
const DEFAULT_MS = { enrage: MOTION.enrageMs, crit: MOTION.attackMs, attack: MOTION.attackMs, cast: MOTION.castMs,
    dodge: MOTION.dodgeMs, block: MOTION.blockMs, recoil: MOTION.recoilMs };

/**
 * A fresh motion state. `kind` picks the attack motion: 'Swing' (default), 'Stab' or
 * 'DrawAndShoot'. `seed` staggers idle motion so a crowd doesn't move in step.
 */
export function motionState(kind = 'Swing', seed = 0) {
    return { shots: {}, kind, seed: seed >>> 0, hp: 1, maxHp: 1, deathStart: null, flashStart: null };
}

/** Starts a one-shot (attack, recoil, dodge ...) at `now`; `dur` defaults to its MOTION time. */
export function stamp(st, name, now, dur = DEFAULT_MS[name] ?? 300) {
    st.shots[name] = { start: now, dur };
    if (name === 'recoil' || name === 'crit') st.flashStart = now;
}

/** Progress 0..1 of a one-shot, or null when it isn't playing (finished ones are dropped). */
export function shotT(st, name, now) {
    const s = st.shots[name];
    if (!s) return null;
    const t = (now - s.start) / s.dur;
    if (t >= 1) { delete st.shots[name]; return null; }
    return t >= 0 ? t : null;
}

/** How strongly the white hit flash shows (0..1), fading over MOTION.flashMs. */
export function flashAmount(st, now) {
    if (st.flashStart == null) return 0;
    const t = (now - st.flashStart) / MOTION.flashMs;
    if (t >= 1 || t < 0) { if (t >= 1) st.flashStart = null; return 0; }
    return 0.75 * (1 - t);
}

/**
 * This frame's transform about the sprite's feet: { rot, dx, dy, sx, sy, alpha, grow },
 * offsets in sprite px.
 *   opts.now     ms
 *   opts.facing  +1 facing right, -1 left (the side attacks lunge toward)
 *   opts.speed   0..1 walk intensity
 *   opts.phase   walk sway phase (radians), e.g. distance / walkCyclePx * 2π
 *   opts.keepBody  true: a dead unit fades only to 55% (a fallen hero stays visible)
 */
export function compose(st, opts) {
    const now = opts.now, f = opts.facing || 1, seed = st.seed || 0;
    const out = { rot: 0, dx: 0, dy: 0, sx: 1, sy: 1, alpha: 1, grow: 0 };
    const P = MOTION.priority;
    const alive = !(st.hp <= 0);
    let best = null;
    const consider = (name, t, pr) => { if (t != null && (!best || pr >= best.pr)) best = { name, t, pr }; };
    if (!alive) {
        if (st.deathStart == null) st.deathStart = now;
        const dt = (now - st.deathStart) / MOTION.deathMs;
        consider('death', dt < 0 ? 0 : Math.min(dt, 0.999), P.death);
    } else {
        st.deathStart = null;
        for (const n of SHOTS) consider(n, shotT(st, n, now), P[n]);
    }

    if (best) {
        const t = best.t, arc = Math.sin(t * Math.PI);
        switch (best.name) {
            case 'death':
                out.rot += MOTION.deathRad * f * (1 - (1 - t) * (1 - t));
                out.alpha *= opts.keepBody ? Math.max(0.55, 1 - t) : Math.max(0, 1 - t);
                break;
            case 'enrage':
                out.dy -= Math.abs(Math.sin(t * Math.PI * 2)) * MOTION.enragePx;
                out.sx *= 1 + MOTION.enrageScale * arc; out.sy *= 1 + MOTION.enrageScale * arc;
                break;
            case 'crit':
            case 'attack': {
                const crit = best.name === 'crit';
                if (st.kind === 'DrawAndShoot') {
                    const draw = t < 0.5 ? t / 0.5 : 1 - (t - 0.5) / 0.5;
                    out.dx += (t < 0.45 ? -draw * MOTION.recoilPx : arc * MOTION.recoilPx * 1.5) * f;
                } else if (st.kind === 'Stab') {
                    out.dx += arc * MOTION.attackStabPx * (crit ? 1.3 : 1) * f; out.rot += 0.08 * f * arc;
                } else {
                    out.rot += (crit ? MOTION.critSwingRad : MOTION.attackSwingRad) * f * arc;
                }
                if (crit) { out.sx *= 1 + MOTION.critPunch * arc; out.sy *= 1 + MOTION.critPunch * arc; }
                break;
            }
            case 'cast':
                out.dx -= MOTION.castPx * f * arc; out.rot -= 0.08 * f * arc;
                out.sx *= 1 + 0.1 * arc; out.sy *= 1 + 0.1 * arc;
                break;
            case 'dodge':
                out.dy -= MOTION.dodgePx * arc; out.dx -= MOTION.recoilPx * 0.5 * f * arc;
                break;
            case 'block':
                out.dx += MOTION.blockPx * f * arc;
                out.sy *= 1 - MOTION.blockScale * arc; out.sx *= 1 + MOTION.blockScale * 0.5 * arc;
                break;
            case 'recoil':
                out.dx -= MOTION.recoilPx * f * arc; out.rot -= 0.08 * f * arc;
                out.sy *= 1 - 0.12 * arc; out.sx *= 1 + 0.08 * arc;     // a little squash on impact
                break;
        }
    } else {
        const sp = opts.speed || 0;
        const off = (seed % 1000) / 1000 * 6.28;
        if (sp > 0.01) {
            const dir = (seed & 1) ? -1 : 1;
            const ph = (opts.phase || 0) + off;
            out.rot += Math.sin(ph) * MOTION.walkSwayRad * dir * sp;
            out.dy -= Math.abs(Math.sin(ph)) * MOTION.footstepBobPx * sp;
            out.rot += MOTION.travelLeanRad * f * sp;
        } else {
            out.rot += Math.sin((now / MOTION.idleShiftPeriodMs) * Math.PI * 2 + off) * MOTION.idleShiftRad;
        }
    }
    if (alive) {
        let mult = 1;
        const frac = st.maxHp > 0 ? st.hp / st.maxHp : 1;
        if (frac < MOTION.lowHp) mult = 1 + (MOTION.lowHpBreath - 1) * (1 - frac / MOTION.lowHp);
        const period = MOTION.breathePeriodMs * (mult > 1 ? 1.3 : 1);
        const ph = (now / period) * Math.PI * 2 + (seed % 1000) / 1000 * 6.28;
        out.grow = (0.5 - 0.5 * Math.cos(ph)) * MOTION.breathePx * mult;
    }
    return out;
}

/**
 * The cheap crowd version: a walk bob and a squash on hit, for the hundreds of enemies a
 * survivors stage puts on screen. Writes into `out` (reused, no allocation).
 *   dist     distance walked, sprite px    hitAge  ms since last hit (Infinity: none)
 */
export function crowdMotion(out, dist, hitAge, seed) {
    const ph = dist / MOTION.walkCyclePx * Math.PI * 2 + (seed % 1000) / 159;
    out.rot = Math.sin(ph) * MOTION.walkSwayRad * 0.8;
    out.dy = -Math.abs(Math.sin(ph)) * MOTION.footstepBobPx;
    out.dx = 0;
    out.sx = 1; out.sy = 1; out.alpha = 1; out.grow = 0;
    if (hitAge < MOTION.recoilMs) {
        const arc = Math.sin(hitAge / MOTION.recoilMs * Math.PI);
        out.sy = 1 - 0.18 * arc; out.sx = 1 + 0.12 * arc;
    }
    return out;
}
