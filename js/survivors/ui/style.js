// Rift Horde's DOM styles (HUD, level-up cards, pause), added once to the page. Portrait and
// landscape layouts differ: upright phones get a compact top strip and stacked full-width cards,
// with nothing at the bottom where the thumb steers.
import { FONT } from '../../run/ui-kit.js';

const CSS = `
.rh-root { position:absolute; inset:0; overflow:hidden; background:#000; font-family:${FONT}; color:#dde;
    user-select:none; -webkit-user-select:none; -webkit-touch-callout:none; touch-action:none; }
.rh-canvas { position:absolute; inset:0; width:100%; height:100%; display:block; image-rendering:pixelated; }
.rh-hud { position:absolute; left:0; right:0; top:0; pointer-events:none;
    padding: calc(env(safe-area-inset-top, 0px) + 6px) calc(env(safe-area-inset-right, 0px) + 8px) 0 calc(env(safe-area-inset-left, 0px) + 8px); }
.rh-xp, .rh-boss .bar { background:#111; box-shadow:0 0 0 1px #000; }   /* as the battle view's .tac3d-bar */
.rh-xp { height:10px; }
.rh-xp > i { display:block; width:0; }
.rh-xp > span { position:absolute; inset:0; font-size:8px; line-height:10px; text-align:center; color:#fff; text-shadow:0 0 2px #000, 0 0 2px #000; font-weight:bold; }
.rh-row { display:flex; align-items:center; gap:12px; margin-top:4px; font-size:13px; text-shadow:0 1px 2px #000, 0 0 3px #000; }
.rh-time { font-size:18px; font-weight:bold; color:#fff; margin:0 auto; }
.rh-stat { color:#ccd; white-space:nowrap; }
.rh-slots { display:flex; gap:3px; margin-top:4px; flex-wrap:wrap; }
.rh-slot { width:22px; height:22px; background:rgba(0,0,0,0.6); border:1px solid #446; border-radius:3px; position:relative; }
.rh-slot.p { border-color:#464; }
.rh-slot canvas { width:18px; height:18px; position:absolute; left:1px; top:1px; image-rendering:pixelated; }
.rh-slot b { position:absolute; right:0; bottom:-1px; font-size:8px; color:#fff; text-shadow:0 0 2px #000, 0 0 2px #000; }
.rh-pause-btn { position:absolute; pointer-events:auto; top:calc(env(safe-area-inset-top, 0px) + 22px); right:calc(env(safe-area-inset-right, 0px) + 8px);
    width:34px; height:34px; border-radius:6px; border:1px solid #557; background:rgba(10,10,30,0.7); color:#ccd; font-size:16px; cursor:pointer; font-family:${FONT}; }
.rh-speed-btn { right:calc(env(safe-area-inset-right, 0px) + 48px); font-size:13px; font-weight:bold; }
.rh-speed-btn.on { color:#ffd84a; border-color:#c9a23a; background:rgba(40,30,6,0.85); box-shadow:0 0 6px rgba(255,210,90,0.5); }
.rh-boss { margin:6px auto 0; max-width:420px; display:none; }
.rh-boss .n { font-size:11px; color:#f88; text-align:center; text-shadow:0 0 3px #000; }
.rh-boss .bar { height:8px; margin:0 1px; }
.rh-boss .bar i { display:block; width:100%; }
.rh-banner { position:absolute; left:0; right:0; top:28%; text-align:center; pointer-events:none; }
.rh-banner div { font-size:22px; font-weight:bold; text-shadow:0 2px 4px #000, 0 0 8px #000; }
.rh-banner small { display:block; font-size:12px; color:#ccc; margin-top:3px; text-shadow:0 1px 3px #000; padding:0 16px; }
.rh-hint { position:absolute; left:0; right:0; bottom:calc(env(safe-area-inset-bottom, 0px) + 14px); text-align:center; font-size:12px; color:#aab;
    text-shadow:0 1px 3px #000; pointer-events:none; transition:opacity 600ms; }

.rh-pick { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; flex-direction:column;
    background:rgba(4,4,16,0.72); padding:calc(env(safe-area-inset-top, 0px) + 10px) 10px calc(env(safe-area-inset-bottom, 0px) + 10px); }
.rh-pick h2 { margin:0 0 10px; font-size:18px; color:#ffcc44; text-shadow:0 2px 4px #000; }
.rh-cards { display:flex; gap:10px; align-items:stretch; justify-content:center; width:100%; max-width:720px; }
.rh-card { flex:1 1 0; max-width:230px; min-height:150px; background:#10102a; border:1px solid #448; border-radius:8px; padding:12px 10px;
    cursor:pointer; color:#ccd; font-family:${FONT}; font-size:12px; text-align:center; display:flex; flex-direction:column; align-items:center; gap:6px; }
.rh-card:hover, .rh-card:focus-visible { border-color:#fc6; background:#181838; outline:none; }
.rh-card .ic { width:40px; height:40px; image-rendering:pixelated; }
.rh-card .body { display:flex; flex-direction:column; align-items:center; gap:3px; }
.rh-card .nm { font-weight:bold; color:#fff; font-size:14px; }
.rh-card .lv { font-size:10px; color:#fc8; }
.rh-card .lv.new { color:#7f7; }
.rh-card .tx { color:#aab; line-height:1.4; }
.rh-card .key { font-size:10px; color:#667; margin-top:auto; }
.rh-card.evo { border-color:#a8862a; }
.evo-badge { display:inline-flex; align-items:center; gap:4px; margin-top:4px; padding:2px 6px; border-radius:9px;
    background:rgba(255,200,60,0.14); border:1px solid #c9a23a; color:#ffd84a; font-size:10px; font-weight:bold; align-self:center; }
.evo-badge canvas { width:12px; height:12px; image-rendering:pixelated; }
body.portrait .evo-badge { align-self:flex-start; }
.rh-pick-tools { display:flex; gap:8px; margin-top:12px; }
.rh-pick-tools button { padding:6px 12px; font-family:${FONT}; font-size:12px; background:#151530; color:#ccd; border:1px solid #446; border-radius:5px; cursor:pointer; }
.rh-pick-tools button[disabled] { opacity:0.4; cursor:default; }
.rh-pick.locked .rh-card { pointer-events:none; opacity:0.85; }

.rh-build-head { font-size:10px; color:#fc8; text-transform:uppercase; margin:8px 0 3px; display:flex; justify-content:space-between; }
.rh-build-head span { color:#667; }
.rh-build-row { display:flex; align-items:center; gap:8px; padding:4px 6px; border:1px solid transparent; border-radius:4px; cursor:help; font-size:12px; }
.rh-build-row:hover, .rh-build-row:active { background:#1c1a36; border-color:#fc6; }
.rh-build-row:hover .nm { color:#fff; }
.rh-build-row canvas { width:18px; height:18px; image-rendering:pixelated; flex:none; }
.rh-build-row .nm { flex:1; }
.rh-option { display:flex; align-items:center; gap:8px; font-size:12px; color:#bbc; margin:0 0 12px; padding:4px 6px; cursor:pointer; border-radius:4px; }
.rh-option:hover { background:#1c1a36; }
.rh-option input { width:16px; height:16px; accent-color:#fc6; margin:0; }
.rh-build-row.evolved .nm { color:#ffd84a; }
.rh-slot.evo { border-color:#c9a23a; box-shadow:0 0 4px rgba(255,210,90,0.6); }
.rh-build-row .pips { color:#fc8; font-size:9px; letter-spacing:1px; white-space:nowrap; }

body.portrait .rh-row { font-size:12px; gap:8px; }
body.portrait .rh-time { font-size:16px; }
body.portrait .rh-cards { flex-direction:column; gap:8px; max-width:440px; }
body.portrait .rh-card { flex:none; max-width:none; min-height:56px; flex-direction:row; text-align:left; padding:10px 12px; gap:10px; }
body.portrait .rh-card .ic { width:36px; height:36px; flex:none; }
body.portrait .rh-card .body { align-items:flex-start; gap:2px; }
body.portrait .rh-card .key { display:none; }
`;

export function installStyles() {
    if (document.getElementById('rh-styles')) return;
    const el = document.createElement('style');
    el.id = 'rh-styles';
    el.textContent = CSS;
    document.head.appendChild(el);
}

/** Paints skin effect icons into every <canvas data-icon="key"> under `root`. */
export function paintIcons(root, skin, category = 'effects') {
    for (const c of root.querySelectorAll('canvas[data-icon]')) {
        // 'key' is an effects sprite (or `category`'s); 'category:key' any other skin sprite.
        const icon = c.dataset.icon, i = icon.indexOf(':');
        const img = i < 0 ? skin?.getSprite(c.dataset.cat ?? category, icon) : skin?.getSprite(icon.slice(0, i), icon.slice(i + 1));
        c.width = 16; c.height = 16;
        const g = c.getContext('2d');
        g.imageSmoothingEnabled = false;
        if (img) g.drawImage(img, 0, 0, 16, 16);
        else { g.fillStyle = '#556'; g.fillRect(3, 3, 10, 10); }
    }
}
