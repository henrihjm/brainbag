// Name→identity normalization shared by the store and (later) the extractors:
// entity ids are kebab-case slugs derived from permalinks, titles, or bare
// wikilink names, so `Portable Knowledge Layer`, `portable knowledge layer`,
// and `portable-knowledge-layer` all key the same node.

export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Human display name for a slug with no frontmatter title behind it. */
export function titleCase(slug: string): string {
  return slug
    .split(/[-_\s]+/)
    .filter((word) => word !== '')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}
