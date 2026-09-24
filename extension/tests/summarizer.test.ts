import { describe, expect, it } from 'vitest';
import { splitSentences, summarize } from '../lib/summarizer';

// Five sentences on a shared topic: term frequency has real signal here.
const ARTICLE = [
  'Local-first software keeps the authoritative copy of data on the user device.',
  'Collaboration still works because the network is a means, not the store.',
  'The cloud era made servers the owner of truth, and offline meant broken.',
  'A local-first app works offline by default and syncs when the network returns.',
  'Speed and privacy follow from the same design decision.',
].join(' ');

describe('splitSentences', () => {
  it('splits on terminal punctuation followed by a capital', () => {
    expect(splitSentences('First sentence. Second one! Third?')).toEqual([
      'First sentence.',
      'Second one!',
      'Third?',
    ]);
  });

  it('returns an empty array for empty input', () => {
    expect(splitSentences('   ')).toEqual([]);
  });
});

describe('summarize', () => {
  it('returns the whole text when it has at most maxSentences sentences', () => {
    expect(summarize('Only one sentence here.', 3)).toBe('Only one sentence here.');
  });

  it('returns at most maxSentences sentences', () => {
    const summary = summarize(ARTICLE, 2);
    const sentences = splitSentences(summary);
    expect(sentences.length).toBe(2);
  });

  it('returns selected sentences in original document order', () => {
    const text = [
      'Alpha systems fail quietly in production.',
      'Beta tools are loud about it.',
      'The gamma protocol repeats gamma everywhere; gamma defines gamma.',
    ].join(' ');
    // Highest-frequency sentence is last; the other slot goes to index 0
    // (tie-break by index). Output must still read in input order.
    const summary = summarize(text, 2);
    const sentences = splitSentences(summary);
    expect(sentences).toEqual([
      'Alpha systems fail quietly in production.',
      'The gamma protocol repeats gamma everywhere; gamma defines gamma.',
    ]);
  });

  it('is deterministic across repeated calls', () => {
    const first = summarize(ARTICLE, 3);
    for (let i = 0; i < 5; i++) {
      expect(summarize(ARTICLE, 3)).toBe(first);
    }
  });

  it('returns an empty string for empty input', () => {
    expect(summarize('   ')).toBe('');
  });
});
