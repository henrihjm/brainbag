// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

'use strict';

// `bb` capture — files the query text as a note via `bm tool write-note`.
// First line becomes the title, the rest the body; the folder comes from the
// BB_DEFAULT_FOLDER workflow variable (default inbox). The connected Post
// Notification object renders this script's stdout, so every outcome —
// success, conflict, handled failure — prints a message the user will see.
// Per the spec's capture invariant, a failed write never eats the capture:
// the text is copied to the clipboard before failing.

const { execFile, execFileSync } = require('child_process');
const { resolveBm, bmNotFoundMessage } = require('./resolve.js');

function splitCapture(text) {
  const lines = String(text).split('\n');
  return {
    title: (lines[0] || '').trim(),
    content: lines.slice(1).join('\n').trim(),
  };
}

// Folder captures land in — shared with the bb Script Filter preview.
function defaultFolder() {
  return process.env.BB_DEFAULT_FOLDER || 'inbox';
}

// The exec contract pinned by the tests: one process per capture, argv-array
// (no shell), JSON out.
function writeNoteInvocation(bmPath, { title, folder, content }) {
  return {
    file: bmPath,
    args: ['tool', 'write-note', '--title', title, '--folder', folder, '--content', content],
  };
}

function captureMessage(result) {
  if (result.action === 'conflict') {
    // A conflict never overwrites — the existing note is opened for editing
    // instead (spec: "Never overwrites, ever").
    return `Already exists — opening it · ${result.permalink}`;
  }
  return `Note ${result.action} · ${result.permalink}`;
}

function emptyCaptureMessage() {
  return 'Nothing to capture — type the note text after bb.';
}

function failureMessage(reason) {
  return `Couldn't file the note — text kept on the clipboard. ${reason}`;
}

// Best-effort recovery: keep the capture text around when the write fails.
// A pbcopy failure is logged to stderr; the primary error is still reported.
function keepOnClipboard(text) {
  try {
    execFileSync('pbcopy', { input: String(text) });
  } catch (err) {
    process.stderr.write(`brainbag: could not preserve text on the clipboard: ${err.message}\n`);
  }
}

// macOS only by definition (Alfred); test runs elsewhere log to stderr.
function openNote(file_path) {
  execFile('open', [file_path], (err) => {
    if (err) process.stderr.write(`brainbag: could not open ${file_path}: ${err.message}\n`);
  });
}

function print(message) {
  process.stdout.write(`${message}\n`);
}

// Handled failures exit 0 — the notification message is the error surface and
// the raw error lands on stderr for the Alfred debugger.
function main() {
  const text = process.argv[2] ?? '';
  if (!text.trim()) return print(emptyCaptureMessage());

  const resolved = resolveBm({ explicitPath: process.env.BB_BM_PATH || undefined });
  if (!resolved.ok) {
    keepOnClipboard(text);
    print(`bm not found — your text is on the clipboard. ${bmNotFoundMessage(resolved.searched)}`);
    return;
  }

  const { title, content } = splitCapture(text);
  const folder = defaultFolder();
  const { file, args } = writeNoteInvocation(resolved.path, { title, folder, content });

  execFile(file, args, { encoding: 'utf8' }, (err, stdout, stderr) => {
    if (err) {
      keepOnClipboard(text);
      const detail = (stderr || '').trim().split('\n')[0] || err.message;
      print(failureMessage(detail));
      process.stderr.write(`${err.stack}\n`);
      return;
    }
    let result;
    try {
      result = JSON.parse(stdout);
    } catch {
      keepOnClipboard(text);
      print(failureMessage('bm returned unreadable output'));
      process.stderr.write(`brainbag: unparseable write-note output: ${stdout.slice(0, 400)}\n`);
      return;
    }
    if (result.action === 'conflict' && result.file_path) openNote(result.file_path);
    print(captureMessage(result));
  });
}

if (require.main === module) main();

module.exports = {
  splitCapture,
  defaultFolder,
  writeNoteInvocation,
  captureMessage,
  emptyCaptureMessage,
  failureMessage,
};
