// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { describe, expect, it } from 'vitest';

import {
  InvalidPathError,
  MAX_STORE_PATH_LENGTH,
  normalizeStorePath,
} from './paths';

describe('normalizeStorePath', () => {
  it('accepts canonical store paths unchanged', () => {
    expect(normalizeStorePath('notes/icebergs.md')).toBe('notes/icebergs.md');
    expect(normalizeStorePath('deep/nested/folder/leaf.md')).toBe(
      'deep/nested/folder/leaf.md',
    );
    // Dot-prefixed names are ordinary files, not traversal.
    expect(normalizeStorePath('a/..b.md')).toBe('a/..b.md');
  });

  it('normalizes redundant separators and dot segments to canonical POSIX form', () => {
    expect(normalizeStorePath('a//b.md')).toBe('a/b.md');
    expect(normalizeStorePath('a/./b.md')).toBe('a/b.md');
    expect(normalizeStorePath('./notes/x.md')).toBe('notes/x.md');
    expect(normalizeStorePath('a//./b//c.md')).toBe('a/b/c.md');
  });

  it.each([
    '', // empty
    '.',
    '..',
    '../escape.md',
    'notes/../../escape.md',
    'notes/..',
    '/etc/passwd',
    'notes\\icebergs.md', // backslash — POSIX separators only
    'C:\\notes\\x.md',
    ' notes.md', // leading whitespace
    'notes.md ', // trailing whitespace
    'notes\u0000.md', // control character
    './', // nothing left after normalization
  ])('rejects %j', (raw) => {
    expect(() => normalizeStorePath(raw)).toThrowError(InvalidPathError);
  });

  it('rejects paths longer than the protocol cap', () => {
    const raw = `${'a/'.repeat(MAX_STORE_PATH_LENGTH / 2)}x`;
    expect(raw.length).toBeGreaterThan(MAX_STORE_PATH_LENGTH);
    expect(() => normalizeStorePath(raw)).toThrowError(InvalidPathError);
  });
});
