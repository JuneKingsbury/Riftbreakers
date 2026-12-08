// The boss title card: a band slides in across the screen with the boss's sprite, its name and
// how many phases it has, holds a moment, and slides out (after Riftrunners' bossIntro card).
import { esc } from '../../run/ui-kit.js';

const HOLD_MS = 2400;

export class BossCard {
    constructor(root) {
        this.root = root;
        this.el = null;
        this._t = null;
    }

    /** @param {object} o { name, sub, sprite (an image or canvas, or null) } */
    show({ name, sub, sprite }) {
        this.hide();
        const el = document.createElement('div');
        el.style.cssText = `position:absolute;left:0;right:0;top:34%;height:76px;display:flex;align-items:center;justify-content:center;gap:14px;
            pointer-events:none;background:linear-gradient(90deg,rgba(40,0,0,0) 0%,rgba(40,4,8,0.88) 18%,rgba(40,4,8,0.88) 82%,rgba(40,0,0,0) 100%);
            border-top:1px solid rgba(255,90,90,0.5);border-bottom:1px solid rgba(255,90,90,0.5);
            transform:translateX(-110%);transition:transform 420ms cubic-bezier(.2,.8,.3,1);`;
        el.innerHTML = `<canvas width="16" height="16" style="width:56px;height:56px;image-rendering:pixelated;"></canvas>
            <div><div style="font-size:22px;font-weight:bold;color:#ff6a5a;text-shadow:0 2px 4px #000;">${esc(name)}</div>
            <div style="font-size:12px;color:#dbb;text-shadow:0 1px 3px #000;">${esc(sub ?? '')}</div></div>`;
        if (sprite) {
            const c = el.querySelector('canvas');
            c.width = sprite.width || sprite.naturalWidth || 16;
            c.height = sprite.height || sprite.naturalHeight || 16;
            const g = c.getContext('2d');
            g.imageSmoothingEnabled = false;
            g.drawImage(sprite, 0, 0);
        }
        this.root.appendChild(el);
        this.el = el;
        requestAnimationFrame(() => requestAnimationFrame(() => { if (this.el === el) el.style.transform = 'translateX(0)'; }));
        this._t = setTimeout(() => {
            if (this.el !== el) return;
            el.style.transform = 'translateX(110%)';
            this._t = setTimeout(() => this.hide(), 450);
        }, HOLD_MS);
    }

    hide() {
        clearTimeout(this._t);
        this.el?.remove();
        this.el = null;
    }
}
