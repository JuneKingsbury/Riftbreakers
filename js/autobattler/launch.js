// Rift Arena entry point, opened from the start screen (Settings > General > Side Games).
// A side game with its own saves and screens: it shares the battle engine and the art with
// the main game, but never reads or writes the main game's run.
import { Modal, BTN, BTN_GOLD, esc } from '../run/ui-kit.js';
import { SceneManager } from '../tactical/scene-manager.js';
import { newRun } from './state.js';
import { loadRun, saveRun, clearRun, loadStats } from './save.js';
import { ShopScene } from './shop-scene.js';
import { TROPHIES_TO_WIN } from './data/economy.js';
import { UNITS } from './data/units.js';
import { FACTIONS } from './data/traits.js';

const DIFFICULTIES = [
    { id: 'easy', name: 'Easy', desc: 'Weaker opponents.' },
    { id: 'normal', name: 'Normal', desc: 'The intended challenge.' },
    { id: 'hard', name: 'Hard', desc: 'Stronger opponents every round.' },
];

/**
 * Shows the arena's start panel over the title screen; picking a run hides the title
 * (onStart) and opens the arena. Leaving the arena calls onExit.
 */
export function launchAutobattler(gameEl, skinManager, { onStart, onExit } = {}) {
    const saved = loadRun();
    const stats = loadStats();
    const modal = new Modal(320);
    const body = modal.show(`
        <div style="color:#ffcc44;font-weight:bold;font-size:18px;margin-bottom:4px;">Rift Arena</div>
        <div style="color:#99a;font-size:11px;margin-bottom:12px;line-height:1.5;">
            An auto-battler side game. Draft ${UNITS.length} units from ${Object.keys(FACTIONS).length} factions,
            merge copies into stars, build faction and role synergies and watch your lineup fight.
            Win ${TROPHIES_TO_WIN} fights before you run out of lives.
        </div>
        ${saved ? `<button data-go="continue" style="${BTN}${BTN_GOLD}text-align:center;font-weight:bold;">Continue run
            <div style="font-size:10px;color:#aa9;font-weight:normal;">Round ${saved.round} · 🏆 ${saved.trophies}/${TROPHIES_TO_WIN} · ${'♥'.repeat(saved.lives)}</div></button>` : ''}
        <div style="color:#fc8;font-size:10px;text-transform:uppercase;margin:10px 0 6px;">${saved ? 'Or start over' : 'New run'}</div>
        <div style="display:flex;gap:6px;">
            ${DIFFICULTIES.map(d => `<button data-go="new" data-diff="${d.id}" data-tip="${esc(`${d.name}\n${d.desc}`)}"
                style="${BTN}text-align:center;${d.id === 'normal' ? 'border-color:#7a6;color:#cfc;' : ''}">${d.name}</button>`).join('')}
        </div>
        ${stats.runs ? `<div style="color:#667;font-size:10px;margin-top:8px;">Runs: ${stats.runs} · Cleared: ${stats.wins} · Best: ${stats.bestTrophies} trophies</div>` : ''}`,
    { width: 420 });

    const open = (state) => {
        modal.close();
        modal.destroy();
        saveRun(state);
        onStart?.();
        gameEl.innerHTML = '';
        const sm = new SceneManager(gameEl, skinManager, () => onExit?.());
        const scene = new ShopScene(state, {
            onNewRun: (sc) => {
                const next = newRun(Date.now(), { difficulty: state.difficulty });
                saveRun(next);
                sc.restart(next);
            },
        });
        sm.push(scene);
    };
    body.querySelector('[data-go="continue"]')?.addEventListener('click', () => open(saved));
    body.querySelectorAll('[data-go="new"]').forEach(btn => btn.addEventListener('click', () => {
        if (saved) clearRun();
        open(newRun(Date.now(), { difficulty: btn.dataset.diff }));
    }));
    modal.el.addEventListener('click', (e) => { if (e.target === modal.el) modal.destroy(); });
}
