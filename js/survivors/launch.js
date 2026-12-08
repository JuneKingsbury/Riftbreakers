// Rift Horde entry point, opened from the start screen (Settings > General > Side Games).
// A survivors-style side game with its own saves: it shares Riftbreak's classes, realms,
// enemies and art, but never reads or writes the main game's run or profile.
import { Modal, BTN, BTN_GOLD, esc, titleCase } from '../run/ui-kit.js';
import { SceneManager } from '../tactical/scene-manager.js';
import { UnitSprites } from '../tactical/unit-sprites.js';
import { CHAINS } from '../run/data/realms.js';
import { HEROES, HERO_IDS, heroAppearance, heroStats } from './data/heroes.js';
import { WEAPONS, EVOLUTIONS } from './data/weapons.js';
import { PASSIVES } from './data/passives.js';
import { WEAPON_MAX_LEVEL } from './data/economy.js';
import { SURVIVOR_REALMS } from './data/realms.js';
import { META_UPGRADES, META_IDS, upgradeCost } from './data/meta.js';
import { loadMeta, loadStats, buyUpgrade, refundUpgrades, buyHero } from './save.js';
import { SurvivorsScene } from './scene.js';
import { formatTime } from './ui/hud.js';
import { paintIcons, installStyles } from './ui/style.js';

const PICK_KEY = 'riftbreakers_survivors_pick';

function loadPick() {
    try { return JSON.parse(globalThis.localStorage?.getItem(PICK_KEY) ?? '{}'); } catch { return {}; }
}
function savePick(p) {
    try { globalThis.localStorage?.setItem(PICK_KEY, JSON.stringify(p)); } catch { /* ignore */ }
}

/**
 * Shows the Rift Horde panel over the title screen: pick a hero and a realm, visit the shop,
 * play. Starting hides the title (onStart); leaving goes back to it (onExit).
 */
