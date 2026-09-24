import { describe, expect, it } from 'vitest';
import { buildCaptureRequest, sourceDomain } from '../lib/capture-request';
import type { PageExtract } from '../lib/extractor';
import { summarize } from '../lib/summarizer';

const BASE_EXTRACT: PageExtract = {
  url: 'https://www.inkandswitch.com/local-first/',
  title: 'Local-first software',
  selection: '',
  pageText: '',
};

const LONG_PAGE_TEXT = [
  'Local-first software keeps the authoritative copy of data on the user device.',
  'Collaboration still works because the network is a means, not the store.',
  'The cloud era made servers the owner of truth, and offline meant broken.',
  'A local-first app works offline by default and syncs when the network returns.',
  'Speed and privacy follow from the same design decision.',
].join(' ');

describe('buildCaptureRequest', () => {
  it('maps a selection capture: verbatim quote, no summary', () => {
    const request = buildCaptureRequest('selection', {
      ...BASE_EXTRACT,
      selection: '  the quoted passage, verbatim  ',
    });

    expect(request.kind).toBe('selection');
    expect(request.selectionText).toBe('  the quoted passage, verbatim  ');
    expect(request.summary).toBeUndefined();
    expect(request.summaryEngine).toBeUndefined();
    expect(request.pageText).toBeUndefined();
    expect(request.sourceUrl).toBe(BASE_EXTRACT.url);
    expect(request.sourceTitle).toBe('Local-first software');
    expect(request.tags).toEqual(['web', 'www.inkandswitch.com']);
  });

  it('maps a page capture: page text plus extractive summary', () => {
    const request = buildCaptureRequest('page', {
      ...BASE_EXTRACT,
      pageText: LONG_PAGE_TEXT,
    });

    expect(request.kind).toBe('page');
    expect(request.pageText).toBe(LONG_PAGE_TEXT);
    expect(request.summary).toBe(summarize(LONG_PAGE_TEXT));
    expect(request.summaryEngine).toBe('extractive');
    expect(request.selectionText).toBeUndefined();
    expect(request.tags).toEqual(['web', 'www.inkandswitch.com']);
  });

  it('keeps the web tag and drops the domain when the URL does not parse', () => {
    const request = buildCaptureRequest('page', {
      ...BASE_EXTRACT,
      url: 'not a url',
      pageText: LONG_PAGE_TEXT,
    });
    expect(request.tags).toEqual(['web']);
    expect(sourceDomain('not a url')).toBe('');
  });
});
