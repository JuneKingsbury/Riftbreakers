// Run codes: a short code, like RB1-K7QF-29XA-M4TD-..., that replays a run exactly as it
// started: the seed, the starting classes in order, every Rift Pressure setting, the challenge,
// and the bought perks and earned items that shape its rolls. Shown on the run screen and in
// Feats, and entered on the New Run screen.
//
// A run started from a code is just for fun (profile.recordRun): it may use classes and perks
// the player doesn't own, and it can't go on the leaderboard.
//
// The same code gives the same map, fights, battlefields, rewards, shops, events and recruits.
// Battles still play out on their own rolls (dodges, crits, shove chances), and the run follows
// whatever choices the player makes. It must be the same game version too: the code carries a
// fingerprint of the content (contentHash), and a mismatch is reported instead of silently
// giving a different run.
//
// Layout (bytes, then Crockford base32 in groups of four):
//   0      format (CODE_FORMAT)
//   1-4    seed (uint32, big-endian)
//   5-6    content fingerprint
//   7      enemy(2) elite(2) boss(2) prices(2)
//   8      lean(2) recruits(2) noUpgrades(1) random(1) -(2)
//   9      party size(3) challenge(5: index in CHALLENGES + 1, 0 = none)
//   10..   one byte per starting class (index in CODE_JOBS)
//   then   rules (2 bytes: CHALLENGES order), perks (2 bytes: CODE_PERKS order),
//          earned items (2 bytes: CODE_ITEMS order), checksum (1 byte)
// CODE_JOBS, CODE_PERKS and CODE_ITEMS are append-only; the fingerprint covers the classes.
// Each bit list holds at most CODE_LIST_BITS entries (a test keeps them inside it).
import { JOB_DATA } from '../content/jobs.js';
import { EQUIPMENT } from '../tactical/data/equipment.js';
import { RELICS } from './data/relics.js';
import { EVENTS } from './data/events.js';
import { REALMS } from './data/realms.js';
import { CHALLENGES, COLLECTION_REWARDS, UNLOCKS, runOptions } from './profile.js';
import { SLIDERS, sanitizePressure } from './pressure.js';

export const CODE_FORMAT = 1;
export const CODE_LIST_BITS = 16;
const PREFIX = 'RB';
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';   // Crockford: no I, L, O, U

// Bought perks that change what a run rolls or gives (classes and backdrops aside).
export const CODE_PERKS = ['purse_1', 'purse_2', 'veterans', 'heirloom', 'drillmaster', 'recruiter', 'fine_wares', 'relic_lore',
    'second_wind', 'travelers_pack', 'masterwork', 'haggler', 'relic_codex', 'scouts_report', 'tacticians_codex'];
// Items found only once earned (collection rewards, won challenges).
export const CODE_ITEMS = [
    ...Object.values(COLLECTION_REWARDS).map(r => r.item).filter(Boolean),
    ...Object.values(CHALLENGES).map(c => c.reward),
];
// Every class a code can start with, in content order.
export const CODE_JOBS = Object.keys(JOB_DATA).filter(j => JOB_DATA[j].tier === 1 && JOB_DATA[j].learnable);
const CHALLENGE_IDS = Object.keys(CHALLENGES);

/** A 16-bit fingerprint of the content a seed rolls from (FNV-1a over the content keys). */
export function contentHash() {
    const text = [Object.keys(JOB_DATA), Object.keys(EQUIPMENT), Object.keys(RELICS), Object.keys(EVENTS), Object.keys(REALMS), CODE_PERKS, CODE_ITEMS]
        .map(list => list.join(',')).join('|');
    let h = 0x811C9DC5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
    return (h ^ (h >>> 16)) & 0xFFFF;
}

const bits = (list, all) => all.reduce((m, k, i) => (list?.includes(k) ? m | (1 << i) : m), 0);
const fromBits = (m, all) => all.filter((_, i) => m & (1 << i));
const two = (m) => [(m >>> 8) & 0xFF, m & 0xFF];
const word = (bytes, i) => (bytes[i] << 8) | bytes[i + 1];
const checksum = (bytes) => bytes.reduce((s, b, i) => (s + b * (i + 1)) & 0xFF, 0x5A);

function toBase32(bytes) {
    let out = '', acc = 0, n = 0;
    for (const b of bytes) {
        acc = (acc << 8) | b; n += 8;
        while (n >= 5) { out += ALPHABET[(acc >>> (n - 5)) & 31]; n -= 5; }
        acc &= (1 << n) - 1;
    }
    if (n > 0) out += ALPHABET[(acc << (5 - n)) & 31];
    return out;
}

