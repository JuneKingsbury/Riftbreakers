// The endless ground of a Rift Horde stage, in the realm's look: each tile picks its material
// the way the battle maps do (tile-render.js lookType, a per-tile hash over the realm's weighted
// mix), with the material's skin texture and a scatter of its grass tufts. The ground is baked
// into 512 px chunks on first sight and kept in a small most-recently-used cache.
import { TILE_RENDER, lookType, tileSprite } from '../../tactical/tile-render.js';

const TILE = 16;
const CHUNK_TILES = 32;
const CHUNK = TILE * CHUNK_TILES;
const MAX_CHUNKS = 16;

function hash2(x, y) {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The ground material a realm's look starts from: its first open-ground block, else grass. */
export function baseMaterial(look) {
    for (const k of Object.keys(look?.blocks ?? {})) {
        const r = TILE_RENDER[k];
        if (r && !r.liquid && k !== 'wall' && !/wall/.test(k)) return k;
    }
    return 'grass';
}

export class Ground {
    constructor(skinManager, look) {
        this.skin = skinManager;
        this.look = look;
        this.base = baseMaterial(look);
        this.chunks = new Map();     // "cx,cy" -> canvas (Map order = least recently used first)
        this.bg = look?.mapBg ?? '#1d2a33';
    }

    _bake(cx, cy) {
        const c = document.createElement('canvas');
        c.width = c.height = CHUNK;
        const g = c.getContext('2d');
        g.imageSmoothingEnabled = false;
        let missing = false;
        for (let ty = 0; ty < CHUNK_TILES; ty++) {
            for (let tx = 0; tx < CHUNK_TILES; tx++) {
                const wx = cx * CHUNK_TILES + tx, wy = cy * CHUNK_TILES + ty;
                const type = lookType(this.look, this.base, wx, wy, 0);
                const r = TILE_RENDER[type] ?? TILE_RENDER.grass;
                const tex = r.tex ? tileSprite(this.skin, r.tex) : null;
                if (tex) g.drawImage(tex, tx * TILE, ty * TILE, TILE, TILE);
                else { if (r.tex) missing = true; g.fillStyle = r.color; g.fillRect(tx * TILE, ty * TILE, TILE, TILE); }
                if (r.tint) {
                    g.globalCompositeOperation = 'multiply';
                    g.fillStyle = r.tint;
                    g.fillRect(tx * TILE, ty * TILE, TILE, TILE);
                    g.globalCompositeOperation = 'source-over';
                }
                // Tufts on about one tile in six, nudged off the grid.
                if (r.fx?.kind === 'tuft' && hash2(wx, wy) < 0.16) {
                    const tuft = tileSprite(this.skin, r.fx.tex);
                    if (tuft) {
                        const ox = Math.floor(hash2(wy, wx) * 8) - 4, oy = Math.floor(hash2(wx + 7, wy) * 8) - 4;
                        g.drawImage(tuft, tx * TILE + ox, ty * TILE + oy, TILE, TILE);
                    }
                }
            }
        }
        return missing ? { c, retry: true } : { c, retry: false };
    }

    _chunk(cx, cy) {
        const key = cx + ',' + cy;
        let ch = this.chunks.get(key);
        if (ch) {
            this.chunks.delete(key);
            this.chunks.set(key, ch);
            if (!ch.retry) return ch.c;
        }
        ch = this._bake(cx, cy);
        this.chunks.set(key, ch);
        while (this.chunks.size > MAX_CHUNKS) this.chunks.delete(this.chunks.keys().next().value);
        return ch.c;
    }

    /** Draws the ground under the world rectangle [x0, x1] x [y0, y1] (ctx in world px). */
    draw(ctx, x0, y0, x1, y1) {
        const c0 = Math.floor(x0 / CHUNK), c1 = Math.floor(x1 / CHUNK);
        const r0 = Math.floor(y0 / CHUNK), r1 = Math.floor(y1 / CHUNK);
        for (let cy = r0; cy <= r1; cy++) {
            for (let cx = c0; cx <= c1; cx++) {
                ctx.drawImage(this._chunk(cx, cy), cx * CHUNK, cy * CHUNK);
            }
        }
    }
}
