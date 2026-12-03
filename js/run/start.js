// Title-screen entry points: start a new run (pick three starting roles),
// continue the saved run, or spend renown on unlocks.
import { SceneManager } from '../tactical/scene-manager.js';
import { RunMapScene } from './run-map-scene.js';
import { RunState, START_PARTY, MIN_START_PARTY } from './run-state.js';
import {
    loadProfile, saveProfile, runOptions, UNLOCKS, canBuyUnlock, buyUnlock, hasUnlock, unlockCost, renownMultiplier, SMALL_PARTY_RENOWN, CHALLENGES,
    wonChallenges,
} from './profile.js';
import {
    SLIDERS, CHECKBOXES, MAX_HEAT, HEAT_STEP, defaultPressure, sanitizePressure, pressureHeat, heatMultiplier, pressureLines,
} from './pressure.js';
import { decodeRunCode, optionsFromCode } from './run-code.js';
import { randomSeed } from './rng.js';
import { itemName } from '../tactical/data/equipment.js';
import { mountHeatFlame } from '../ui/heat-flame.js';
import { jobsOfTier } from '../tactical/data-registry.js';
import { JOB_DATA } from '../content/jobs.js';
import { Modal, BTN, BTN_SM, BTN_DISABLED, BTN_GOOD, BTN_GOLD, esc, jobLabel, abilityName } from './ui-kit.js';
import { riftTransition } from '../ui/rift-transition.js';
import { dailyDate, dailyJobs, dailyLabel, dailyPlayed, createDailyRun, markDailyStarted } from './daily.js';


export function hasSavedRun() {
    return !!RunState.load();
}

// The warning shown before replacing the saved run. A saved daily run can't be started again.
function savedRunWarning() {
    return RunState.load()?.options?.daily
        ? 'Starting a new run abandons your daily run in progress, and today\'s daily can\'t be played again.'
        : 'Starting a new run abandons the saved one.';
}

function launch(containerEl, skinManager, run, onExit) {
    containerEl.innerHTML = '';
    containerEl.style.position = 'relative';
    const sm = new SceneManager(containerEl, skinManager, onExit);
    sm.push(new RunMapScene(run));
}

export function continueRun(containerEl, skinManager, onExit) {
    const run = RunState.load();
    if (!run) return false;
    launch(containerEl, skinManager, run, onExit);
    return true;
}