export function launchSurvivors(gameEl, skinManager, { onStart, onExit } = {}) {
    installStyles();
    const modal = new Modal(320);
    const sprites = new UnitSprites(skinManager);
    const pick = { hero: 'warden', realm: SURVIVOR_REALMS[0], ...loadPick() };

    const drawHeroes = (root) => {
        for (const c of root.querySelectorAll('canvas[data-hero]')) {
            const img = sprites.get({ id: 'rh_pick_' + c.dataset.hero, appearance: heroAppearance(c.dataset.hero) });
            const g = c.getContext('2d');
            g.imageSmoothingEnabled = false;
            g.clearRect(0, 0, c.width, c.height);
            if (img) g.drawImage(img, 0, 0, c.width, c.height);
        }
    };

    const showMain = () => {
        const meta = loadMeta();
        const stats = loadStats();
        if (!HEROES[pick.hero]) pick.hero = meta.heroes[0];
        if (!meta.realms.includes(pick.realm)) pick.realm = meta.realms[0];
        const hero = HEROES[pick.hero];
        const hs = heroStats(pick.hero);
        const heroCards = HERO_IDS.map(id => {
            const open = meta.heroes.includes(id);
            const sel = id === pick.hero;
            const cost = HEROES[id].cost;
            // A badge for each realm this hero has cleared.
            const clears = SURVIVOR_REALMS.filter(r => (meta.cleared[r] ?? []).includes(id)).length;
            return `<button data-hero="${id}" data-tip="${esc(`${titleCase(id)}\n${HEROES[id].blurb}${clears ? `\nRealms cleared: ${clears} of ${SURVIVOR_REALMS.length}` : ''}`)}" style="${BTN}width:auto;flex:1 1 0;min-width:72px;max-width:96px;padding:6px 4px;text-align:center;
                ${sel ? 'border-color:#fc6;background:#1c1a30;' : ''}">
                <canvas data-hero="${id}" width="36" height="36" style="width:36px;height:36px;image-rendering:pixelated;display:block;margin:0 auto 2px;${open ? '' : 'filter:brightness(0.35);'}"></canvas>
                <div style="font-size:11px;${sel ? 'color:#fc6;' : open ? '' : 'color:#778;'}">${esc(titleCase(id))}</div>
                ${open ? (clears ? `<div style="font-size:10px;color:#7f7;">✓ ${clears}</div>` : '') : `<div style="font-size:10px;color:#fc8;">◆ ${cost}</div>`}</button>`;
        }).join('');
        const realmRows = SURVIVOR_REALMS.map(id => {
            const open = meta.realms.includes(id);
            const sel = id === pick.realm;
            const clearedBy = meta.cleared[id] ?? [];
            const cleared = clearedBy.length;
            const best = meta.best[id];
            const thisHero = clearedBy.includes(pick.hero);
            return `<button data-realm="${id}" ${open ? '' : 'disabled'} style="${BTN}text-align:left;${sel ? 'border-color:#fc6;' : ''}${open ? '' : 'opacity:0.4;'}">
                <span style="${sel ? 'color:#fc6;' : ''}">${esc(CHAINS[id]?.name ?? id)}</span>
                <span style="float:right;font-size:10px;color:#889;">${open ? (cleared ? `<span style="color:${thisHero ? '#7f7' : '#889'}">✓ ${cleared}/${HERO_IDS.length} heroes</span> · ` : '') + (best ? `best ${formatTime(best)}` : 'new') : 'locked'}</span></button>`;
        }).join('');
        const sig = WEAPONS[hero.signature];
        const owned = meta.heroes.includes(pick.hero);
        const body = modal.show(`
            <div style="color:#ffcc44;font-weight:bold;font-size:18px;margin-bottom:4px;">Rift Horde</div>
            <div style="color:#99a;font-size:11px;margin-bottom:10px;line-height:1.5;">
                Survive a realm's horde for 15 minutes, then face its master. Your weapons fire on their own:
                you only move. Each level offers a new weapon, a stronger one, or a passive boon.
            </div>
            <div style="color:#fc8;font-size:10px;text-transform:uppercase;margin:6px 0;">Hero</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">${heroCards}</div>
            <div style="font-size:11px;color:#aab;margin:8px 0 2px;line-height:1.5;">${esc(hero.blurb)}</div>
            <div style="font-size:11px;color:#889;margin-bottom:6px;">
                <canvas data-icon="${sig.icon}" style="width:14px;height:14px;vertical-align:-3px;image-rendering:pixelated;"></canvas>
                Starts with <span style="color:#fc8">${esc(sig.name)}</span> · ♥ ${hs.maxHp} · Armor ${hs.armor}</div>
            <div style="color:#fc8;font-size:10px;text-transform:uppercase;margin:10px 0 6px;">Realm</div>
            ${realmRows}
            ${owned ? `<button data-go="play" style="${BTN}${BTN_GOLD}text-align:center;font-weight:bold;font-size:14px;margin-top:10px;">Enter the rift</button>`
                : `<button data-go="buy" ${meta.gold >= hero.cost ? '' : 'disabled'} style="${BTN}${meta.gold >= hero.cost ? BTN_GOLD : 'opacity:0.5;'}text-align:center;font-weight:bold;font-size:14px;margin-top:10px;">Recruit the ${esc(titleCase(pick.hero))} for ◆ ${hero.cost}${meta.gold >= hero.cost ? '' : ` (you have ${meta.gold})`}</button>`}
            <div style="display:flex;gap:6px;margin-top:6px;">
                <button data-go="shop" style="${BTN}text-align:center;">Shop <span style="color:#fc8">◆ ${meta.gold}</span></button>
                <button data-go="collection" style="${BTN}text-align:center;">Evolutions <span style="color:#ffd84a">★ ${meta.discovered.length}/${Object.keys(EVOLUTIONS).length}</span></button>
            </div>
            ${stats.runs ? `<div style="color:#667;font-size:10px;margin-top:8px;">Runs: ${stats.runs} · Cleared: ${stats.clears} · Defeated: ${stats.kills.toLocaleString()}</div>` : ''}`,
        { width: 440, view: 'main', onClose: () => modal.destroy() });
        drawHeroes(body);
        paintIcons(body, skinManager);
        body.querySelectorAll('button[data-hero]').forEach(b => b.addEventListener('click', () => { pick.hero = b.dataset.hero; savePick(pick); showMain(); }));
        body.querySelectorAll('button[data-realm]').forEach(b => b.addEventListener('click', () => { pick.realm = b.dataset.realm; savePick(pick); showMain(); }));
        body.querySelector('[data-go="play"]')?.addEventListener('click', () => start());
        body.querySelector('[data-go="buy"]')?.addEventListener('click', () => { if (buyHero(pick.hero)) showMain(); });
        body.querySelector('[data-go="shop"]').addEventListener('click', () => showShop());
        body.querySelector('[data-go="collection"]').addEventListener('click', () => showCollection());
    };

    // Every evolution and its recipe. Ones not yet seen keep their name a secret.
    const showCollection = () => {
        const meta = loadMeta();
        const rows = Object.entries(EVOLUTIONS).map(([id, e]) => {
            const seen = meta.discovered.includes(id);
            const from = WEAPONS[e.from], passive = PASSIVES[e.passive];
            const tip = seen ? `${e.name}\n${e.desc}` : `???\nTake ${from.name} to level ${WEAPON_MAX_LEVEL}, hold ${passive.name}, and open an elite's chest.`;
            return `<div class="rh-build-row${seen ? ' evolved' : ''}" data-tip="${esc(tip)}">
                <canvas data-icon="${esc(from.icon)}"></canvas><span style="color:#667">+</span><canvas data-icon="${esc(passive.icon)}"></canvas>
                <span style="color:#667">→</span><span class="nm">${seen ? esc(e.name) : '???'}</span>
                <span class="pips" style="color:#889">${esc(from.name)} + ${esc(passive.name)}</span></div>`;
        }).join('');
        const body = modal.show(`
            <div style="color:#ffd84a;font-weight:bold;font-size:16px;margin-bottom:2px;">Evolutions</div>
            <div style="color:#99a;font-size:11px;margin-bottom:8px;line-height:1.5;">Take a weapon to level ${WEAPON_MAX_LEVEL} while holding its passive,
                then open an elite's chest: the weapon evolves. Found: ${meta.discovered.length} of ${Object.keys(EVOLUTIONS).length}.</div>
            ${rows}`, { width: 460, view: 'collection', returnTo: 'main', onBack: () => showMain() });
        paintIcons(body, skinManager);
    };

    const showShop = () => {
        const meta = loadMeta();
        const rows = META_IDS.map(id => {
            const d = META_UPGRADES[id];
            const rank = meta.upgrades[id] ?? 0;
            const maxed = rank >= d.max;
            const cost = upgradeCost(id, meta.upgrades);
            const can = !maxed && meta.gold >= cost;
            return `<div style="display:flex;align-items:center;gap:8px;margin:6px 0;">
                <canvas data-icon="${d.icon}" style="width:24px;height:24px;image-rendering:pixelated;flex:none;"></canvas>
                <div style="flex:1;min-width:0;">
                    <div>${esc(d.name)} <span style="color:#889;font-size:10px;">${'●'.repeat(rank)}${'○'.repeat(d.max - rank)}</span></div>
                    <div style="font-size:10px;color:#99a;">${esc(d.text(d.per))} per rank${rank ? ` (now ${esc(d.text(d.per * rank))})` : ''}</div>
                </div>
                <button data-buy="${id}" ${can ? '' : 'disabled'} style="${BTN}width:auto;padding:4px 10px;${can ? BTN_GOLD : 'opacity:0.4;'}">${maxed ? 'Max' : `◆ ${cost}`}</button>
            </div>`;
        }).join('');
        const body = modal.show(`
            <div style="color:#ffcc44;font-weight:bold;font-size:16px;margin-bottom:2px;">Shop</div>
            <div style="color:#99a;font-size:11px;margin-bottom:8px;">Permanent boons for every hero. Gold: <span style="color:#fc8">◆ ${meta.gold}</span></div>
            ${rows}
            ${meta.spent ? `<button data-go="refund" style="${BTN}text-align:center;margin-top:8px;color:#aaa;">Refund all (◆ ${meta.spent})</button>` : ''}`,
        { width: 400, view: 'shop', returnTo: 'main', onBack: () => showMain() });
        paintIcons(body, skinManager);
        body.querySelectorAll('[data-buy]').forEach(b => b.addEventListener('click', () => { if (buyUpgrade(b.dataset.buy)) showShop(); }));
        body.querySelector('[data-go="refund"]')?.addEventListener('click', () => { refundUpgrades(); showShop(); });
    };

    const start = () => {
        modal.close();
        modal.destroy();
        onStart?.();
        gameEl.innerHTML = '';
        let leaveTo = 'title';
        const sm = new SceneManager(gameEl, skinManager, () => {
            onExit?.();
            if (leaveTo === 'menu') launchSurvivors(gameEl, skinManager, { onStart, onExit });
        });
        const makeScene = () => new SurvivorsScene({
            classKey: pick.hero, realmId: pick.realm, meta: loadMeta().upgrades,
            onLeave: (where) => {
                if (where === 'again') { sm.replace(makeScene()); return; }
                leaveTo = where;
                sm.pop();
            },
        });
        sm.push(makeScene());
    };

    showMain();
    modal.el.addEventListener('click', (e) => { if (e.target === modal.el) modal.destroy(); });
}
