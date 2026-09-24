import { describe, expect, it } from 'vitest';
import {
  attributionLine,
  buildNoteFile,
  parseFrontMatter,
  parseNoteFile,
  permalinkFor,
  splitFrontMatter,
  type Attribution,
} from './frontmatter.js';
import {
  DEPLOY_ROLLBACK_NOTE,
  FIXTURE_NOTES,
  ONBOARDING_NOTE,
} from './fixtures.js';

const ATTRIBUTION: Attribution = {
  platform: 'Slack',
  displayName: 'hana',
  channel: '#incidents',
  capturedAtUtc: '2026-09-24T15:04:05Z',
};

describe('permalinkFor', () => {
  it('kebab-cases titles like basic-memory does', () => {
    expect(permalinkFor('Deploy rollback procedure')).toBe(
      'deploy-rollback-procedure',
    );
    expect(permalinkFor('Deploy Rollback!')).toBe('deploy-rollback');
    expect(permalinkFor('  Multiple   spaces  ')).toBe('multiple-spaces');
    expect(permalinkFor('Über-Cool §3')).toBe('uber-cool-3');
  });
});

describe('attributionLine', () => {
  it('renders platform, channel, author, and UTC timestamp', () => {
    expect(attributionLine(ATTRIBUTION)).toBe(
      '- [context] Captured from Slack channel #incidents via /remember — author: hana, 2026-09-24T15:04:05Z',
    );
  });
});

describe('buildNoteFile', () => {
  it('emits front matter, body, and footer in basic-memory shape', () => {
    const file = buildNoteFile(
      {
        title: 'Deploy rollback procedure',
        type: 'note',
        tags: ['ops', 'deploy'],
        permalink: 'deploy-rollback-procedure',
      },
      '# Deploy rollback procedure\n\n- [decision] Roll back by redeploying the previous tag',
      ATTRIBUTION,
    );
    const { frontMatter, body } = splitFrontMatter(file);
    expect(parseFrontMatter(frontMatter)).toEqual({
      title: 'Deploy rollback procedure',
      type: 'note',
      tags: ['ops', 'deploy'],
      permalink: 'deploy-rollback-procedure',
    });
    expect(body).toContain('# Deploy rollback procedure');
    expect(body.trimEnd().endsWith(attributionLine(ATTRIBUTION))).toBe(true);
  });

  it('omits the footer when no attribution is given', () => {
    const file = buildNoteFile(
      { title: 'T', type: 'note', tags: [], permalink: 't' },
      'Body line.',
    );
    expect(file).not.toContain('Captured from');
  });

  it('round-trips against the basic-memory fixture bytes at parse level', () => {
    for (const fixture of FIXTURE_NOTES) {
      const { frontMatter, body } = splitFrontMatter(fixture.content);
      const parsed = parseFrontMatter(frontMatter);
      expect(Object.keys(parsed).sort()).toEqual([
        'permalink',
        'tags',
        'title',
        'type',
      ]);
      expect(typeof parsed['title']).toBe('string');
      expect(Array.isArray(parsed['tags'])).toBe(true);
      expect(body.length).toBeGreaterThan(0);
    }
  });

  it('quotes titles containing YAML-special characters so the file stays valid', () => {
    const file = buildNoteFile(
      {
        title: 'Config: the "why"',
        type: 'note',
        tags: [],
        permalink: 'config-the-why',
      },
      'Body.',
    );
    const { frontMatter } = splitFrontMatter(file);
    expect(parseFrontMatter(frontMatter)['title']).toBe('Config: the "why"');
  });
});

describe('parseNoteFile', () => {
  it('prefers front matter title, then H1, then filename', () => {
    const fromFrontMatter = parseNoteFile(
      DEPLOY_ROLLBACK_NOTE,
      '/store/ops/deploy.md',
      'ops/deploy.md',
      100,
    );
    expect(fromFrontMatter.title).toBe('Deploy rollback procedure');
    expect(fromFrontMatter.tags).toEqual(['ops', 'deploy']);

    const fromHeading = parseNoteFile(
      '---\ntags: []\n---\n\n# Heading Title\n',
      '/x.md',
      'x.md',
      1,
    );
    expect(fromHeading.title).toBe('Heading Title');

    const fromFilename = parseNoteFile(
      'no heading here',
      '/store/fallback.md',
      'fallback.md',
      1,
    );
    expect(fromFilename.title).toBe('fallback');
  });

  it('parses the onboarding fixture with its tags and permalink', () => {
    const note = parseNoteFile(
      ONBOARDING_NOTE,
      '/store/people/onboarding.md',
      'people/onboarding.md',
      5,
    );
    expect(note.title).toBe('Onboarding checklist');
    expect(note.tags).toEqual(['people']);
    expect(note.path).toBe('people/onboarding.md');
    expect(note.updatedAt).toBe(5);
  });

  it('treats a note without front matter as body-only', () => {
    const note = parseNoteFile('# Just markdown\n', '/x.md', 'x.md', 1);
    expect(note.body).toBe('# Just markdown\n');
    expect(note.tags).toEqual([]);
  });
});