// The New Run screen: a run code to replay, or the starting classes (rolled in Random Mode),
// Rift Pressure (pressure.js) up to what the profile has opened, and the score and renown
// multiplier with its flame. On confirm, starts the run in containerEl.
// onCancel: the player backed out. onStart: the game container is about to be used.
// challenge: a CHALLENGES id when started from Feats > Challenges (locked in for the run, with
// no Rift Pressure).
export function newRun(containerEl, skinManager, { onStart, onExit, onCancel, challenge = null }) {
    const profile = loadProfile();
    const owned = runOptions(profile);
    const modal = new Modal(1200);
    const c = CHALLENGES[challenge] ?? null;
    // A challenge, or a challenge rule switched on for fun, may fix the party size exactly.
    const fixedSize = () => c?.partySize ?? pressure.rules.map(r => CHALLENGES[r]?.partySize).find(Boolean) ?? null;
    let partyMax = START_PARTY, partyMin = MIN_START_PARTY;
    const maxHeat = c ? 0 : (profile.stats.maxHeat ?? 0);
    const won = wonChallenges(profile);
    const picked = [];
    let pressure = defaultPressure();
    let randomSize = START_PARTY;
    let code = null;            // a decoded run code being replayed: { start, sameVersion }
    let codeText = '', codeError = '';

    const heatNow = () => pressureHeat(pressure);
    // Would raising `next` past the current settings go over what's open?
    const fits = (next) => pressureHeat(next) <= maxHeat;

    const sliderRow = (key) => {
        const d = SLIDERS[key], lvl = pressure[key], top = d.points.length - 1;
        const up = lvl < top && fits({ ...pressure, [key]: lvl + 1 });
        const pts = d.points[lvl];
        return `<div style="display:flex;align-items:center;gap:6px;margin:3px 0;" title="${esc(d.desc)}">
            <button data-p="${key}" data-d="-1" ${lvl > 0 ? '' : 'disabled'} style="${BTN_SM}${lvl > 0 ? '' : BTN_DISABLED}width:22px;">−</button>
            <div style="flex:1;min-width:0;">
                <div style="color:${lvl ? '#fc9' : '#99a'};font-size:11px;font-weight:bold;">${esc(d.name)} <span style="color:#667;font-weight:normal;">${'▮'.repeat(lvl)}${'▯'.repeat(top - lvl)}</span></div>
                <div style="color:#889;font-size:10px;">${esc(d.levels[lvl])}</div>
            </div>
            <span style="color:${pts ? '#f96' : '#556'};font-size:10px;width:26px;text-align:right;">${pts ? `+${pts}` : ''}</span>
            <button data-p="${key}" data-d="1" ${up ? '' : 'disabled'} style="${BTN_SM}${up ? '' : BTN_DISABLED}width:22px;">+</button>
        </div>`;
    };
    const checkRow = (key, name, desc, points) => {
        const on = key in CHECKBOXES ? pressure[key] : pressure.rules.includes(key);
        // Two rules that fix different party sizes (Lone Wolf, the Three Musketeers) can't both be on.
        const clash = !on && CHALLENGES[key]?.partySize && fixedSize() && fixedSize() !== CHALLENGES[key].partySize;
        const can = !clash && (on || points === 0 || fits({ ...pressure, [key]: true }));
        return `<label style="display:flex;align-items:flex-start;gap:6px;margin:4px 0;cursor:${can ? 'pointer' : 'not-allowed'};opacity:${can ? 1 : 0.45};">
            <input type="checkbox" data-check="${key}" ${on ? 'checked' : ''} ${can ? '' : 'disabled'} style="margin-top:2px;">
            <span style="flex:1;"><span style="color:${on ? '#fc9' : '#bbc'};font-size:11px;font-weight:bold;">${esc(name)}</span>
            <span style="color:#889;font-size:10px;display:block;">${esc(desc)}</span></span>
            <span style="color:${points ? '#f96' : '#667'};font-size:10px;">${points ? `+${points}` : 'for fun'}</span></label>`;
    };

    const render = () => {
        const replay = code?.start ?? null;
        const fixed = fixedSize();
        partyMax = fixed ?? START_PARTY;
        partyMin = fixed ?? MIN_START_PARTY;
        // A rule just fixed the size: keep the picks and the random size inside it.
        if (picked.length > partyMax) picked.length = partyMax;
        randomSize = Math.max(partyMin, Math.min(partyMax, randomSize));
        const header = `<div style="color:#ffcc44;font-weight:bold;font-size:16px;margin-bottom:4px;">${c ? 'New Challenge Run' : replay ? 'Replay a Run Code' : 'New Run'}</div>
            <div style="color:#999;font-size:11px;margin-bottom:10px;">${replay ? 'Same seed, classes and settings as the run the code came from.'
        : `Choose ${fixed ? 'exactly' : 'up to'} ${partyMax} starting class${partyMax > 1 ? 'es' : ''}.${fixed ? '' : ' You\'ll meet recruits on the road, and the party can grow to six.'}`}</div>`;
        let html = '';
        if (c) {
            html += `<div style="margin-bottom:10px;padding:8px;border:1px solid #a7c;border-radius:4px;background:#1a1028;">
                <div style="color:#daf;font-weight:bold;font-size:12px;">⚑ Challenge: ${esc(c.name)}</div>
                <div style="color:#bab;font-size:11px;line-height:1.4;margin-top:2px;">${esc(c.desc)}</div>
                <div style="color:#887;font-size:10px;margin-top:4px;">No Rift Pressure on a challenge run. It earns renown as usual but can't go on the online leaderboard.
                Win it to add the ${esc(itemName(c.reward))} to the loot pool and to switch this rule on in any run.</div>
            </div>`;
        }
        if (hasSavedRun()) html += `<div style="color:#f99;font-size:11px;margin-bottom:8px;">${savedRunWarning()}</div>`;

        // Run codes (not for challenge runs: a code carries its own challenge).
        if (!c) {
            html += `<div style="display:flex;gap:4px;margin-bottom:6px;">
                <input data-code-text value="${esc(codeText)}" placeholder="Have a run code? RB1-…" spellcheck="false"
                    style="flex:1;min-width:0;background:#0c0c18;border:1px solid #447;color:#dde;font-family:monospace;font-size:11px;padding:4px 6px;">
                ${replay ? `<button data-code-clear style="${BTN_SM}">Clear</button>` : `<button data-code-load style="${BTN_SM}">Use code</button>`}
            </div>`;
            if (codeError) html += `<div style="color:#f99;font-size:11px;margin-bottom:6px;">${esc(codeError)}</div>`;
        }

        if (replay) {
            const ch = CHALLENGES[replay.challenge];
            html += `<div style="padding:8px;border:1px solid #47a;border-radius:4px;background:#0c1628;margin-bottom:8px;font-size:11px;line-height:1.6;color:#aac;">
                <div><b style="color:#9cf;">Party:</b> ${replay.jobs.map(jobLabel).join(', ')}</div>
                ${ch ? `<div><b style="color:#daf;">Challenge:</b> ${esc(ch.name)}</div>` : ''}
                <div><b style="color:#fc9;">Rift Pressure:</b> ${pressureHeat(replay.pressure)} points${pressureLines(replay.pressure).length ? ` · ${pressureLines(replay.pressure).map(esc).join(' · ')}` : ''}</div>
                ${replay.pressure.rules.length ? `<div><b style="color:#daf;">Rules:</b> ${replay.pressure.rules.map(r => esc(CHALLENGES[r]?.name ?? r)).join(', ')}</div>` : ''}
                <div><b style="color:#9c9;">Perks:</b> ${replay.perks.length ? replay.perks.map(k => esc(UNLOCKS[k]?.name ?? k)).join(', ') : 'none'}</div>
                ${code.sameVersion ? '' : '<div style="color:#f99;">This code is from a different version of the game, so the run won\'t match exactly.</div>'}
                <div style="color:#778;margin-top:4px;">A replayed run is just for fun: it may use classes and perks you don't own, so it earns no renown, isn't remembered in Feats and can't go on the leaderboard.</div>
            </div>`;
        } else if (pressure.random) {
            html += `<div style="color:#fc8;font-size:11px;margin:2px 0 6px;">Random Mode: your starting classes are rolled when you set out. How many heroes?</div>
                <div style="display:flex;gap:4px;margin-bottom:6px;">`;
            for (let n = partyMin; n <= partyMax; n++) {
                html += `<button data-size="${n}" style="${BTN}width:auto;margin:0;padding:4px 12px;${n === randomSize ? 'border:2px solid #7bf;background:#0a1830;color:#9cf;' : ''}">${n}</button>`;
            }
            html += `</div>`;
        } else {
            for (const job of jobsOfTier(1)) {
                const unlocked = owned.jobs.includes(job);
                const on = picked.includes(job);
                const kit = Object.keys(JOB_DATA[job].learnable).map(abilityName).join(', ');
                const lock = Object.keys(UNLOCKS).find(k => UNLOCKS[k].job === job);
                html += `<button data-job="${job}" ${unlocked ? '' : 'disabled'} style="${BTN}${unlocked ? '' : BTN_DISABLED}${on ? 'border:2px solid #7bf;background:#0a1830;' : ''}">
                    <div style="display:flex;justify-content:space-between;"><span style="font-weight:bold;color:${on ? '#9cf' : '#ddd'};">${on ? '✓ ' : ''}${jobLabel(job)}</span>
                    <span style="color:#888;font-size:10px;">${unlocked ? esc(JOB_DATA[job].role) : `🔒 ${lock ? unlockCost(profile, lock) : '?'} renown`}</span></div>
                    <div style="color:#778;font-size:10px;margin-top:2px;line-height:1.4;">${esc(kit)}</div>
                </button>`;
            }
        }
        const size = replay ? replay.jobs.length : pressure.random ? randomSize : picked.length;
        const ready = replay ? true : size >= partyMin && size <= partyMax;
        if (!replay && ready && size < START_PARTY) {
            html += `<div style="color:#fc8;font-size:11px;margin-top:6px;">Starting with ${size === 1 ? 'a lone hero' : `${size} members`} makes the road a lot harder, and earns +${Math.round(SMALL_PARTY_RENOWN[size] * 100)}% renown.</div>`;
        }

        // Rift Pressure: opens with the first win, and each win opens more.
        if (!c && !replay) {
            if (maxHeat > 0) {
                html += `<div style="display:flex;justify-content:space-between;align-items:baseline;margin:12px 0 2px;">
                    <span style="color:#fc8;font-size:10px;text-transform:uppercase;">Rift Pressure</span>
                    <span style="color:#f96;font-size:11px;">${heatNow()} / ${maxHeat} points</span></div>`;
                for (const key of Object.keys(SLIDERS)) html += sliderRow(key);
                for (const [key, cb] of Object.entries(CHECKBOXES)) html += checkRow(key, cb.name, cb.desc, cb.points);
                if (maxHeat < MAX_HEAT) html += `<div style="color:#667;font-size:10px;margin-top:3px;">Win a run with ${Math.max(0, maxHeat - HEAT_STEP + 1)} or more points to open more.</div>`;
            } else {
                html += `<div style="color:#667;font-size:10px;margin-top:10px;">Win a run to open Rift Pressure: harder settings for a higher score and more renown.</div>`;
            }
            if (won.length) {
                html += `<div style="color:#daf;font-size:10px;text-transform:uppercase;margin:10px 0 2px;">Challenge rules</div>`;
                for (const id of won) html += checkRow(id, CHALLENGES[id].name, CHALLENGES[id].desc, 0);
            }
        }

        const heat = replay ? pressureHeat(replay.pressure) : c ? 0 : heatNow();
        const scoreMult = heatMultiplier(heat);
        const renown = renownMultiplier(heat, ready ? size : START_PARTY);
        if (scoreMult > 1 || (renown > 1 && !replay)) {
            // A replay earns no renown (recordRun), so only its score is multiplied.
            html += `<div style="display:flex;align-items:flex-end;gap:6px;margin-top:8px;">
                <span style="color:#fc6;font-size:11px;">Score ×${fmt(scoreMult)}${replay ? '' : ` · Renown ×${fmt(renown)}`}</span>
                ${scoreMult > 1 ? '<canvas data-flame aria-hidden="true"></canvas>' : ''}</div>`;
        }
        const label = replay ? 'Replay this run' : pressure.random ? `Set out with ${size} random ${size === 1 ? 'hero' : 'heroes'}` : `Set out (${size}/${partyMax})`;
        const footer = `<button data-begin ${ready ? '' : 'disabled'} style="${BTN}${ready ? BTN_GOOD : BTN_DISABLED}margin:0;text-align:center;font-weight:bold;">${ready ? label : `Choose ${partyMin === partyMax ? partyMax : 'a class'} to begin (${size}/${partyMax})`}</button>`;
        const body = modal.show(html, { width: 480, header, footer, onClose: () => { modal.destroy(); onCancel?.(); }, view: 'new-run' });
        const flame = body.querySelector('[data-flame]');
        if (flame) mountHeatFlame(flame, scoreMult);

        body.querySelectorAll('[data-job]').forEach(b => b.addEventListener('click', () => {
            const job = b.dataset.job;
            const i = picked.indexOf(job);
            if (i >= 0) picked.splice(i, 1);
            else if (picked.length < partyMax) picked.push(job);
            render();
        }));
        body.querySelectorAll('[data-size]').forEach(b => b.addEventListener('click', () => { randomSize = Number(b.dataset.size); render(); }));
        body.querySelectorAll('[data-p]').forEach(b => b.addEventListener('click', () => {
            const key = b.dataset.p;
            const next = sanitizePressure({ ...pressure, [key]: pressure[key] + Number(b.dataset.d) }, won);
            if (next[key] < pressure[key] || fits(next)) { pressure = next; render(); }
        }));
        body.querySelectorAll('[data-check]').forEach(b => b.addEventListener('change', () => {
            const key = b.dataset.check;
            const next = key in CHECKBOXES
                ? { ...pressure, [key]: b.checked }
                : { ...pressure, rules: b.checked ? [...pressure.rules, key] : pressure.rules.filter(r => r !== key) };
            if (!b.checked || fits(next)) pressure = sanitizePressure(next, won);
            render();
        }));
        const input = body.querySelector('[data-code-text]');
        input?.addEventListener('input', () => { codeText = input.value; });
        body.querySelector('[data-code-load]')?.addEventListener('click', () => {
            const res = decodeRunCode(codeText);
            codeError = res.error ?? '';
            code = res.error ? null : res;
            render();
        });
        body.querySelector('[data-code-clear]')?.addEventListener('click', () => { code = null; codeText = ''; codeError = ''; render(); });

        body.querySelector('[data-begin]')?.addEventListener('click', () => {
            let run;
            if (replay) {
                run = RunState.create({ jobs: replay.jobs, options: optionsFromCode(replay), seed: replay.seed });
            } else {
                if (size < partyMin || size > partyMax) return;
                const seed = randomSeed();
                const options = runOptions(profile, { noUpgrades: !c && pressure.noUpgrades });
                const jobs = pressure.random && !c ? RunState.randomJobs(seed, options.jobs, size) : [...picked];
                run = RunState.create({ jobs, seed, options: { ...options, pressure: c ? null : pressure, challenge: c ? challenge : null } });
            }
            run.save();
            // Step through the rift into the first act.
            riftTransition({ skinManager, onMidpoint: () => {
                modal.destroy();
                onStart?.();
                launch(containerEl, skinManager, run, onExit);
            } });
        });
    };
    render();
}

