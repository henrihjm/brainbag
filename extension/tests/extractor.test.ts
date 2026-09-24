import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractFromPage } from '../lib/extractor';

/**
 * Fixture page: nav, ad banner, sidebar, footer, and script noise around an
 * article body. The extractor under test is the exact function injected into
 * real tabs (self-contained), executed here against the jsdom document.
 */
const FIXTURE_BODY = `
  <nav class="site-nav"><a href="/">Home</a><a href="/about">About</a></nav>
  <div class="advert-banner">Buy widgets now!</div>
  <article>
    <h1>PageRank</h1>
    <p>PageRank is an algorithm used by Google Search to rank web pages in their search engine results. It works by counting the number and quality of links to a page.</p>
    <p>The underlying assumption is that more important websites are likely to receive more links from other websites. This is the intuition behind the metric.</p>
    <blockquote><p>PageRank works by counting links — quoted once.</p></blockquote>
    <ul><li>Index the web.</li><li>Rank by links.</li></ul>
  </article>
  <aside class="sidebar-related">Related pages you might enjoy.</aside>
  <footer class="site-footer">Copyright 2026 Example Corp</footer>
  <script>window.tracker = true;</script>
`;

function loadFixture(): void {
  document.title = 'PageRank - Wikipedia';
  document.body.innerHTML = FIXTURE_BODY;
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('extractFromPage', () => {
  it('keeps article content and drops boilerplate', () => {
    loadFixture();
    const extract = extractFromPage();

    expect(extract.pageText).toContain('PageRank is an algorithm');
    expect(extract.pageText).toContain('more important websites');
    expect(extract.pageText).toContain('Index the web.');

    expect(extract.pageText).not.toContain('Buy widgets');
    expect(extract.pageText).not.toContain('Related pages');
    expect(extract.pageText).not.toContain('Copyright 2026');
    expect(extract.pageText).not.toContain('About'); // nav link text
  });

  it('does not double-count a paragraph nested in a collected block', () => {
    loadFixture();
    const extract = extractFromPage();
    expect(extract.pageText.match(/counting links/g)?.length).toBe(1);
  });

  it('reports title, url, and a verbatim selection', () => {
    loadFixture();
    vi.spyOn(window, 'getSelection').mockReturnValue({
      toString: () => 'rank by links',
    } as Selection);

    const extract = extractFromPage();
    expect(extract.title).toBe('PageRank - Wikipedia');
    expect(extract.url).toBe('https://example.test/article');
    expect(extract.selection).toBe('rank by links');
  });

  it('falls back to body text on pages without a dense container', () => {
    document.title = 'Short page';
    document.body.innerHTML = '<p>Hi.</p>';

    const extract = extractFromPage();
    expect(extract.pageText).toBe('Hi.');
  });

  it('returns an empty selection when nothing is selected', () => {
    loadFixture();
    vi.spyOn(window, 'getSelection').mockReturnValue({
      toString: () => '',
    } as Selection);

    const extract = extractFromPage();
    expect(extract.selection).toBe('');
  });
});
