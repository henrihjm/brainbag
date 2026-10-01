// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

'use strict';

// Named *.tests.js (not *.test.js) so the root Vitest suite (`npm test` at
// the repo root) doesn't pick up node:test files. Run with `npm test` here.

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const { PATH_CANDIDATES, expandTilde, resolveBm, bmNotFoundMessage } = require('../scripts/resolve.js');

test('PATH_CANDIDATES match the shared invocation contract', () => {
  assert.deepEqual([...PATH_CANDIDATES], ['~/.local/bin', '/opt/homebrew/bin', '/usr/local/bin']);
});

test('expandTilde expands ~ and ~/ prefixes', () => {
  assert.equal(expandTilde('~/bin/bm'), `${os.homedir()}/bin/bm`);
  assert.equal(expandTilde('~'), os.homedir());
  assert.equal(expandTilde('/usr/local/bin'), '/usr/local/bin');
});

test('resolveBm probes candidates in contract order', () => {
  const probed = [];
  const resolved = resolveBm({
    existsSync: (p) => {
      probed.push(p);
      return p === '/opt/homebrew/bin/bm';
    },
  });
  assert.equal(resolved.ok, true);
  assert.equal(resolved.path, '/opt/homebrew/bin/bm');
  assert.deepEqual(probed, [`${os.homedir()}/.local/bin/bm`, '/opt/homebrew/bin/bm']);
});

test('resolveBm reports every searched path when bm is absent', () => {
  const resolved = resolveBm({ existsSync: () => false });
  assert.equal(resolved.ok, false);
  assert.deepEqual(resolved.searched, [
    `${os.homedir()}/.local/bin/bm`,
    '/opt/homebrew/bin/bm',
    '/usr/local/bin/bm',
  ]);
});

test('an existing BB_BM_PATH override wins over candidates', () => {
  const probed = [];
  const home = os.homedir();
  const resolved = resolveBm({
    explicitPath: '~/custom-bm',
    existsSync: (p) => {
      probed.push(p);
      return p === `${home}/custom-bm`;
    },
  });
  assert.equal(resolved.ok, true);
  assert.equal(resolved.path, `${home}/custom-bm`);
  assert.deepEqual(probed, [`${home}/custom-bm`]);
});

test('a missing BB_BM_PATH override falls through to candidates', () => {
  const resolved = resolveBm({
    explicitPath: '/nope/bm',
    existsSync: (p) => p === '/usr/local/bin/bm',
  });
  assert.equal(resolved.ok, true);
  assert.equal(resolved.path, '/usr/local/bin/bm');
});

test('bmNotFoundMessage names the searched paths and the override variable', () => {
  const msg = bmNotFoundMessage(['/a/bm', '/b/bm']);
  assert.match(msg, /\/a\/bm/);
  assert.match(msg, /\/b\/bm/);
  assert.match(msg, /BB_BM_PATH/);
});
