// Arena unit portraits for the shop and panels: a hero's composited look or a creature's
// entity sprite, scaled up crisply.
import { heroAppearance } from './data/units.js';

export function unitImage(def, skinManager) {
    if (!def || !skinManager) return null;
    const a = heroAppearance(def);
    if (a) {
        return skinManager.getCompositedColonistSprite(
            `arena_${def.id}`, false, a.race, a.armorKey, a.helmetKey,
            a.bodyVariant, a.hairVariant, a.shirtVariant, a.nameColor,
            a.weaponKey, a.toolKey, null, false);
    }
    return skinManager.getSprite('entities', def.sprite);
}

export function drawUnitPortrait(canvas, def, skinManager) {
    const img = unitImage(def, skinManager);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!img) return;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
}

/** Draws every <canvas data-arena-unit="id"> under root. */
export function drawPortraits(root, unitDefs, skinManager) {
    root.querySelectorAll('canvas[data-arena-unit]').forEach(c => drawUnitPortrait(c, unitDefs[c.dataset.arenaUnit], skinManager));
}
