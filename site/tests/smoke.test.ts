import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// The install contract, byte-pinned here independently of the component so
// drift fails loudly: clone-then-run, exactly what install.sh fulfills today.
const INSTALL_CMD =
  "git clone https://github.com/henrihjm/brainbag.git && cd brainbag && ./install.sh";

function htmlFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? htmlFiles(join(dir, entry.name))
      : entry.name.endsWith(".html")
        ? [join(dir, entry.name)]
        : [],
  );
}

function mdFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? mdFiles(join(dir, entry.name)).map((f) => `${entry.name}/${f}`)
      : entry.name.endsWith(".md")
        ? [entry.name]
        : [],
  );
}

const distDir = join(process.cwd(), "dist");
const pages = htmlFiles(distDir).map((path) => ({ path, html: readFileSync(path, "utf8") }));
// The pitch page is the ROOT index — dist/docs/index.html also ends with
// "index.html", so a suffix match picks the wrong page.
const pitch = pages.find((page) => page.path === join(distDir, "index.html"));
if (!pitch) {
  throw new Error("dist/index.html not found — the globalSetup build failed or dist was removed");
}

// Astro escapes `&` as `&amp;` in text and attributes; the install command's
// `&&` is the only entity our copy produces, so decode for the byte-compare.
const decoded = (html: string): string => html.replaceAll("&amp;", "&");

describe("pitch page", () => {
  it("prints the install command byte-identically", () => {
    expect(decoded(pitch.html)).toContain(INSTALL_CMD);
  });

  it("ships the README's comparison table: 5 columns, 7 data rows", () => {
    const html = pitch.html;
    expect(html.match(/<th\b/g)?.length).toBe(5);
    expect(html.match(/<tr\b/g)?.length).toBe(8); // header row + 7 data rows
    for (const header of ["Tool", "Wiring", "Capture", "Recall", "Day one?"]) {
      expect(html).toContain(header);
    }
    expect(html).toContain("You (no AI)");
    expect(html).toContain("Yes, via cloud");
    expect(html).toContain("gets nothing, silently");
  });
});

describe("built site", () => {
  it("never names the old product", () => {
    for (const page of pages) {
      // Visible text only, as a standalone word: "ChatGPT" legitimately
      // contains "PT"; the criterion is the old product name "PT".
      const visible = page.html.replace(/<[^>]*>/g, " ");
      expect(visible, relative(distDir, page.path)).not.toMatch(/\bPT\b/);
    }
  });

  it("never hardcodes a version pin outside a dated verification note", () => {
    for (const page of pages) {
      // The plugin page's caveat names the release it was re-verified against,
      // with the date — that sentence is the sanctioned exception. Strip it
      // (whitespace-tolerant: the source wraps lines), then require no other
      // three-part version number anywhere.
      const withoutDatedNote = page.html.replace(
        /[Vv]erified\s+against\s+basic-memory\s+\d+\.\d+\.\d+\s*\([A-Z][a-z]+\s+\d{1,2},\s+\d{4}\)/g,
        "",
      );
      expect(withoutDatedNote, relative(distDir, page.path)).not.toMatch(/\d+\.\d+\.\d+/);
    }
  });
});

// The docs contract from the spec: every page the brief enumerates exists,
// carries the schema's frontmatter, and links resolve in the built site.
// (The spec says "twelve" but enumerates thirteen files — the enumeration is
// the contract: getting-started + six connect guides + six further pages.)
const DOCS_SRC = join(process.cwd(), "src", "content", "docs");
const EXPECTED_DOCS = [
  "getting-started.md",
  "connect/claude-code.md",
  "connect/claude-desktop.md",
  "connect/cursor.md",
  "connect/codex.md",
  "connect/vscode.md",
  "connect/chatgpt.md",
  "semantic-search.md",
  "plugin.md",
  "import.md",
  "sync.md",
  "conventions.md",
  "limitations.md",
];

const CONNECT_SLUGS = [
  "claude-code",
  "claude-desktop",
  "cursor",
  "codex",
  "vscode",
  "chatgpt",
];

