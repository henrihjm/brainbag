/**
 * Page extractor — runs INSIDE the invoked tab via
 * `chrome.scripting.executeScript({ func: extractFromPage })`.
 *
 * chrome.scripting serializes `func` with `Function.prototype.toString` and
 * evaluates it in the page, where this module's scope does not exist. The
 * function is therefore required to be fully self-contained: no imports, no
 * module-level constants, all helpers nested in the body. Unit tests execute
 * this exact exported function against a jsdom document, so the tested code
 * and the shipped code are the same bytes.
 */
export interface PageExtract {
  /** Page URL as seen by the tab (`location.href`). */
  url: string;
  /** Page `<title>`, trimmed. May be empty on odd pages. */
  title: string;
  /** Current selection text, verbatim; empty string when nothing is selected. */
  selection: string;
  /**
   * Main-content text extracted with a Readability-style heuristic: boilerplate
   * tags and class/id/role patterns dropped, then the paragraph-densest
   * container wins. Newline-separated block texts.
   */
  pageText: string;
}

export function extractFromPage(): PageExtract {
  // Selection is read in-page (richer than menu info and identical for the
  // keyboard shortcut, which carries no menu data).
  const selection =
    typeof window.getSelection === 'function'
      ? (window.getSelection()?.toString() ?? '')
      : '';

  const doc = document;
  const root = (doc.body ?? doc.documentElement).cloneNode(true) as HTMLElement;

  // Tags that never carry main content on a reading page.
  root
    .querySelectorAll(
      'script, style, noscript, template, link, meta, svg, iframe, canvas, form, button, select, textarea, dialog, nav, header, footer, aside, figure, hr',
    )
    .forEach((el) => el.remove());

  // Class/id/role patterns typical of chrome around the content.
  const junkPattern =
    /(?:^|[\s_\-/])(?:navigation|contentinfo|complementary|advert|advertisement|ads?|social|share|comments?|promo|sidebar|related|recommended|newsletter|subscribe|footer|menu|nav|breadcrumb|cookie|banner|popup|modal|tooltip|skip|offscreen|hidden)(?:[\s_\-/]|$)/i;
  root.querySelectorAll('[class],[id],[role]').forEach((el) => {
    const attrs = `${el.getAttribute('class') ?? ''} ${el.getAttribute('id') ?? ''} ${el.getAttribute('role') ?? ''}`;
    if (junkPattern.test(attrs)) el.remove();
  });

  // Collect block-level text, skipping blocks nested inside an already
  // collected block (a <p> inside a <li>, a <li> inside a <blockquote>).
  type Block = { el: Element; text: string };
  const blocks: Block[] = [];
  const taken = new Set<Element>();
  for (const block of root.querySelectorAll(
    'p, li, blockquote, pre, h1, h2, h3, h4, h5, h6, dd, dt',
  )) {
    let nested = false;
    for (let parent = block.parentElement; parent; parent = parent.parentElement) {
      if (taken.has(parent)) {
        nested = true;
        break;
      }
    }
    if (nested) continue;
    taken.add(block);
    const text = (block.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (text) blocks.push({ el: block, text });
  }

  // Score candidate containers by total contained block text; the last
  // container to hold the high score wins (innermost, not <body>).
  let bestEl: Element | null = null;
  let bestScore = 0;
  for (const el of root.querySelectorAll('article, main, [role="main"], section, div')) {
    let score = 0;
    for (const block of blocks) {
      if (el.contains(block.el)) score += block.text.length;
    }
    if (score >= bestScore) {
      bestScore = score;
      bestEl = el;
    }
  }
  const container = bestEl !== null && bestScore >= 200 ? bestEl : root;

  const pageText = blocks
    .filter((block) => container.contains(block.el))
    .map((block) => block.text)
    .join('\n\n');

  return {
    url: location.href,
    title: doc.title.trim(),
    selection,
    pageText,
  };
}
