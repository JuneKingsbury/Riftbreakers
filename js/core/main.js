import { SkinManager } from '../ui/skin-manager.js';
import { watchLayout } from '../ui/layout.js';
import { Sound } from '../audio/sound.js';
import { TITLE_MUSIC } from '../audio/game-sounds.js';
import { wireSavePanel } from '../ui/save-panel.js';
import { wireCloudPanel } from '../ui/cloud-panel.js';
import { mountStartBackdrop } from '../ui/start-backdrop.js';
import { BACKDROPS, DEFAULT_BACKDROP } from '../run/data/backdrops.js';
import { loadProfile, hasUnlock } from '../run/profile.js';
import { runSplash } from '../ui/splash.js';
import { PERF_DEFAULTS, refreshPerfSettings } from './perf-settings.js';

document.addEventListener('DOMContentLoaded', () => {
    watchLayout();
    const startScreen   = document.getElementById('start-screen');
    const settingsPanel = document.getElementById('start-settings-panel');
    const creditsPanel  = document.getElementById('credits-panel');
    const modalBackdrop = document.getElementById('modal-backdrop');
    runSplash(startScreen);

    // --- Skin manager (shared with tactical scenes) ---
    const skinManager = new SkinManager();
    window._sharedSkinManager = skinManager;
    // Title backdrops: the free ones, plus any bought in Unlocks. The pick is saved with the
    // other settings (backdrop); a pick no longer owned falls back to the default.
    const ownedBackdrops = () => {
        const profile = loadProfile();
        return Object.keys(BACKDROPS).filter(id => BACKDROPS[id].cost === 0 || hasUnlock(profile, `backdrop_${id}`));
    };
    const chosenBackdrop = () => {
        let id = DEFAULT_BACKDROP;
        try { id = JSON.parse(localStorage.getItem('riftbreakers_settings'))?.backdrop ?? id; } catch { /* default */ }
        return ownedBackdrops().includes(id) ? id : DEFAULT_BACKDROP;
    };
    const redrawBackdrop = mountStartBackdrop(document.getElementById('start-bg-canvas'), skinManager, () => BACKDROPS[chosenBackdrop()].tile);
    const fillBackdropSelect = () => {
        const sel = document.getElementById('start-backdrop');
        if (!sel) return;
        const current = chosenBackdrop();
        sel.innerHTML = ownedBackdrops().map(id => `<option value="${id}"${id === current ? ' selected' : ''}>${BACKDROPS[id].name}</option>`).join('');
    };
    fillBackdropSelect();

    // The game always uses its own tile skin (skins/16x16_tiny_world/). Players can't
    // change it; an old saved choice from earlier builds (convocation_skin) is ignored.
    const GAME_SKIN = '16x16_tiny_world';
    skinManager.switchSkin(GAME_SKIN).then(redrawBackdrop).catch(() => {});

    // --- Settings persistence ---
    const SETTINGS_KEY = 'riftbreakers_settings';
    function loadSettings() {
        try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { return {}; }
    }
    // A slider at 0 must stay at 0 (|| would turn it back into the default).
    const sliderValue = (id, fallback) => {
        const n = parseInt(document.getElementById(id)?.value, 10);
        return Number.isFinite(n) ? n : fallback;
    };
    function saveSettings() {
        const s = {
            musicVolume: sliderValue('start-music-vol', 50),
            sfxVolume:   sliderValue('start-sfx-vol', 80),
            colorblindMode: document.getElementById('start-colorblind')?.value || 'none',
            uiScale: parseFloat(document.getElementById('start-ui-scale')?.value) || 1,
            tacticsLog: !!document.getElementById('start-tactics-log')?.checked,
            autoEquip: !!document.getElementById('start-auto-equip')?.checked,
            backdrop: document.getElementById('start-backdrop')?.value || DEFAULT_BACKDROP,
            ...readPerfControls(),
        };
        // Merged into what's saved, so settings changed elsewhere (run/game-settings.js) survive.
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...loadSettings(), ...s }));
        refreshPerfSettings();
        syncBatterySaverLock();
        applyColorblind(s.colorblindMode);
        applyUiScale(s.uiScale);
    }
    function applyUiScale(scale) {
        const root = document.documentElement;
        if (scale > 1) { root.dataset.uiScale = String(scale); root.style.setProperty('--ui-zoom', String(scale)); }
        else { delete root.dataset.uiScale; root.style.removeProperty('--ui-zoom'); }
    }
    // The correction filter sits on the root element (css/style.css), so it covers every screen.
    function applyColorblind(mode) {
        if (mode && mode !== 'none') document.documentElement.dataset.colorblind = mode;
        else delete document.documentElement.dataset.colorblind;
    }

    // --- Performance & Battery (Graphics tab; Show FPS sits in Dev Tools) ---
    // Each saved key, its control, and whether the control is a checkbox.
    const PERF_CONTROLS = [
        ['fpsCap',       'start-fps-cap',       false],
        ['renderScale',  'start-render-scale',  false],
        ['effects',      'start-effects',       false],
        ['batterySaver', 'start-battery-saver', true],
        ['idleThrottle', 'start-idle-throttle', true],
        ['showFps',      'start-show-fps',      true],
    ];
    function readPerfControls() {
        const out = {};
        for (const [key, id, isCheckbox] of PERF_CONTROLS) {
            const el = document.getElementById(id);
            out[key] = !el ? PERF_DEFAULTS[key] : isCheckbox ? el.checked : el.value;
        }
        return out;
    }
    function writePerfControls(values) {
        for (const [key, id, isCheckbox] of PERF_CONTROLS) {
            const el = document.getElementById(id);
            if (!el) continue;
            const v = values[key] ?? PERF_DEFAULTS[key];
            if (isCheckbox) el.checked = v === true;
            // Strings only: an unknown saved value would leave the <select> blank.
            else if ([...el.options].some(o => o.value === String(v))) el.value = String(v);
            else el.value = PERF_DEFAULTS[key];
        }
        syncBatterySaverLock();
    }
    // Battery saver overrides frame rate, resolution, effects and idle, so those grey out
    // while it's on. Their own values are kept for when it's turned off.
    function syncBatterySaverLock() {
        const on = !!document.getElementById('start-battery-saver')?.checked;
        for (const id of ['start-fps-cap', 'start-render-scale', 'start-effects', 'start-idle-throttle']) {
            const el = document.getElementById(id);
            if (!el) continue;
            el.disabled = on;
            el.closest('.settings-row')?.style.setProperty('opacity', on ? '0.5' : '');
        }
    }
    function applySettings(s) {
        if (s.musicVolume != null) {
            const el = document.getElementById('start-music-vol');
            if (el) { el.value = s.musicVolume; document.getElementById('start-music-vol-val').textContent = s.musicVolume; }
        }
        if (s.sfxVolume != null) {
            const el = document.getElementById('start-sfx-vol');
            if (el) { el.value = s.sfxVolume; document.getElementById('start-sfx-vol-val').textContent = s.sfxVolume; }
        }
        if (s.colorblindMode && s.colorblindMode !== 'none') {
            document.getElementById('start-colorblind').value = s.colorblindMode;
        }
        const uiScale = document.getElementById('start-ui-scale');
        if (uiScale && [...uiScale.options].some(o => o.value === String(s.uiScale))) uiScale.value = String(s.uiScale);
        const tacticsLog = document.getElementById('start-tactics-log');
        if (tacticsLog) tacticsLog.checked = s.tacticsLog === true;
        const autoEquip = document.getElementById('start-auto-equip');
        if (autoEquip) autoEquip.checked = s.autoEquip === true;
        writePerfControls(s);
    }
    // The volume sliders drive the sound buses directly, so a change is heard at once.
    function applyVolumes() {
        Sound.setMusicVolume(sliderValue('start-music-vol', 50));
        Sound.setSfxVolume(sliderValue('start-sfx-vol', 80));
    }
    applySettings(loadSettings());
    applyColorblind(loadSettings().colorblindMode);
    applyUiScale(loadSettings().uiScale);
    applyVolumes();

    settingsPanel?.addEventListener('change', () => { saveSettings(); applyVolumes(); });
    settingsPanel?.addEventListener('input',  () => { saveSettings(); applyVolumes(); });

    // --- Sound ---
    // Browsers only start audio after the player interacts with the page.
    const unlockAudio = () => Sound.unlock();
    for (const type of ['pointerdown', 'keydown', 'touchstart']) {
        document.addEventListener(type, unlockAudio, { capture: true, passive: true });
    }
    // Every enabled button clicks. Screens add their own sound for what the click did.
    document.addEventListener('click', (e) => {
        const button = e.target.closest?.('button');
        if (button && !button.disabled) Sound.playSfx('click');
    }, true);
    Sound.playMusic(TITLE_MUSIC);

    document.getElementById('start-reset-defaults')?.addEventListener('click', () => {
        document.getElementById('start-music-vol').value = 50;
        document.getElementById('start-music-vol-val').textContent = '50';
        document.getElementById('start-sfx-vol').value = 80;
        document.getElementById('start-sfx-vol-val').textContent = '80';
        document.getElementById('start-colorblind').value = 'none';
        document.getElementById('start-ui-scale').value = '1';
        document.getElementById('start-tactics-log').checked = false;
        document.getElementById('start-auto-equip').checked = false;
        document.getElementById('start-backdrop').value = DEFAULT_BACKDROP;
        writePerfControls(PERF_DEFAULTS);
        saveSettings();
        redrawBackdrop();
        applyVolumes();
    });

    document.getElementById('start-reset-tips')?.addEventListener('click', (e) => {
        import('../ui/coach.js').then(({ resetTips }) => {
            resetTips();
            e.target.textContent = 'Done';
            setTimeout(() => { e.target.textContent = 'Show again'; }, 1500);
        });
    });

    // --- Settings tab switching ---
    document.querySelectorAll('[data-start-tab-btn]').forEach(btn => {
        btn.addEventListener('click', () => {
            const tab = btn.getAttribute('data-start-tab-btn');
            document.querySelectorAll('[data-start-tab-btn]').forEach(b => {
                b.style.background = b === btn ? '#2a2a4e' : '#16162a';
                b.style.color      = b === btn ? '#ffcc00' : '#999';
                b.classList.toggle('active', b === btn);
            });
            document.querySelectorAll('[data-start-tab]').forEach(section => {
                section.style.display = section.getAttribute('data-start-tab') === tab ? '' : 'none';
            });
        });
    });

    // --- Modal open/close ---
    function closeModals() {
        [settingsPanel, creditsPanel].forEach(p => p && (p.style.display = 'none'));
        if (modalBackdrop) modalBackdrop.style.display = 'none';
    }
    function openModal(panel) {
        if (panel) panel.style.display = 'block';
        if (modalBackdrop) modalBackdrop.style.display = 'block';
    }
    // Re-read on opening: the Equipment screen can change auto-equip during a run.
    document.getElementById('start-settings')?.addEventListener('click', () => {
        const autoEquip = document.getElementById('start-auto-equip');
        if (autoEquip) autoEquip.checked = loadSettings().autoEquip === true;
        fillBackdropSelect();
        openModal(settingsPanel);
    });
    document.getElementById('start-backdrop')?.addEventListener('change', () => { saveSettings(); redrawBackdrop(); });
    document.getElementById('start-credits')?.addEventListener('click',  () => openModal(creditsPanel));
    document.querySelectorAll('[data-modal-close]').forEach(btn => {
        btn.addEventListener('click', closeModals);
    });
    modalBackdrop?.addEventListener('click', closeModals);

    // --- Dev tools ---
    // The Dev Tools tab (skin and map editors, FPS counter) is for making the game, so it only
    // shows with ?dev in the address, or on a device where that has been used once.
    // ?dev=0 hides it again.
    const devParam = new URLSearchParams(location.search).get('dev');
    try {
        if (devParam === '0') localStorage.removeItem('riftbreakers_dev');
        else if (devParam != null) localStorage.setItem('riftbreakers_dev', '1');
    } catch { /* storage off: the address alone decides */ }
    let devMode = devParam != null && devParam !== '0';
    try { devMode ||= localStorage.getItem('riftbreakers_dev') === '1'; } catch { /* as above */ }
    if (!devMode) document.querySelector('[data-start-tab-btn="devtools"]')?.style.setProperty('display', 'none');
    document.getElementById('start-skin-editor')?.addEventListener('click', () => {
        import('../editor/skin-editor.js').then(({ launchSkinEditor }) => {
            launchSkinEditor();
        });
    });
    document.getElementById('start-map-editor')?.addEventListener('click', () => {
        closeModals();
        import('../editor/map-editor.js').then(({ launchMapEditor }) => {
            launchMapEditor(skinManager);
        });
    });

    // --- Runs ---
    const gameEl = document.createElement('div');
    gameEl.id = 'game-container';
    // position:fixed keeps it fullscreen. Starting a run overwrites position to
    // 'relative', so we also set explicit width/height so the canvas children
    // that use width:100%/height:100% always resolve to the viewport size.
    gameEl.style.cssText = `position:fixed;inset:0;width:${window.innerWidth}px;height:${window.innerHeight}px;background:#000;z-index:100;display:none;`;
    document.body.appendChild(gameEl);
    window.addEventListener('resize', () => {
        gameEl.style.width  = window.innerWidth  + 'px';
        gameEl.style.height = window.innerHeight + 'px';
    });

    const continueBtn = document.getElementById('continue-run');
    let refreshDaily = () => {};   // set once the daily panel loads
    const showGame = () => {
        startScreen.style.display = 'none';
        gameEl.style.display = 'block';
    };
    const backToTitle = () => {
        gameEl.style.display = 'none';
        gameEl.innerHTML = '';
        startScreen.style.display = '';
        redrawBackdrop();   // a resize while hidden drew at zero size
        refreshContinue();
        refreshDaily();
        Sound.playMusic(TITLE_MUSIC);
    };
    const refreshContinue = () => {
        import('../run/start.js').then(({ hasSavedRun }) => { continueBtn.disabled = !hasSavedRun(); });
    };
    refreshContinue();
    // Importing a save can add or remove a run in progress, so Continue follows it.
    wireSavePanel(() => { refreshContinue(); refreshDaily(); });
    // Cloud saves: a download from Google Drive replaces progress the same way an import does.
    wireCloudPanel(() => { refreshContinue(); refreshDaily(); fillBackdropSelect(); redrawBackdrop(); });

    // Side games (Settings > General): their own screens and saves, apart from runs.
    document.getElementById('start-autobattler')?.addEventListener('click', () => {
        closeModals();
        import('../autobattler/launch.js').then(({ launchAutobattler }) => {
            launchAutobattler(gameEl, skinManager, { onStart: showGame, onExit: backToTitle });
        });
    });
    document.getElementById('start-survivors')?.addEventListener('click', () => {
        closeModals();
        import('../survivors/launch.js').then(({ launchSurvivors }) => {
            launchSurvivors(gameEl, skinManager, { onStart: showGame, onExit: backToTitle });
        });
    });

    document.getElementById('new-run')?.addEventListener('click', () => {
        import('../run/start.js').then(({ newRun }) => {
            newRun(gameEl, skinManager, { onStart: showGame, onExit: backToTitle });
        });
    });
    // Daily run: its button and the daily leaderboard beside the menu (ui/daily-panel.js).
    const dailyBtn = document.getElementById('daily-run');
    const dailyBoard = document.getElementById('daily-board');
    if (dailyBtn && dailyBoard) {
        import('../ui/daily-panel.js').then(({ mountDailyPanel }) => {
            refreshDaily = mountDailyPanel({
                button: dailyBtn, panel: dailyBoard,
                onPlay: () => import('../run/start.js').then(({ dailyRun }) => {
                    dailyRun(gameEl, skinManager, { onStart: showGame, onExit: backToTitle, onCancel: refreshDaily });
                }),
            });
        });
    }
    continueBtn?.addEventListener('click', () => {
        import('../run/start.js').then(({ continueRun }) => {
            showGame();
            requestAnimationFrame(() => {
                if (!continueRun(gameEl, skinManager, backToTitle)) backToTitle();
            });
        });
    });
    document.getElementById('start-feats')?.addEventListener('click', () => {
        import('../run/feats.js').then(({ showFeats }) => showFeats(skinManager, undefined, {
            // Feats > Challenges: Start opens the New Run picker with that challenge locked in.
            onStartChallenge: (challenge) => import('../run/start.js').then(({ newRun }) => {
                newRun(gameEl, skinManager, { onStart: showGame, onExit: backToTitle, challenge });
            }),
        }));
    });
    // How to Play. Until the player has finished a run, the button glows to point new players at it.
    const helpBtn = document.getElementById('start-help');
    if (helpBtn && !(loadProfile().bestRuns?.length)) helpBtn.classList.add('start-btn-new');
    helpBtn?.addEventListener('click', () => {
        helpBtn.classList.remove('start-btn-new');
        import('../ui/help-panel.js').then(({ showHelp }) => showHelp('basics'));
    });
    document.getElementById('start-unlocks')?.addEventListener('click', () => {
        import('../run/start.js').then(({ showUnlocks }) => showUnlocks());
    });
});
