import {
  docRelPathFromSlug,
  docUrlForSlug,
  listDocSources,
  readDocSource,
  resolveDocsRoot,
  type DocSource,
} from "./docs/sources";
import { renderDoc } from "./docs/render";

/**
 * Build-time docs index — the server side of the /docs experience.
 *
 * Reads the repository's docs/*.md tree (the single source of truth) and
 * produces the search-index entries in the spec shape
 * { id, title, headings, body, url }[]. Server-only: imports node:fs, so it
 * must never be imported from a client component (type-only imports are fine).
 */

export type DocsIndexEntry = {
  /** Stable identifier — the docs URL the entry points at. */
  id: string;
  title: string;
  /** Page headings in document order. */
  headings: string[];
  /** Plain-text page body. */
  body: string;
  url: string;
};

export type DocsIndexPayload = {
  entries: DocsIndexEntry[];
};

/** Resolves the docs tree or fails loudly — a missing docs tree is a build error, not silent emptiness. */
export function resolveDocsTree(): string {
  const docsRoot = resolveDocsRoot();
  if (!docsRoot) {
    throw new Error(
      "docs tree not found: looked for a docs/ directory containing index.md around the working directory (set BRAINBAG_DOCS_ROOT to override)",
    );
  }
  return docsRoot;
}

/** Builds the index entries for every docs page under the given docs root. */
export function buildDocsIndex(docsRoot: string): DocsIndexPayload {
  const sources = listDocSources(docsRoot);
  const knownDocUrls = new Set(sources.map((source) => docUrlForSlug(source.slug)));

  const entries = sources.map((source) => {
    const markdown = readDocSource(docsRoot, source);
    const rendered = renderDoc({
      markdown,
      docRelPath: source.relPath,
      knownDocUrls,
    });
    const url = docUrlForSlug(source.slug);
    return {
      id: url,
      title: rendered.title,
      headings: rendered.headings.map((heading) => heading.text),
      body: rendered.bodyText,
      url,
    } satisfies DocsIndexEntry;
  });

  return { entries };
}

/**
 * Loads the index for the real docs tree — used by the docs page and the
 * static search-index route at build time.
 */
export function loadDocsIndex(): DocsIndexPayload {
  return buildDocsIndex(resolveDocsTree());
}

export type LoadedDocPage = {
  title: string;
  html: string;
  headings: { id: string; text: string; depth: number }[];
  url: string;
};

/**
 * Loads and renders one docs page for its route slug; null when the slug
 * does not map to a docs source (the page turns this into a clean 404).
 */
export function loadDocPage(slug: readonly string[]): LoadedDocPage | null {
  const relPath = docRelPathFromSlug(slug);
  if (!relPath) return null;

  const docsRoot = resolveDocsTree();
  const source: DocSource | undefined = listDocSources(docsRoot).find(
    (candidate) => candidate.relPath === relPath,
  );
  if (!source) return null;

  const knownDocUrls = new Set(listDocSources(docsRoot).map((s) => docUrlForSlug(s.slug)));
  const markdown = readDocSource(docsRoot, source);
  const rendered = renderDoc({
    markdown,
    docRelPath: source.relPath,
    knownDocUrls,
  });

  return {
    title: rendered.title,
    html: rendered.html,
    headings: rendered.headings,
    url: docUrlForSlug(source.slug),
  };
}
