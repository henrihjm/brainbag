// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

'use strict';

// Named *.tests.js so the root Vitest suite doesn't pick these up; run with
// `npm test` in extensions/alfred. The Script Filter item shape here is the
// one pinned by the spec's Alfred JSON example.

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  folderOf,
  formatScore,
  resultToItem,
  searchPayload,
  emptyQueryPayload,
  noResultsPayload,
  bmNotFoundPayload,
  bmErrorPayload,
} = require('../scripts/search.js');

// Fixture mirrors the spec's example item (bm 0.23.2 search-notes --json shape).
const FIXTURE = {
  title: 'Distributed locks',
  score: 0.81,
  permalink: 'main/inbox/distributed-locks',
  file_path: '/Users/henri/basic-memory/main/inbox/distributed-locks.md',
  matched_chunk: ' fencing tokens ',
};

test('folderOf strips the slug from a project-prefixed permalink', () => {
  assert.equal(folderOf('main/inbox/distributed-locks'), 'main/inbox');
  assert.equal(folderOf('main/journal'), 'main');
  assert.equal(folderOf('bare-slug'), '');
  assert.equal(folderOf(undefined), '');
});

test('formatScore renders two decimals', () => {
  assert.equal(formatScore(0.81), '0.81');
  assert.equal(formatScore(1), '1.00');
  assert.equal(formatScore('0.42'), '0.42');
});

test('resultToItem shapes the spec JSON exactly', () => {
  assert.deepEqual(resultToItem(FIXTURE), {
    uid: 'main/inbox/distributed-locks',
    title: 'Distributed locks',
    subtitle: 'main/inbox · 0.81 · matched: “fencing tokens”',
    arg: '/Users/henri/basic-memory/main/inbox/distributed-locks.md',
    variables: { BB_PERMALINK: 'main/inbox/distributed-locks' },
    mods: { cmd: { subtitle: 'Reveal in Finder' } },
  });
});

test('searchPayload carries cache.loosereload for Alfred 5.5+', () => {
  assert.deepEqual(searchPayload([FIXTURE]), {
    items: [resultToItem(FIXTURE)],
    cache: { loosereload: true },
  });
});

test('empty query renders a start hint', () => {
  const payload = emptyQueryPayload();
  assert.equal(payload.items.length, 1);
  assert.equal(payload.items[0].valid, false);
  assert.deepEqual(payload.cache, { loosereload: true });
});

test('empty results render "No notes match" plus a capture hint', () => {
  const payload = noResultsPayload('zzz-nothing');
  assert.equal(payload.items.length, 2);
  assert.match(payload.items[0].title, /No notes match/);
  assert.match(payload.items[1].title, /bb/);
  for (const item of payload.items) assert.equal(item.valid, false);
});

test('bm-not-found error item names the searched paths and BB_BM_PATH', () => {
  const payload = bmNotFoundPayload(['/usr/local/bin/bm', '/opt/homebrew/bin/bm']);
  assert.equal(payload.items.length, 1);
  const item = payload.items[0];
  assert.match(item.title, /bm not found/);
  assert.match(item.subtitle, /\/usr\/local\/bin\/bm/);
  assert.match(item.subtitle, /BB_BM_PATH/);
  assert.equal(item.valid, false);
  assert.deepEqual(payload.cache, { loosereload: true });
});

test('bm errors render an error item', () => {
  const payload = bmErrorPayload('Search failed', 'wedge');
  assert.match(payload.items[0].title, /Search failed/);
  assert.equal(payload.items[0].valid, false);
});

// End-to-end through the real binary path: search.js resolves bm via
// BB_BM_PATH, execs it with the query, and prints spec-shaped JSON.
test('search.js shells the resolved bm and renders spec-shaped items', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-fake-bm-'));
  const fakeBm = path.join(dir, 'bm');
  fs.writeFileSync(
    fakeBm,
    `#!/bin/sh\ncat <<'JSON'\n${JSON.stringify({ results: [FIXTURE] })}\nJSON\n`,
  );
  fs.chmodSync(fakeBm, 0o755);

  const stdout = execFileSync('node', [path.join('scripts', 'search.js'), 'fencing'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, BB_BM_PATH: fakeBm },
    encoding: 'utf8',
  });

  const payload = JSON.parse(stdout);
  assert.deepEqual(payload.cache, { loosereload: true });
  const item = payload.items[0];
  assert.equal(item.uid, 'main/inbox/distributed-locks');
  assert.equal(item.title, 'Distributed locks');
  assert.equal(item.arg, FIXTURE.file_path);
  assert.equal(item.variables.BB_PERMALINK, 'main/inbox/distributed-locks');
  assert.equal(item.mods.cmd.subtitle, 'Reveal in Finder');
});

// Empty queries must short-circuit: no bm resolution, just the hint item.
test('search.js with an empty query shows the start hint without shelling out', () => {
  const stdout = execFileSync('node', [path.join('scripts', 'search.js'), ''], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, BB_BM_PATH: '/definitely/missing/bm' },
    encoding: 'utf8',
  });
  const payload = JSON.parse(stdout);
  assert.equal(payload.items.length, 1);
  assert.equal(payload.items[0].valid, false);
  assert.deepEqual(payload.cache, { loosereload: true });
});
