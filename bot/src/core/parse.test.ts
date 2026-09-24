import { describe, expect, it } from 'vitest';
import { extractHashtags, titleFromText } from './remember.js';
import { parseCommand } from './parse.js';

describe('parseCommand', () => {
  it.each([
    ['/remember some text', 'remember', ['some', 'text']],
    ['/recall deploy rollback', 'recall', ['deploy', 'rollback']],
    ['/digest', 'digest', []],
    ['/DIGEST', 'digest', []],
    ['/digest preview', 'digest', ['preview']],
  ])('parses %j', (input, command, args) => {
    const parsed = parseCommand(input);
    expect(parsed?.command).toBe(command);
    expect(parsed?.args).toEqual(args);
  });

  it('handles leading whitespace and missing slash', () => {
    expect(parseCommand('  /digest preview')?.args).toEqual(['preview']);
    expect(parseCommand('remember hello')?.command).toBe('remember');
  });

  it('keeps quoted arguments together', () => {
    const parsed = parseCommand('/recall "deploy rollback" prod');
    expect(parsed?.command).toBe('recall');
    expect(parsed?.args).toEqual(['deploy rollback', 'prod']);
  });

  it('handles unterminated quotes gracefully', () => {
    const parsed = parseCommand('/recall "deploy rollback');
    expect(parsed?.args).toEqual(['deploy rollback']);
  });

  it('collapses runs of whitespace between arguments', () => {
    expect(parseCommand('/recall   deploy    rollback  ')?.args).toEqual([
      'deploy',
      'rollback',
    ]);
  });

  it('returns null for blank input', () => {
    expect(parseCommand('')).toBeNull();
    expect(parseCommand('   ')).toBeNull();
    expect(parseCommand('/')).toBeNull();
  });
});

describe('extractHashtags', () => {
  it.each([
    ['deploy fix #ops now', ['ops']],
    ['two tags #ops #deploy', ['ops', 'deploy']],
    ['duplicate #ops #ops', ['ops']],
    ['no tags here', []],
    ['#-not-a-tag', []],
    ['#123 numeric', ['123']],
    ['mid#token is not a tag', []],
    ['#ünïcode tag', ['ünïcode']],
  ])('extractHashtags(%j) → %j', (input, expected) => {
    expect(extractHashtags(input)).toEqual(expected);
  });

  it('does not treat wikilinks as hashtags', () => {
    expect(extractHashtags('see [[deploy runbook]] #ops')).toEqual(['ops']);
  });
});

describe('titleFromText', () => {
  it('uses the first line and strips the leading marker', () => {
    expect(titleFromText('Deploy freeze window\nbody #ops')).toBe(
      'Deploy freeze window',
    );
    expect(titleFromText('## Heading first')).toBe('Heading first');
  });

  it('truncates long first lines with an ellipsis', () => {
    const long = 'x'.repeat(200);
    const title = titleFromText(long);
    expect(title.length).toBeLessThanOrEqual(81);
    expect(title.endsWith('…')).toBe(true);
  });

  it('falls back when the text is blank', () => {
    expect(titleFromText('   ')).toBe('Untitled note');
  });

  it('skips markup-only first lines and titles from the next usable line', () => {
    // A first line that is only a front-matter fence or rule is not a title.
    expect(titleFromText('---\nbody')).toBe('body');
    expect(titleFromText('---\n___')).toBe('Untitled note');
  });
});
