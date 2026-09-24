import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * Locates and reads the repository's `docs/*.md` tree — the single source of
 * truth the /docs experience renders at build time. All functions take the
 * docs root explicitly so callers (and tests) can point at a fixture tree.
 */

const DOCS_DIRNAME = "docs";

/** Environment variable that overrides docs-root discovery (used by tests). */
export const DOCS_ROOT_ENV = "BRAINBAG_DOCS_ROOT";

/** GitHub base for repo files linked from docs pages (repo renamed PT to brainbag). */
export const GITHUB_BLOB_ROOT = "https://github.com/henrihjm/brainbag/blob/main";

export type DocSource = {
  /** Path of the .md file relative to the docs root, POSIX style — e.g. "reference/install.md". */
  relPath: string;
  /** Route slug segments — empty for the docs index page. */
  slug: string[];
};

/** Maps a docs-root-relative path ("reference/install.md") to route slugs; null for non-doc files. */
export function docSlugFromRelPath(relPath: string): string[] | null {
  if (!relPath.endsWith(".md")) return null;
  const withoutExt = relPath.slice(0, -".md".length);
  if (withoutExt === "index") return [];
  const segments = withoutExt.split("/");
  const valid = segments.every((s) => s !== "" && s !== "." && s !== "..");
  return valid ? segments : null;
}

/** Maps route slugs to the docs URL — "/docs" for the index, "/docs/a/b" otherwise. */
export function docUrlForSlug(slug: readonly string[]): string {
  return slug.length === 0
    ? "/docs"
    : `/docs/${slug.map((segment) => encodeURIComponent(segment)).join("/")}`;
}

/** Inverse of docSlugFromRelPath: route slugs back to the source file path. */
export function docRelPathFromSlug(slug: readonly string[]): string | null {
  for (const segment of slug) {
    if (segment === "" || segment === "." || segment === "..") return null;
  }
  return slug.length === 0 ? "index.md" : `${slug.join("/")}.md`;
}

/**
 * Picks the docs root from candidates — the first directory containing
 * index.md. Defaults to searching around the process cwd (the web app is
 * built from apps/web, so the repo's docs tree is two levels up);
 * BRAINBAG_DOCS_ROOT overrides for tests and unusual layouts.
 */
export function resolveDocsRoot(candidates?: readonly string[]): string | null {
  const list = candidates ?? defaultCandidates();
  return list.find((candidate) => existsSync(path.join(candidate, "index.md"))) ?? null;
}

function defaultCandidates(): string[] {
  const override = process.env[DOCS_ROOT_ENV];
  if (override) return [override];
  const cwd = process.cwd();
  return [
    path.join(cwd, DOCS_DIRNAME),
    path.join(cwd, "..", DOCS_DIRNAME),
    path.join(cwd, "..", "..", DOCS_DIRNAME),
  ];
}

/** Lists every .md source under the docs root, deterministically sorted. */
export function listDocSources(docsRoot: string): DocSource[] {
  const sources: DocSource[] = [];
  const walk = (dir: string, relDir: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      const rel = relDir === "" ? entry.name : `${relDir}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(path.join(dir, entry.name), rel);
        continue;
      }
      if (!entry.isFile()) continue;
      const slug = docSlugFromRelPath(rel);
      if (slug) sources.push({ relPath: rel, slug });
    }
  };
  walk(docsRoot, "");
  return sources;
}

/** Reads one docs source file as UTF-8 text. */
export function readDocSource(docsRoot: string, source: DocSource): string {
  return readFileSync(path.join(docsRoot, source.relPath), "utf8");
}
