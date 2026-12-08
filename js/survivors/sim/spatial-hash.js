// A uniform grid over the open plane, for "who is near here" questions about hundreds of
// enemies (weapon hits, hero contact, crowd separation). Rebuilt from scratch every tick:
// cells hash into a fixed bucket table, entries chain through typed arrays, nothing allocates.
// Idea from Rifthold's world/spatial.js, rebuilt for a per-tick rebuild.
//
// Two cells can share a bucket, so a query may meet an entry twice or meet entries outside
// its circle; query() de-duplicates and callers check the real distance.

const BUCKETS = 4096;          // power of two
const MASK = BUCKETS - 1;

export class SpatialHash {
    /** @param {number} capacity most entries   @param {number} cell cell size, world px */
    constructor(capacity, cell = 32) {
        this.cell = cell;
        this.head = new Int32Array(BUCKETS).fill(-1);
        this.next = new Int32Array(capacity);
        this.ids = new Int32Array(capacity);
        this.xs = new Float32Array(capacity);
        this.ys = new Float32Array(capacity);
        this.n = 0;
        this.seen = new Int32Array(capacity);   // query stamps, by entry id
        this.stamp = 0;
    }

    clear() {
        this.head.fill(-1);
        this.n = 0;
    }

    _bucket(cx, cy) {
        return (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663)) & MASK;
    }

    /** Adds entry `id` (0 <= id < capacity) at (x, y). */
    insert(id, x, y) {
        const i = this.n++;
        const b = this._bucket(Math.floor(x / this.cell), Math.floor(y / this.cell));
        this.ids[i] = id; this.xs[i] = x; this.ys[i] = y;
        this.next[i] = this.head[b];
        this.head[b] = i;
    }

    /**
     * Writes the ids of entries that may lie within `r` of (x, y) into `out` (an Int32Array);
     * returns how many. Each id appears once.
     */
    query(x, y, r, out) {
        const c = this.cell;
        const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c);
        const y0 = Math.floor((y - r) / c), y1 = Math.floor((y + r) / c);
        const stamp = ++this.stamp;
        if (stamp > 0x3fffffff) { this.seen.fill(0); this.stamp = 1; }
        const r2 = (r + c) * (r + c);
        let n = 0;
        for (let cy = y0; cy <= y1; cy++) {
            for (let cx = x0; cx <= x1; cx++) {
                for (let i = this.head[this._bucket(cx, cy)]; i !== -1; i = this.next[i]) {
                    const id = this.ids[i];
                    if (this.seen[id] === this.stamp) continue;
                    const dx = this.xs[i] - x, dy = this.ys[i] - y;
                    if (dx * dx + dy * dy > r2) continue;      // another cell sharing the bucket
                    this.seen[id] = this.stamp;
                    if (n < out.length) out[n++] = id;
                }
            }
        }
        return n;
    }
}
