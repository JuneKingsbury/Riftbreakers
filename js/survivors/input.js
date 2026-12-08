// Rift Horde controls: held keys (WASD / arrows) and a floating touch joystick, merged into
// one move vector (read() -> { x, y }, length 0..1). Both are always on, so a touch laptop or a
// phone with a keyboard works too.
//
// The joystick appears where a finger lands on the play area and steers by how far the finger
// moves from there (analog, with a small dead zone). Pointer events with capture, and no page
// scrolling or zooming while it's held.

const KEYS = {
    KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
    KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

/** Joystick reach, CSS px: a finger this far from where it landed is full speed. */
export const STICK_RADIUS = 52;
/** Below this share of the reach the stick reads as centered. */
export const STICK_DEAD = 0.12;

/** The move vector from held key codes: unit length on diagonals too. */
export function keyVector(held) {
    let x = 0, y = 0;
    for (const code of held) {
        const k = KEYS[code];
        if (k) { x += k[0]; y += k[1]; }
    }
    const l = Math.hypot(x, y);
    return l > 0 ? { x: x / l, y: y / l } : { x: 0, y: 0 };
}

/** The move vector for a finger at offset (dx, dy) px from where it landed. */
export function stickVector(dx, dy, radius = STICK_RADIUS, dead = STICK_DEAD) {
    const d = Math.hypot(dx, dy);
    if (d < radius * dead) return { x: 0, y: 0 };
    const mag = Math.min(1, (d - radius * dead) / (radius * (1 - dead)));
    return { x: dx / d * mag, y: dy / d * mag };
}

export class InputState {
    /**
     * @param {HTMLElement} surface  the play area (joystick touches land here)
     * @param {object} hooks  { onPause(), onPick(i), blocked() -> true while a menu has the keys }
     */
    constructor(surface, hooks = {}) {
        this.surface = surface;
        this.hooks = hooks;
        this.held = new Set();
        this.stick = null;          // { id, x0, y0, x, y } in CSS px, while a finger is down
        this._on = [];
        const on = (el, type, fn, opts) => { el.addEventListener(type, fn, opts); this._on.push([el, type, fn, opts]); };

        on(document, 'keydown', (e) => this._key(e, true));
        on(document, 'keyup', (e) => this._key(e, false));
        // Losing focus (alt-tab, a notification) pauses and lets go of every key, so the hero
        // doesn't keep running.
        on(window, 'blur', () => this._lost());
        on(document, 'visibilitychange', () => { if (document.hidden) this._lost(); });

        surface.style.touchAction = 'none';
        on(surface, 'pointerdown', (e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            if (this.stick || this.hooks.blocked?.()) return;
            const r = surface.getBoundingClientRect();
            const x = e.clientX - r.left, y = e.clientY - r.top;
            this.stick = { id: e.pointerId, x0: x, y0: y, x, y };
            surface.setPointerCapture?.(e.pointerId);
            e.preventDefault();
        });
        on(surface, 'pointermove', (e) => {
            if (!this.stick || e.pointerId !== this.stick.id) return;
            const r = surface.getBoundingClientRect();
            this.stick.x = e.clientX - r.left;
            this.stick.y = e.clientY - r.top;
            // Past the reach, the ring follows the finger, so turning around is instant.
            const dx = this.stick.x - this.stick.x0, dy = this.stick.y - this.stick.y0, d = Math.hypot(dx, dy);
            if (d > STICK_RADIUS * 1.4) {
                const k = (d - STICK_RADIUS * 1.4) / d;
                this.stick.x0 += dx * k; this.stick.y0 += dy * k;
            }
            e.preventDefault();
        });
        const up = (e) => { if (this.stick && e.pointerId === this.stick.id) this.stick = null; };
        on(surface, 'pointerup', up);
        on(surface, 'pointercancel', up);
        on(surface, 'lostpointercapture', up);
        on(surface, 'contextmenu', (e) => e.preventDefault());
        // iOS Safari: stop double-tap zoom and the rubber-band scroll while playing.
        on(surface, 'touchstart', (e) => e.preventDefault(), { passive: false });
        on(surface, 'touchmove', (e) => e.preventDefault(), { passive: false });
    }

    _key(e, down) {
        if (this.hooks.blocked?.()) { if (!down) this.held.delete(e.code); return; }
        if (KEYS[e.code]) {
            if (down) this.held.add(e.code); else this.held.delete(e.code);
            e.preventDefault();
            return;
        }
        if (!down || e.repeat) return;
        if (e.code === 'Escape' || e.code === 'KeyP') {
            this.hooks.onPause?.();
            e.preventDefault();
            // The pause menu that just opened listens for Esc too (to close): don't let this
            // same press reach it.
            e.stopImmediatePropagation();
        }
        else if (/^(Digit|Numpad)[1-3]$/.test(e.code)) this.hooks.onPick?.(Number(e.code.slice(-1)) - 1);
    }

    _lost() {
        this.held.clear();
        this.stick = null;
        this.hooks.onLostFocus?.();
    }

    /** Lets go of everything (e.g. when a menu opens). */
    release() {
        this.held.clear();
        this.stick = null;
    }

    /** The move vector: the joystick while a finger is down, else the keys. */
    read() {
        if (this.stick) return stickVector(this.stick.x - this.stick.x0, this.stick.y - this.stick.y0);
        return keyVector(this.held);
    }

    destroy() {
        for (const [el, type, fn, opts] of this._on) el.removeEventListener(type, fn, opts);
        this._on = [];
    }
}
