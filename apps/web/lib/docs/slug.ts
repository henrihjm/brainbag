/**
 * GitHub-compatible heading anchor slugs.
 *
 * Docs pages cross-link with GitHub-style anchors (e.g. `#executable-doc-examples`),
 * so rendered heading ids must follow the same algorithm: lowercase, strip
 * characters that are not letters/numbers/marks/underscores/hyphens/spaces,
 * then join whitespace with hyphens. Duplicate headings on a page get a
 * `-1`, `-2`… suffix in document order.
 */

/** Slug for a single heading text, without duplicate handling. */
export function slugifyHeading(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}_\s-]/gu, "")
    .trim()
    .replace(/\s/g, "-");
}

/**
 * Creates a page-scoped slugger so repeated headings on one page get
 * deterministic `-1`/`-2` suffixes, matching GitHub's behavior.
 */
export function makeHeadingSlugger(): (raw: string) => string {
  const seen = new Map<string, number>();
  return (raw: string) => {
    const base = slugifyHeading(raw);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };
}
