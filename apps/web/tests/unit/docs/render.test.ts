import { describe, expect, it, vi } from "vitest";

import { rewriteHref } from "@/lib/docs/links";
import { renderDoc, tokenPlainText } from "@/lib/docs/render";
import { buildDocsIndex, resolveDocsTree } from "@/lib/docs-index";
import { DOCS_ROOT_ENV, GITHUB_BLOB_ROOT } from "@/lib/docs/sources";

import { FIXTURE_DOCS, makeDocsTree } from "./helpers";

const KNOWN_URLS = new Set([
  "/docs",
  "/docs/reference/install",
  "/docs/reference/basic-memory-cli",
  "/docs/concepts/the-store",
  "/docs/tutorials/personal-5-minutes",
]);

describe("rewriteHref", () => {
  const ctx = { docRelDir: "reference", knownDocUrls: KNOWN_URLS };

  it("rewrites known docs pages to their /docs route", () => {
    expect(rewriteHref("install.md", ctx)).toBe("/docs/reference/install");
    expect(rewriteHref("install.md#steps", ctx)).toBe("/docs/reference/install#steps");
    expect(rewriteHref("../concepts/the-store.md", { ...ctx, docRelDir: "concepts" })).toBe(
      "/docs/concepts/the-store",
    );
  });

  it("sends repo files outside the docs tree to GitHub", () => {
    expect(rewriteHref("../../AGENTS.md", ctx)).toBe(`${GITHUB_BLOB_ROOT}/AGENTS.md`);
  });

  it("falls back to GitHub for docs paths that do not resolve", () => {
    expect(rewriteHref("missing-page.md", ctx)).toBe(
      `${GITHUB_BLOB_ROOT}/docs/reference/missing-page.md`,
    );
  });

  it("passes through absolute urls and same-page anchors", () => {
    expect(rewriteHref("https://example.com", ctx)).toBe("https://example.com");
    expect(rewriteHref("#section", ctx)).toBe("#section");
  });
});

describe("renderDoc", () => {
  const install = FIXTURE_DOCS["reference/install.md"];
  const rendered = renderDoc({
    markdown: install,
    docRelPath: "reference/install.md",
    knownDocUrls: KNOWN_URLS,
  });

  it("extracts the title from the first depth-1 heading", () => {
    expect(rendered.title).toBe("Install");
  });

  it("collects headings in document order with depth", () => {
    expect(rendered.headings).toEqual([
      { id: "install", text: "Install", depth: 1 },
      { id: "steps", text: "Steps", depth: 2 },
    ]);
  });

  it("adds GitHub-compatible anchor ids to the html", () => {
    expect(rendered.html).toContain('<h1 id="install">');
    expect(rendered.html).toContain('<h2 id="steps">');
  });

  it("deduplicates heading slugs", () => {
    const twice = renderDoc({
      markdown: "# Steps\n\n# Steps",
      docRelPath: "reference/install.md",
      knownDocUrls: KNOWN_URLS,
    });
    expect(twice.html).toContain('<h1 id="steps">');
    expect(twice.html).toContain('<h1 id="steps-1">');
  });

  it("rewrites relative docs links in the rendered html", () => {
    const store = renderDoc({
      markdown: FIXTURE_DOCS["concepts/the-store.md"],
      docRelPath: "concepts/the-store.md",
      knownDocUrls: KNOWN_URLS,
    });
    expect(store.html).toContain('href="/docs/reference/install"');
    expect(rendered.html).toContain(`href="${GITHUB_BLOB_ROOT}/AGENTS.md"`);
  });

  it("reduces the body to plain text that stays searchable", () => {
    expect(rendered.bodyText).toContain("prerelease=allow");
    expect(rendered.bodyText).toContain("Five idempotent steps");
    expect(rendered.bodyText).not.toContain("<h1>");
    expect(rendered.bodyText).not.toContain("AGENTS.md](../..");
  });

  it("keeps code block content in the plain-text body", () => {
    const withCode = renderDoc({
      markdown: "# T\n\nBefore\n\n```bash\nnpm run dev\n```\n\nAfter.",
      docRelPath: "reference/install.md",
      knownDocUrls: KNOWN_URLS,
    });
    expect(withCode.bodyText).toContain("npm run dev");
  });

  it("flattens a plain text token", () => {
    const token = { type: "text", text: "hello", raw: "hello" } as never;
    expect(tokenPlainText(token)).toBe("hello");
  });
});

describe("buildDocsIndex", () => {
  it("produces the spec-shaped entries for every docs page", () => {
    const { entries } = buildDocsIndex(makeDocsTree(FIXTURE_DOCS));
    expect(entries).toHaveLength(5);

    const install = entries.find((entry) => entry.url === "/docs/reference/install");
    expect(install).toMatchObject({
      id: "/docs/reference/install",
      title: "Install",
    });
    expect(install?.headings).toContain("Steps");
    expect(install?.body).toContain("prerelease=allow");

    const index = entries.find((entry) => entry.url === "/docs");
    expect(index?.title).toBe("Brainbag docs");
    expect(index?.body).toContain("front door");
  });
});

describe("resolveDocsTree", () => {
  it("throws a build error when no docs tree is found", () => {
    vi.stubEnv(DOCS_ROOT_ENV, "/nonexistent/docs-root");
    try {
      expect(() => resolveDocsTree()).toThrow(/docs tree not found/);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
