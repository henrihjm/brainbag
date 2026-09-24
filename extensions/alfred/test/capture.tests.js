// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

'use strict';

// Named *.tests.js so the root Vitest suite doesn't pick these up; run with
// `npm test` in extensions/alfred.

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  splitCapture,
  writeNoteInvocation,
  captureMessage,
  emptyCaptureMessage,
  failureMessage,
} = require('../scripts/capture.js');
const { previewItem, previewPayload } = require('../scripts/capture-filter.js');

test('splitCapture: first line is the title, the rest the body', () => {
  assert.deepEqual(
    splitCapture('Fencing tokens\nwhy distributed locks need them'),
    { title: 'Fencing tokens', content: 'why distributed locks need them' },
  );
});

test('splitCapture: a single line is all title, empty body', () => {
  assert.deepEqual(splitCapture('Just a thought'), { title: 'Just a thought', content: '' });
});

test('splitCapture: trims padding on title and body', () => {
  assert.deepEqual(splitCapture('  Padded  \n  body text  '), {
    title: 'Padded',
    content: 'body text',
  });
});

test('writeNoteInvocation pins the bm exec contract', () => {
  assert.deepEqual(
    writeNoteInvocation('/opt/homebrew/bin/bm', {
      title: 'Distributed locks',
      folder: 'inbox',
      content: 'why they exist',
    }),
    {
      file: '/opt/homebrew/bin/bm',
      args: ['tool', 'write-note', '--title', 'Distributed locks', '--folder', 'inbox', '--content', 'why they exist'],
    },
  );
});

test('captureMessage: created and updated name the action and permalink', () => {
  assert.equal(
    captureMessage({ action: 'created', permalink: 'main/inbox/fencing-tokens' }),
    'Note created · main/inbox/fencing-tokens',
  );
  assert.equal(
    captureMessage({ action: 'updated', permalink: 'main/inbox/fencing-tokens' }),
    'Note updated · main/inbox/fencing-tokens',
  );
});

test('captureMessage: conflict says the existing note is opened, not overwritten', () => {
  const msg = captureMessage({ action: 'conflict', permalink: 'main/inbox/fencing-tokens' });
  assert.match(msg, /Already exists/);
  assert.match(msg, /main\/inbox\/fencing-tokens/);
});

test('empty and failure messages speak', () => {
  assert.match(emptyCaptureMessage(), /Nothing to capture/);
  const msg = failureMessage('store wedged');
  assert.match(msg, /Couldn't file the note/);
  assert.match(msg, /clipboard/);
  assert.match(msg, /store wedged/);
});

// End-to-end through the real binary path: a fake bm records the argv it was
// called with, then answers like bm 0.23.2 does.
function makeFakeBm(dir, response) {
  const fakeBm = path.join(dir, 'bm');
  fs.writeFileSync(
    fakeBm,
    `#!/bin/sh\nprintf '%s\\n' "$@" >> "$BB_ARGFILE"\ncat <<'JSON'\n${JSON.stringify(response)}\nJSON\n`,
  );
  fs.chmodSync(fakeBm, 0o755);
  return fakeBm;
}

test('capture.js execs bm tool write-note with the contracted argv', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-fake-capture-'));
  const argfile = path.join(dir, 'args');
  const fakeBm = makeFakeBm(dir, {
    title: 'Fencing tokens',
    permalink: 'main/inbox/fencing-tokens',
    file_path: '/tmp/fencing-tokens.md',
    action: 'created',
  });

  const stdout = execFileSync(
    'node',
    ['scripts/capture.js', 'Fencing tokens\nwhy distributed locks need them'],
    {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, BB_BM_PATH: fakeBm, BB_ARGFILE: argfile },
      encoding: 'utf8',
    },
  );

  assert.match(stdout, /created/);
  assert.match(stdout, /main\/inbox\/fencing-tokens/);

  const argv = fs.readFileSync(argfile, 'utf8').trim().split('\n');
  assert.deepEqual(argv, [
    'tool',
    'write-note',
    '--title',
    'Fencing tokens',
    '--folder',
    'inbox',
    '--content',
    'why distributed locks need them',
  ]);
});

// A conflict is a handled state, not an error: the message announces the open.
test('capture.js reports a conflict and exits 0', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-fake-conflict-'));
  const fakeBm = makeFakeBm(dir, {
    title: 'Fencing tokens',
    permalink: 'main/inbox/fencing-tokens',
    file_path: '/tmp/fencing-tokens.md',
    action: 'conflict',
  });

  const stdout = execFileSync('node', ['scripts/capture.js', 'Fencing tokens'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, BB_BM_PATH: fakeBm, BB_ARGFILE: path.join(dir, 'args') },
    encoding: 'utf8',
  });

  assert.match(stdout, /Already exists/);
});

// The bb Script Filter previews what ↩ will file — without calling bm.
test('previewItem shows the parsed title as the item title', () => {
  const item = previewItem('Fencing tokens\nwhy distributed locks need them');
  assert.equal(item.title, 'Fencing tokens');
  assert.equal(item.arg, 'Fencing tokens\nwhy distributed locks need them');
  assert.equal(item.valid, true);
  assert.match(item.subtitle, /inbox/);
});

test('previewItem honors BB_DEFAULT_FOLDER in its subtitle', () => {
  const original = process.env.BB_DEFAULT_FOLDER;
  process.env.BB_DEFAULT_FOLDER = 'journal';
  try {
    const item = previewItem('just a thought');
    assert.match(item.subtitle, /journal/);
  } finally {
    if (original === undefined) delete process.env.BB_DEFAULT_FOLDER;
    else process.env.BB_DEFAULT_FOLDER = original;
  }
});

test('previewPayload carries cache.loosereload and one item', () => {
  const payload = previewPayload('hello');
  assert.equal(payload.items.length, 1);
  assert.deepEqual(payload.cache, { loosereload: true });
});

// Empty-query state: Alfred runs the filter with an empty query only when
// the user erases; the hint item must not be actionable.
test('empty preview renders a non-actionable hint item', () => {
  const item = previewItem('   ');
  assert.equal(item.valid, false);
  assert.match(item.title, /Capture a note/);
  const payload = previewPayload('');
  assert.equal(payload.items.length, 1);
  assert.deepEqual(payload.cache, { loosereload: true });
});

// The Script Filter prints Alfred JSON even when the query is empty.
test('capture-filter.js prints spec-shaped JSON on stdout', () => {
  const stdout = execFileSync('node', ['scripts/capture-filter.js', 'hello world'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env },
    encoding: 'utf8',
  });
  const payload = JSON.parse(stdout);
  assert.equal(payload.items[0].title, 'hello world');
  assert.equal(payload.items[0].valid, true);
  assert.deepEqual(payload.cache, { loosereload: true });
});
