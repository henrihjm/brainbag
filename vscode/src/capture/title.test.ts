import { describe, expect, it } from 'vitest';
import { enclosingSymbolName, nearestHeading } from './title';
import type { DocumentSymbolLike } from './title';

describe('nearestHeading', () => {
  const lines = ['# Guide', '', 'intro text', '### Auth rate limiting', 'more text'];

  it('prefills from the nearest heading above the cursor', () => {
    expect(nearestHeading(lines, 4)).toBe('Auth rate limiting');
    expect(nearestHeading(lines, 2)).toBe('Guide');
  });

  it('accepts a heading on the cursor line itself', () => {
    expect(nearestHeading(lines, 3)).toBe('Auth rate limiting');
  });

  it('returns null when no heading exists above the cursor', () => {
    expect(nearestHeading(['plain text', 'no headings'], 1)).toBeNull();
  });

  it('tolerates a cursor past the end of the document', () => {
    expect(nearestHeading(lines, 99)).toBe('Auth rate limiting');
  });

  it('strips closing hashes from the heading text', () => {
    expect(nearestHeading(['## Decision ##'], 0)).toBe('Decision');
  });
});

describe('enclosingSymbolName', () => {
  const symbols: DocumentSymbolLike[] = [
    {
      name: 'RateLimiter',
      range: { start: { line: 10 }, end: { line: 40 } },
      children: [
        { name: 'check', range: { start: { line: 20 }, end: { line: 30 } } },
        { name: 'reset', range: { start: { line: 32 }, end: { line: 38 } } },
      ],
    },
    { name: 'standalone', range: { start: { line: 50 }, end: { line: 55 } } },
  ];

  it('prefers the innermost containing symbol', () => {
    expect(enclosingSymbolName(symbols, 25)).toBe('check');
    expect(enclosingSymbolName(symbols, 15)).toBe('RateLimiter');
  });

  it('matches symbols on their boundary lines', () => {
    expect(enclosingSymbolName(symbols, 10)).toBe('RateLimiter');
    expect(enclosingSymbolName(symbols, 40)).toBe('RateLimiter');
  });

  it('returns null when no symbol spans the line', () => {
    expect(enclosingSymbolName(symbols, 0)).toBeNull();
    expect(enclosingSymbolName(symbols, 47)).toBeNull();
  });
});