const fmt = (n) => n.toFixed(2).replace(/\.?0+$/, '');

// Shows today's daily run (its date, classes and rules); on confirm, starts it in containerEl.
// The day's one attempt is used as soon as the run starts. Callbacks as for newRun.
export function dailyRun(containerEl, skinManager, { onStart, onExit, onCancel }) {
    const date = dailyDate();
    if (dailyPlayed(date)) { onCancel?.(); return; }
    const modal = new Modal(1200);
    const jobs = dailyJobs(date);
    let html = `<div style="color:#ffcc44;font-weight:bold;font-size:16px;margin-bottom:4px;">Daily Run · ${esc(dailyLabel(date))}</div>
        <div style="color:#aab;font-size:11px;line-height:1.5;margin-bottom:10px;">Every player gets the same run today: the same map, fights and rewards, with the same starting party.
        Unlocks and Rift Pressure don't apply. You get <b style="color:#fc8;">one attempt</b>, and it counts as soon as you set out.</div>
        <div style="color:#fc8;font-size:10px;text-transform:uppercase;margin:6px 0 4px;">Today's party</div>`;
    for (const job of jobs) {
        const kit = Object.keys(JOB_DATA[job].learnable).map(abilityName).join(', ');
        html += `<div style="${BTN}cursor:default;">
            <div style="display:flex;justify-content:space-between;"><span style="font-weight:bold;color:#ddd;">${jobLabel(job)}</span>
            <span style="color:#888;font-size:10px;">${esc(JOB_DATA[job].role)}</span></div>
            <div style="color:#778;font-size:10px;margin-top:2px;line-height:1.4;">${esc(kit)}</div></div>`;
    }
    if (hasSavedRun()) html += `<div style="color:#f99;font-size:11px;margin:8px 0;">${savedRunWarning()}</div>`;
    html += `<div style="color:#778;font-size:10px;margin:6px 0;">Finish (win or lose) to post your score on today's daily leaderboard. A new daily starts at midnight Eastern Time.</div>
        <button data-begin style="${BTN}${BTN_GOOD}text-align:center;font-weight:bold;">Set out</button>`;
    const body = modal.show(html, { width: 480, onClose: () => { modal.destroy(); onCancel?.(); }, view: 'daily-run' });
    body.querySelector('[data-begin]').addEventListener('click', () => {
        // The day may have turned over while this was open: that day's run is a different one.
        if (dailyDate() !== date || dailyPlayed(date)) { modal.destroy(); onCancel?.(); return; }
        const run = createDailyRun(date);
        markDailyStarted(date);
        run.save();
        riftTransition({ skinManager, onMidpoint: () => {
            modal.destroy();
            onStart?.();
            launch(containerEl, skinManager, run, onExit);
        } });
    });
}

