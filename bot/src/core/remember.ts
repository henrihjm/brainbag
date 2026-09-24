/**
 * /remember text derivations — pure functions so title, tag, and slug rules
 * are unit-testable apart from any store I/O.
 */

/** Longest title before truncation kicks in. */
export const MAX_TITLE_LENGTH = 80;

const HASHTAG_PATTERN = /(?<=^|\s)#([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu;

/**
 * #hashtags in the note text become front-matter tags: '#' stripped,
 * first occurrence wins, order preserved. A '#' must open a word (start of
 * text or after whitespace) — Slack #channel names and code `#` comments are
 * not tags, so `mid#token` stays literal. Unicode letters and digits are
 * valid tag characters; a lone '#' or '#-' is not a tag.
 */
export function extractHashtags(text: string): string[] {
  const tags: string[] = [];
  for (const match of text.matchAll(HASHTAG_PATTERN)) {
    const tag = match[1] ?? '';
    if (!tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

/**
 * Note title: the first usable line of the text with hashtags removed (a
 * trailing "#ops" does not belong in a title), Markdown heading markers
 * stripped, then truncated at a word boundary with an ellipsis. Falls back
 * through hashtag-only and markup-only lines (front-matter fences, rules);
 * 'Untitled note' when the text carries nothing usable.
 */
export function titleFromText(text: string): string {
  const withoutTags = (line: string): string =>
    line
      .replace(HASHTAG_PATTERN, '')
      .replace(/^#+\s*/, '')
      .trim();
  const firstLine = text
    .split('\n')
    .map((line) => withoutTags(line))
    .find((line) => line !== '' && !/^[-=*_]+$/.test(line));
  const title = firstLine ?? 'Untitled note';
  return truncateAtWord(title);
}

function truncateAtWord(title: string): string {
  if (title.length <= MAX_TITLE_LENGTH) return title;
  const cut = title.slice(0, MAX_TITLE_LENGTH);
  const lastSpace = cut.lastIndexOf(' ');
  const trimmed =
    lastSpace > MAX_TITLE_LENGTH / 2 ? cut.slice(0, lastSpace) : cut;
  return `${trimmed.trimEnd()}…`;
}