function fromBase32(text) {
    const bytes = [];
    let acc = 0, n = 0;
    for (const ch of text) {
        const v = ALPHABET.indexOf(ch);
        if (v < 0) return null;
        acc = (acc << 5) | v; n += 5;
        if (n >= 8) { bytes.push((acc >>> (n - 8)) & 0xFF); n -= 8; acc &= (1 << n) - 1; }
    }
    return bytes;
}

/**
 * The code for a run's start.
 * @param {{ seed: number, jobs: string[], pressure?: object, challenge?: string|null,
 *           perks?: string[], featItems?: string[] }} start
 */
export function encodeRunCode({ seed, jobs, pressure, challenge = null, perks = [], featItems = [] }) {
    const p = sanitizePressure(pressure, CHALLENGE_IDS);
    const hash = contentHash();
    const c = CHALLENGE_IDS.indexOf(challenge) + 1;
    const bytes = [
        CODE_FORMAT,
        (seed >>> 24) & 0xFF, (seed >>> 16) & 0xFF, (seed >>> 8) & 0xFF, seed & 0xFF,
        hash >>> 8, hash & 0xFF,
        (p.enemy << 6) | (p.elite << 4) | (p.boss << 2) | p.prices,
        (p.lean << 6) | (p.recruits << 4) | (p.noUpgrades ? 8 : 0) | (p.random ? 4 : 0),
        (jobs.length << 5) | c,
        ...jobs.map(j => Math.max(0, CODE_JOBS.indexOf(j))),
        ...two(bits(p.rules, CHALLENGE_IDS)),
        ...two(bits(perks, CODE_PERKS)),
        ...two(bits(featItems, CODE_ITEMS)),
    ];
    bytes.push(checksum(bytes));
    const body = toBase32(bytes);
    return [PREFIX + CODE_FORMAT, ...body.match(/.{1,4}/g)].join('-');
}

/**
 * Reads a code (any case, spaces and dashes ignored; O read as 0, I and L as 1, as Crockford
 * base32 allows). Returns { start, sameVersion } or { error } with a message for the player.
 * `start` is what encodeRunCode took.
 */
export function decodeRunCode(text) {
    const clean = String(text ?? '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    if (!clean.startsWith(PREFIX)) return { error: 'Run codes start with RB.' };
    const format = Number(clean[PREFIX.length]);
    if (format !== CODE_FORMAT) return { error: 'That run code is from a different version of the game.' };
    const bytes = fromBase32(clean.slice(PREFIX.length + 1));
    if (!bytes || bytes.length < 15) return { error: 'That isn\'t a complete run code.' };
    const n = bytes[9] >>> 5;
    const end = 10 + n + 6;
    if (n < 1 || n > 3 || bytes.length < end + 1 || bytes[0] !== CODE_FORMAT || checksum(bytes.slice(0, end)) !== bytes[end]) {
        return { error: 'That run code has a typo in it.' };
    }
    const seed = ((bytes[1] << 24) | (bytes[2] << 16) | (bytes[3] << 8) | bytes[4]) >>> 0;
    const jobs = bytes.slice(10, 10 + n).map(i => CODE_JOBS[i]);
    if (jobs.some(j => !j)) return { error: 'That run code names a class this version doesn\'t have.' };
    const c = bytes[9] & 31;
    const max = (k) => SLIDERS[k].points.length - 1;
    const pressure = sanitizePressure({
        enemy: bytes[7] >>> 6, elite: (bytes[7] >>> 4) & 3, boss: Math.min(max('boss'), (bytes[7] >>> 2) & 3), prices: Math.min(max('prices'), bytes[7] & 3),
        lean: Math.min(max('lean'), bytes[8] >>> 6), recruits: (bytes[8] >>> 4) & 3, noUpgrades: !!(bytes[8] & 8), random: !!(bytes[8] & 4),
        rules: fromBits(word(bytes, 10 + n), CHALLENGE_IDS),
    }, CHALLENGE_IDS);
    return {
        start: {
            seed, jobs, pressure,
            challenge: CHALLENGE_IDS[c - 1] ?? null,
            perks: fromBits(word(bytes, 12 + n), CODE_PERKS),
            featItems: fromBits(word(bytes, 14 + n), CODE_ITEMS),
        },
        sameVersion: ((bytes[5] << 8) | bytes[6]) === contentHash(),
    };
}

/**
 * The run options a code's start plays with: exactly its perks and earned items, and every
 * starting class open (the player may not own them), marked fromCode so it counts for nothing.
 */
export function optionsFromCode(start) {
    const options = runOptions({ unlocked: start.perks.filter(k => UNLOCKS[k]), rewards: [], challenges: {} });
    return {
        ...options,
        jobs: [...CODE_JOBS],
        featItems: [...start.featItems],
        perks: [...start.perks],
        pressure: start.pressure,
        challenge: start.challenge,
        fromCode: true,
    };
}