export function showUnlocks(onClose) {
    const profile = loadProfile();
    const modal = new Modal(1200);
    const render = () => {
        const s = profile.stats;
        let html = `<div style="color:#ffcc44;font-weight:bold;font-size:16px;margin-bottom:4px;">Unlocks</div>
            <div style="color:#fc6;margin-bottom:2px;">${profile.renown} renown</div>
            <div style="color:#777;font-size:10px;margin-bottom:10px;">Runs ${s.runs} · Wins ${s.wins} · Best: act ${s.bestAct || '-'}, ${s.bestFloor} floors<br>Earn renown by climbing floors, beating elites and bosses, and winning runs.</div>`;
        const heat = profile.stats.maxHeat ?? 0;
        html += `<div style="color:#f96;font-size:11px;margin-bottom:8px;">${heat
            ? `Rift Pressure open: up to ${heat} of ${MAX_HEAT} points. Win with more to open more.`
            : 'Win a run to open Rift Pressure: harder settings for a higher score and more renown.'}</div>`;
        const groups = [
            ['Classes', ([, u]) => u.job],
            ['Run perks', ([, u]) => !u.job && !u.backdrop],
            ['Title backdrops', ([, u]) => u.backdrop],
        ];
        for (const [title, test] of groups) {
        html += `<div style="color:#fc8;font-size:10px;text-transform:uppercase;margin:10px 0 4px;">${title}</div>`;
        if (title === 'Classes') html += `<div style="color:#889;font-size:10px;margin:-2px 0 4px;">All classes cost the same. Each one you unlock raises the price of the rest.</div>`;
        for (const [key, u] of Object.entries(UNLOCKS).filter(test)) {
            const owned = hasUnlock(profile, key);
            const can = canBuyUnlock(profile, key);
            const needs = u.requires && !hasUnlock(profile, u.requires) ? ` · needs ${UNLOCKS[u.requires].name}` : '';
            html += `<button data-buy="${key}" ${can ? '' : 'disabled'} style="${BTN}${owned ? BTN_GOOD : can ? BTN_GOLD : BTN_DISABLED}">
                <div style="display:flex;justify-content:space-between;"><span style="font-weight:bold;">${owned ? '✓ ' : ''}${esc(u.name)}</span>
                <span style="font-size:10px;">${owned ? 'owned' : `${unlockCost(profile, key)} renown${needs}`}</span></div>
                <div style="color:#889;font-size:10px;margin-top:2px;">${esc(u.desc)}</div>
            </button>`;
        }
        }
        const body = modal.show(html, { width: 480, onClose: () => { modal.destroy(); onClose?.(); }, view: 'unlocks' });
        body.querySelectorAll('[data-buy]').forEach(b => b.addEventListener('click', () => {
            if (buyUnlock(profile, b.dataset.buy)) { saveProfile(profile); render(); }
        }));
    };
    render();
}
