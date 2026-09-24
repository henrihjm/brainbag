import path from "node:path";

import { docSlugFromRelPath, docUrlForSlug, GITHUB_BLOB_ROOT } from "./sources";

/**
 * Rewrites Markdown link hrefs from docs-source space into web routes.
 *
 * Docs pages cross-link with repo-relative Markdown links. Links into the
 * docs tree become /docs routes; links to other repo files (AGENTS.md,
 * configs/, install.sh...) point at GitHub, since only docs/*.md render here.
 * Absolute URLs and same-page anchors pass through untouched.
 */

export type LinkContext = {
  /** Docs-root-relative directory of the page being rendered ("reference", "concepts", "." for the index). */
  docRelDir: string;
  /** URLs of the docs pages that exist — only known pages get internal links. */
  knownDocUrls: ReadonlySet<string>;
};

export function rewriteHref(rawHref: string, ctx: LinkContext): string {
  const href = rawHref.trim();
  if (href === "" || href.startsWith("#")) return href;
  // Absolute URLs (http:, https:, mailto:...) are not ours to rewrite.
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(href)) return href;

  const hashIndex = href.indexOf("#");
  const rawPath = hashIndex === -1 ? href : href.slice(0, hashIndex);
  const fragment = hashIndex === -1 ? "" : href.slice(hashIndex);
  if (rawPath === "") return href;

  // Resolve the target relative to the current page's directory, in
  // docs-root-relative space ("reference/install.md", "../AGENTS.md", ...).
  const joined = path.posix.normalize(path.posix.join(ctx.docRelDir, rawPath));

  if (!joined.startsWith("../")) {
    const slug = docSlugFromRelPath(joined);
    if (slug) {
      const url = docUrlForSlug(slug);
      if (ctx.knownDocUrls.has(url)) return `${url}${fragment}`;
    }
  }

  // Not a known docs page — fall back to GitHub. Paths that escaped the
  // docs root ("../AGENTS.md") are already repo-relative; paths inside the
  // docs tree that did not resolve keep their docs/ prefix.
  const repoRelative = joined.startsWith("../")
    ? joined.replace(/^(?:\.\.\/)+/, "")
    : `docs/${joined}`;
  return `${GITHUB_BLOB_ROOT}/${repoRelative}${fragment}`;
}
