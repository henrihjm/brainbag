const MAX_SLUG_LENGTH = 80;
const FALLBACK_SLUG = 'capture';

/**
 * Kebab-case filename stem for a note title, per repo AGENTS.md conventions
 * (short, noun-like; basic-memory derives the same shape for permalinks).
 */
export function slugify(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/\p{Combining_Mark}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/, '');
  return slug.length > 0 ? slug : FALLBACK_SLUG;
}
