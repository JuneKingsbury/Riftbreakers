// Every image a Rift Horde stage draws, resolved once and kept: each enemy kind's sprite
// (and its white-flash copy), the hero's composite, effect sprites.
// The skin's own caches clear themselves when full, and a crowd of 400 must not rebuild
// sprites per frame, so the bank holds its own references.
//
// Sprites can still be loading when a stage opens: a lookup that finds nothing tries again
// on a later frame.
import { UnitSprites } from '../../tactical/unit-sprites.js';
import { outline, silhouette } from '../../systems/canvas-sprite.js';

const ELITE_RING = '#ffcc44';
const BOSS_RING = '#ff4444';

export class SpriteBank {
    constructor(skinManager) {
        this.skin = skinManager;
        this.units = new UnitSprites(skinManager);
        this.kinds = new Map();       // kind.id -> { img, sil } (null while loading)
        this.effects = new Map();
        this.hero = null;
    }

    /**
     * A sprite and its white flash. Sprites always face the way they're drawn (never mirrored).
     * Enemy art already has its black outline, so only elites and bosses get a ring (`ring`).
     */
    _variants(src, ring) {
        const img = ring ? outline(src, ring) : src;
        return { img, sil: silhouette(img) };
    }

    /**
     * The drawn variants for an enemy kind, or null while its art loads. A boss with art of its
     * own (kind.art, see data/waves.js BOSS_ART) changes look with each `phase` it reaches.
     */
    kind(kind, phase = 0) {
        const art = kind.art ? kind.art[Math.min(phase, kind.art.length - 1)] : null;
        const key = art ? kind.id + ':' + art : kind.id;
        let v = this.kinds.get(key);
        if (v) return v;
        const src = art ? this.skin?.getSprite('entities', art)
            : this.units.get({ team: 'enemy', name: kind.name, spriteKey: kind.spriteKey, tint: kind.tint });
        if (!src || !(src.naturalWidth || src.width)) return art ? this.kind({ ...kind, art: null }, 0) : null;
        const ring = kind.rank === 'boss' ? BOSS_RING : kind.rank === 'elite' ? ELITE_RING : null;
        v = this._variants(src, ring);
        this.kinds.set(key, v);
        return v;
    }

    /** A variant set's silhouette in `color` (frozen enemies, phantoms), cached on the set. */
    tintedSil(v, color) {
        v.tints ??= {};
        return v.tints[color] ??= silhouette(v.img, color);
    }

    /** The hero's composited look (already outlined by the skin), with its variants. */
    heroSprite(appearance) {
        if (this.hero) return this.hero;
        const src = this.units.get({ id: 'rift_horde_hero', appearance });
        if (!src || !(src.naturalWidth || src.width)) return null;
        this.hero = { img: src, sil: silhouette(src) };
        return this.hero;
    }

    /** An effects sprite ('effects' category), or null. */
    effect(key) {
        if (!key) return null;
        if (this.effects.has(key)) return this.effects.get(key);
        const img = this.skin?.getSprite('effects', key) ?? null;
        if (img && (img.naturalWidth || img.width)) this.effects.set(key, img);
        return img;
    }

    /** Any skin sprite by category and key. */
    sprite(category, key) {
        return this.skin?.getSprite(category, key) ?? null;
    }
}