function frontmatterOf(raw: string): Record<string, string> {
  const match = raw.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return {};
  const fields: Record<string, string> = {};
  for (const line of match[1].split("\n")) {
    const m = line.match(/^(title|description|order|source):\s*(.*)$/);
    if (m) fields[m[1]] = m[2].replace(/^"|"$/g, "");
  }
  return fields;
}

describe("docs collection", () => {
  it("has exactly the enumerated set of docs pages", () => {
    expect(mdFiles(DOCS_SRC).sort()).toEqual([...EXPECTED_DOCS].sort());
  });

  it("carries title, description, order, and source frontmatter", () => {
    const seenOrders = new Set<string>();
    for (const rel of EXPECTED_DOCS) {
      expect(existsSync(join(DOCS_SRC, rel)), rel).toBe(true);
      const fields = frontmatterOf(readFileSync(join(DOCS_SRC, rel), "utf8"));
      expect(fields.title, `${rel} title`).toBeTruthy();
      expect(fields.description, `${rel} description`).toBeTruthy();
      expect(fields.source, `${rel} source provenance`).toBeTruthy();
      expect(fields.order, `${rel} order`).toMatch(/^\d+$/);
      expect(seenOrders.has(fields.order), `duplicate order ${fields.order}`).toBe(false);
      seenOrders.add(fields.order);
    }
  });

  it("carries the dated re-verification note on the plugin page", () => {
    const plugin = pages.find(
      (p) => relative(distDir, p.path) === join("docs", "plugin", "index.html"),
    );
    expect(plugin, "built plugin page").toBeDefined();
    expect(plugin!.html).toMatch(
      /[Vv]erified\s+against\s+basic-memory\s+\d+\.\d+\.\d+\s*\([A-Z][a-z]+\s+\d{1,2},\s+\d{4}\)/,
    );
  });

  it("keeps the limitations page linked from every docs page's nav", () => {
    const docsPages = pages.filter((p) => relative(distDir, p.path).startsWith("docs"));
    expect(docsPages.length).toBeGreaterThanOrEqual(EXPECTED_DOCS.length);
    for (const page of docsPages) {
      expect(page.html, relative(distDir, page.path)).toContain('href="/docs/limitations"');
    }
  });

  it("cross-links the connect pages", () => {
    for (const slug of CONNECT_SLUGS) {
      // Astro builds in directory format: each route is <slug>/index.html.
      const page = pages.find(
        (p) => relative(distDir, p.path) === join("docs", "connect", slug, "index.html"),
      );
      expect(page, slug).toBeDefined();
      const linksToOthers = page!.html.match(/href="\/docs\/connect\//g)?.length ?? 0;
      // Footer lists the other five; the sidebar adds nothing narrower.
      expect(linksToOthers, `${slug} links other connect pages`).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("internal links", () => {
  type InternalLink = { href: string; frag: string };

  function internalLinks(html: string): InternalLink[] {
    return [...html.matchAll(/href="(\/[^"]*)"/g)].map((m) => {
      const href = m[1];
      const hash = href.indexOf("#");
      return hash === -1
        ? { href, frag: "" }
        : { href: href.slice(0, hash), frag: href.slice(hash + 1) };
    });
  }

  function resolve(href: string): string | null {
    if (href.startsWith("//")) return null; // protocol-relative → external
    const clean = href === "/" ? "" : href.endsWith("/") ? href.slice(0, -1) : href;
    const candidates =
      clean === ""
        ? [join(distDir, "index.html")]
        : [
            join(distDir, `${clean}.html`),
            join(distDir, clean, "index.html"),
            join(distDir, clean), // static assets like /favicon.svg
          ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate;
    }
    return null;
  }

  it("resolves every internal href in the built site — including fragments", () => {
    for (const page of pages) {
      for (const { href, frag } of internalLinks(page.html)) {
        const target = resolve(href);
        expect(target, `${relative(distDir, page.path)} → ${href}`).not.toBeNull();
        if (frag) {
          const targetHtml = readFileSync(target!, "utf8");
          expect(targetHtml, `fragment of ${href}#${frag}`).toContain(`id="${frag}"`);
        }
      }
    }
  });
});
