// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

'use strict';

// `bbs` Script Filter — searches the basic-memory store via `bm tool
// search-notes --json` and renders Alfred Script Filter JSON (Alfred 5.5+,
// cache.loosereload). The item shape is pinned by the spec's Alfred JSON
// example: uid/permalink, folder · score · matched_chunk subtitle,
// file_path arg, BB_PERMALINK variable, cmd-mod Reveal in Finder.

const { execFile } = require('child_process');
const { resolveBm, bmNotFoundMessage } = require('./resolve.js');

// Alfred 5.5+ looser cache reload, emitted on every response (spec JSON).
const LOOSE_CACHE = { loosereload: true };

function folderOf(permalink) {
  const parts = String(permalink || '').split('/');
  return parts.length > 1 ? parts.slice(0, -1).join('/') : '';
}

function formatScore(score) {
  const n = Number(score);
  return Number.isFinite(n) ? n.toFixed(2) : String(score);
}

function resultToItem(result) {
  const parts = [folderOf(result.permalink), formatScore(result.score)];
  const chunk = String(result.matched_chunk || '').trim();
  if (chunk) parts.push(`matched: “${chunk}”`);
  return {
    uid: result.permalink,
    title: result.title,
    subtitle: parts.filter(Boolean).join(' · '),
    arg: result.file_path,
    variables: { BB_PERMALINK: result.permalink },
    mods: { cmd: { subtitle: 'Reveal in Finder' } },
  };
}

function searchPayload(results) {
  return { items: results.map(resultToItem), cache: LOOSE_CACHE };
}

// Empty query: no bm call, just orientation (what to type, where capture lives).
function emptyQueryPayload() {
  return {
    items: [{
      title: 'Search your notes',
      subtitle: 'Type to search the brainbag store — ↩ opens the note',
      arg: '',
      valid: false,
    }],
    cache: LOOSE_CACHE,
  };
}

// Empty results: the search total from fuzzy matching is unreliable (spec R1),
// so the list itself is the message — plus the capture hint from the spec.
function noResultsPayload(query) {
  return {
    items: [
      {
        title: 'No notes match',
        subtitle: `Nothing in the store for “${query}”`,
        arg: '',
        valid: false,
      },
      {
        title: 'Tip: bb <text> captures it as a note',
        subtitle: 'Press esc, then type bb followed by the note text',
        arg: '',
        valid: false,
      },
    ],
    cache: LOOSE_CACHE,
  };
}

function bmNotFoundPayload(searched) {
  return {
    items: [{
      title: 'bm not found',
      subtitle: bmNotFoundMessage(searched),
      arg: '',
      valid: false,
    }],
    cache: LOOSE_CACHE,
  };
}

function bmErrorPayload(title, detail) {
  return {
    items: [{
      title,
      subtitle: detail,
      arg: '',
      valid: false,
    }],
    cache: LOOSE_CACHE,
  };
}

function firstLine(text) {
  return String(text || '').trim().split('\n')[0];
}

function emit(payload) {
  process.stdout.write(JSON.stringify(payload));
}

// Script Filters must always print a valid JSON response — every failure is
// rendered as an error item, never a bare stack trace.
function main() {
  const query = process.argv[2] ?? '';
  if (!query.trim()) return emit(emptyQueryPayload());

  const resolved = resolveBm({ explicitPath: process.env.BB_BM_PATH || undefined });
  if (!resolved.ok) return emit(bmNotFoundPayload(resolved.searched));

  execFile(
    resolved.path,
    ['tool', 'search-notes', query, '--json'],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
    (err, stdout, stderr) => {
      if (err) {
        emit(bmErrorPayload(
          `Search failed (bm exited ${err.code ?? 'abnormally'})`,
          firstLine(stderr) || err.message,
        ));
        return;
      }
      let parsed;
      try {
        parsed = JSON.parse(stdout);
      } catch {
        emit(bmErrorPayload('bm returned unreadable output', 'expected JSON from bm tool search-notes --json'));
        return;
      }
      const results = Array.isArray(parsed.results) ? parsed.results : [];
      emit(results.length ? searchPayload(results) : noResultsPayload(query));
    },
  );
}

if (require.main === module) main();

module.exports = {
  folderOf,
  formatScore,
  resultToItem,
  searchPayload,
  emptyQueryPayload,
  noResultsPayload,
  bmNotFoundPayload,
  bmErrorPayload,
};
