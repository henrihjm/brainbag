import { describe, expect, it } from 'vitest';
import { buildCaptureBody, fence, formatLineRangeCompact, formatLineRangeProse, referenceObservation } from './formatter';
import type { CaptureSource } from './formatter';

function source(overrides: Partial<CaptureSource> = {}): CaptureSource {
  return {
    filePath: 'server/auth.ts',
    lineStart: 42,
    lineEnd: 58,
    workspaceName: 'brainbag',
    dateISO: '2026-09-24',
    deepLink: 'vscode://file/home/henri/work/brainbag/server/auth.ts:42',
    languageId: 'ts',
    selection: 'const rate = 5\nif (rate > limit) throw new Error("slow down")',
    ...overrides,
  };
}

describe('fence', () => {
  it('uses the language id in the info string', () => {
    expect(fence('let x = 1', 'ts')).toBe('```ts\nlet x = 1\n```');
  });

  it('renders a bare fence for unknown and plaintext languages', () => {
    expect(fence('let x = 1', 'plaintext')).toBe('```\nlet x = 1\n```');
    expect(fence('let x = 1', '')).toBe('```\nlet x = 1\n```');
  });

  it('grows the fence past any backtick run in the content', () => {
    const body = fence('nested\n```\ncode', 'ts');
    expect(body.startsWith('````ts\n')).toBe(true);
    expect(body.endsWith('\n````')).toBe(true);
  });

  it('trims trailing newlines off the selection', () => {
    expect(fence('let x = 1\n\n', 'ts')).toBe('```ts\nlet x = 1\n```');
  });
});

describe('line ranges', () => {
  it('spans read L42–L58 in prose and L42–58 in observations', () => {
    expect(formatLineRangeProse(42, 58)).toBe('L42–L58');
    expect(formatLineRangeCompact(42, 58)).toBe('L42–58');
  });

  it('collapses a single-line capture to L42 in both forms', () => {
    expect(formatLineRangeProse(42, 42)).toBe('L42');
    expect(formatLineRangeCompact(42, 42)).toBe('L42');
  });
});

describe('referenceObservation', () => {
  it('is one [reference] observation line per the spec sample', () => {
    expect(referenceObservation('server/auth.ts', 42, 58)).toBe('- [reference] captured from server/auth.ts L42–58');
  });
});

describe('buildCaptureBody', () => {
  it('formats a multiline capture per the spec sample', () => {
    const body = buildCaptureBody(source());

    expect(body).toBe(
      [
        '## Source',
        '',
        'Captured from `server/auth.ts` L42–L58 in workspace `brainbag` on 2026-09-24.',
        '',
        '[Open in editor](vscode://file/home/henri/work/brainbag/server/auth.ts:42)',
        '',
        '```ts',
        'const rate = 5',
        'if (rate > limit) throw new Error("slow down")',
        '```',
        '',
        '- [reference] captured from server/auth.ts L42–58',
        '',
      ].join('\n'),
    );
  });

  it('carries exactly one observation line for a multiline selection', () => {
    const body = buildCaptureBody(source({ lineEnd: 59, selection: 'a\nb\nc' }));
    expect(body.match(/^- \[.+\]/gm)).toHaveLength(1);
  });

  it('omits the workspace clause when no folder is open', () => {
    const body = buildCaptureBody(source({ workspaceName: undefined }));
    expect(body).toContain('Captured from `server/auth.ts` L42–L58 on 2026-09-24.');
    expect(body).not.toContain('workspace');
  });

  it('keeps an unknown-language capture renderable with a bare fence', () => {
    const body = buildCaptureBody(source({ languageId: 'plaintext' }));
    expect(body).toContain('```\nconst rate = 5');
  });

  it('throws on a whitespace-only selection instead of writing an empty fence', () => {
    expect(() => buildCaptureBody(source({ selection: '   \n  ' }))).toThrow('non-empty selection');
  });

  it('throws on an empty selection', () => {
    expect(() => buildCaptureBody(source({ selection: '' }))).toThrow('non-empty selection');
  });
});
