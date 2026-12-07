import { STATES } from './battle.js';

// Minimal battle-like object the renderer (BattleView3D) can draw without running the CT
// engine: a board with units and highlight sets. Used by the deploy screen and the arena shop.
export class PreviewBattle {
    constructor(map, units) {
        this.map          = map;
        this.units        = units;
        this.activeUnit   = null;
        this.state        = STATES.PLAYER_TURN;
        this.hoverTile    = null;
        this.moveRange    = new Set();
        this.abilityRange = new Set();
        this.aoePreview   = new Set();
        this.hitPreview   = new Set();
    }
    get livingUnits() {
        return this.units.filter(u => !u.status?.includes('dead'));
    }
    getRangeHighlights() {
        return {
            move:    this.moveRange,
            ability: this.abilityRange,
            aoe:     this.aoePreview,
            hit:     this.hitPreview,
        };
    }
}
