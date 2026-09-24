// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

'use strict';

// Shared bm-binary resolution — the Alfred twin of the Raycast core resolver
// (spec: shared invocation contract). Launcher-spawned processes inherit a
// minimal environment, so resolution lives here and never assumes a
// shell-profile PATH.

const fs = require('fs');
const os = require('os');

// The installer's uv tool target first, then Homebrew (Apple Silicon), then
// Homebrew (Intel) / manual installs. Overridable per launcher via BB_BM_PATH.
const PATH_CANDIDATES = ['~/.local/bin', '/opt/homebrew/bin', '/usr/local/bin'];

function expandTilde(p) {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return `${os.homedir()}${p.slice(1)}`;
  return p;
}

/**
 * Resolve the `bm` binary. An existing BB_BM_PATH override wins; otherwise the
 * well-known candidates are probed in order. A missing override falls through
 * to auto-detection rather than hard-failing.
 *
 * @param {{ explicitPath?: string, existsSync?: (p: string) => boolean }} [opts]
 * @returns {{ ok: true, path: string, searched: string[] }
 *          | { ok: false, searched: string[] }}
 */
function resolveBm({ explicitPath, existsSync = fs.existsSync } = {}) {
  const searched = [];
  if (explicitPath) {
    const expanded = expandTilde(explicitPath);
    searched.push(expanded);
    if (existsSync(expanded)) return { ok: true, path: expanded, searched };
  }
  for (const candidate of PATH_CANDIDATES) {
    const full = `${expandTilde(candidate)}/bm`;
    searched.push(full);
    if (existsSync(full)) return { ok: true, path: full, searched };
  }
  return { ok: false, searched };
}

// Error copy for the "bm not found" surface: names the paths probed and the
// variable that fixes it (spec failure-state table).
function bmNotFoundMessage(searched) {
  return `Searched ${searched.join(', ')} — set the BB_BM_PATH workflow variable to your bm binary.`;
}

module.exports = { PATH_CANDIDATES, expandTilde, resolveBm, bmNotFoundMessage };
