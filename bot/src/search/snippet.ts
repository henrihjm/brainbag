/**
 * Build a short excerpt around the first query-term match in a note body.
 * Falls back to the body opening when no term appears in the body (title-only
 * match) — the reader still learns what the note opens with.
 */
export function makeSnippet(
  body: string,
  query: string,
  windowSize = 120,
): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  if (flat === '') return '';
  const terms = queryTerms(query);
  const lowerFlat = flat.toLowerCase();
  const first = terms
    .map((term) => lowerFlat.indexOf(term))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0];
  if (first === undefined) {
    return flat.slice(0, windowSize) + (flat.length > windowSize ? '…' : '');
  }
  const start = Math.max(0, first - Math.floor(windowSize / 3));
  const end = start + windowSize;
  const prefix = start > 0 ? '…' : '';
  const suffix = end < flat.length ? '…' : '';
  return prefix + flat.slice(start, end).trim() + suffix;
}

export function queryTerms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .map((term) => term.trim())
    .filter((term) => term !== '');
}
