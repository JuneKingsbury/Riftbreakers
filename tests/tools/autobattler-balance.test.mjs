// The arena balance tool runs end to end (tiny sample sizes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOL = fileURLToPath(new URL('../../tools/autobattler-balance.mjs', import.meta.url));
const run = (...args) => execFileSync(process.execPath, ['--no-warnings', TOOL, ...args], { encoding: 'utf8' });

test('gauntlet mode plays whole runs and reports JSON', () => {
    const out = JSON.parse(run('--mode', 'gauntlet', '--battles', '2', '--json'));
    assert.equal(out.length, 2);
    for (const r of out) assert.ok(r.rounds >= 1 && r.trophies >= 0);
});

test('traits mode reports every faction', () => {
    const out = JSON.parse(run('--mode', 'traits', '--battles', '1', '--json'));
    assert.equal(out.length, 7);
});
