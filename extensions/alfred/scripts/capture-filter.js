// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

'use strict';

// Script Filter for the `bb` capture keyword: pure preview, no bm call.
// Runs on every keystroke; it only renders what ↩ will file. The actual
// write happens in capture.js, run by the connected Run Script action —
// so per-keystroke execution here can never touch the store.

const { splitCapture, defaultFolder } = require('./capture.js');

function previewItem(query) {
  const text = (query || '').trim();
  if (!text) {
    return {
      title: 'Capture a note',
      subtitle: 'Type your thought — ↩ files it to the store',
      arg: '',
      valid: false,
    };
  }
  const { title } = splitCapture(text);
  return {
    title,
    subtitle: `↩ to file to ${defaultFolder()} — first line becomes the title`,
    arg: text,
    valid: true,
  };
}

function previewPayload(query) {
  return { items: [previewItem(query)], cache: { loosereload: true } };
}

if (require.main === module) {
  const query = process.argv[2] || '';
  try {
    console.log(JSON.stringify(previewPayload(query)));
  } catch (err) {
    // Alfred shows nothing when a Script Filter prints invalid JSON —
    // degrade to a visible hint item and surface the reason on stderr.
    console.log(
      JSON.stringify({
        items: [{ title: 'brainbag capture', subtitle: 'Preview failed', arg: '', valid: false }],
        cache: { loosereload: true },
      }),
    );
    console.error(`bb: ${err && err.message ? err.message : err}`);
    process.exit(1);
  }
}

module.exports = { previewItem, previewPayload };
