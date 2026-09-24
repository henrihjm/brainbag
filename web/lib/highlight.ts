// Pure match-highlight splitting for search results: splits text into
// segments around case-insensitive occurrences of the query.
export interface MatchSegment {
  text: string;
  match: boolean;
}

/**
 * Split `text` around occurrences of `query` (case-insensitive). An empty or
 * whitespace-only query yields the whole text as a single non-match segment.
 */
export function splitOnMatch(text: string, query: string): MatchSegment[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [{ text, match: false }];

  const haystack = text.toLowerCase();
  const segments: MatchSegment[] = [];
  let cursor = 0;

  for (;;) {
    const index = haystack.indexOf(needle, cursor);
    if (index < 0) break;
    if (index > cursor) segments.push({ text: text.slice(cursor, index), match: false });
    segments.push({ text: text.slice(index, index + needle.length), match: true });
    cursor = index + needle.length;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), match: false });

  return segments.length > 0 ? segments : [{ text, match: false }];
}
