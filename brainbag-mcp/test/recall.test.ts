import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildDoc,
  foldText,
  rankNotes,
  RecallIndex,
  tokenize,
  type IndexedDoc,
} from "../src/recallIndex.js";
import { recallResult } from "../src/tools/recall.js";

/** Build an IndexedDoc without touching the filesystem. */
function doc(relPath: string, content: string, mtimeMs = 0): IndexedDoc {
  return buildDoc(relPath, `/store/${relPath}`, content, mtimeMs);
}

interface NoteOptions {
  title: string;
  type?: string;
  permalink?: string;
  /** Extra raw frontmatter line, e.g. "modified: 2026-09-01". */
  extra?: string;
  body: string;
}

/** Render a note in the upstream grammar for the test store. */
function note(options: NoteOptions): string {
  const lines = [
    "---",
    `title: ${options.title}`,
    `type: ${options.type ?? "decision"}`,
    ...(options.permalink ? [`permalink: ${options.permalink}`] : []),
    ...(options.extra ? [options.extra] : []),
    "---",
    "",
    options.body,
  ];
  return `${lines.join("\n")}\n`;
}

let storeDir = "";

beforeEach(() => {
  storeDir = mkdtempSync(path.join(tmpdir(), "brainbag-recall-"));
});

afterEach(() => {
  rmSync(storeDir, { recursive: true, force: true });
});

function writeNote(relPath: string, content: string): void {
  const target = path.join(storeDir, relPath);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content, "utf8");
}

describe("tokenize", () => {
  it("degrades brackets, punctuation, and wikilinks to word boundaries", () => {
    expect(tokenize("- [decision] relates_to [[brainbag-mcp recall ranking]]")).toEqual([
      "decision",
      "relates",
      "brainbag",
      "mcp",
      "recall",
      "ranking",
    ]);
  });

  it("folds diacritics so accented prose matches its ASCII form", () => {
    expect(tokenize("Café naïve planning")).toEqual(["cafe", "naive", "planning"]);
  });

  it("drops stopwords and single characters", () => {
    expect(tokenize("a of the x y z planning")).toEqual(["planning"]);
  });
});

describe("foldText", () => {
  it("treats hyphens and spaces as the same separator", () => {
    expect(foldText("tf-idf")).toBe(foldText("tf idf"));
    expect(foldText("tf-idf")).toBe("tf idf");
  });
});

describe("rankNotes — ranking and ordering", () => {
  it("boosts an exact title-phrase match above a stronger body-only match", () => {
    const titleMatch = doc(
      "cascade-planning.md",
      note({
        title: "Cascade planning",
        permalink: "cascade-planning",
        body: "cascade planning mentioned once",
      }),
    );
    const bodyMatch = doc(
      "waterfall.md",
      note({
        title: "Waterfall notes",
        permalink: "waterfall",
        body: "cascade planning cascade planning cascade planning cascade planning",
      }),
    );
    const hits = rankNotes([bodyMatch, titleMatch], "cascade planning", 5, false);
    expect(hits.map((hit) => hit.permalink)).toEqual([
      "cascade-planning",
      "waterfall",
    ]);
  });

  it("ranks higher term frequency first when neither title matches", () => {
    const frequent = doc(
      "frequent.md",
      note({ title: "Neutral one", body: "cascade cascade cascade filler filler" }),
    );
    const sparse = doc(
      "sparse.md",
      note({ title: "Neutral two", body: "cascade filler filler" }),
    );
    const hits = rankNotes([sparse, frequent], "cascade", 5, false);
    expect(hits.map((hit) => hit.title)).toEqual(["Neutral one", "Neutral two"]);
  });

  it("breaks score ties by recency, newest first", () => {
    const older = doc(
      "a.md",
      note({
        title: "Twin notes",
        body: "shared signal",
        extra: "modified: 2026-09-01",
      }),
    );
    const newer = doc(
      "b.md",
      note({
        title: "Twin notes",
        body: "shared signal",
        extra: "modified: 2026-09-02",
      }),
    );
    const hits = rankNotes([older, newer], "shared signal", 5, false);
    expect(hits.map((hit) => hit.path)).toEqual([
      "/store/b.md",
      "/store/a.md",
    ]);
  });

  it("breaks recency ties by store path, ascending", () => {
    const first = doc(
      "a.md",
      note({
        title: "Twin notes",
        body: "shared signal",
        extra: "modified: 2026-09-01",
      }),
    );
    const second = doc(
      "b.md",
      note({
        title: "Twin notes",
        body: "shared signal",
        extra: "modified: 2026-09-01",
      }),
    );
    const hits = rankNotes([second, first], "shared signal", 5, false);
    expect(hits.map((hit) => hit.path)).toEqual([
      "/store/a.md",
      "/store/b.md",
    ]);
  });

  it("excludes documents with no term overlap", () => {
    const unrelated = doc("unrelated.md", note({ title: "Grocery list", body: "apples bananas" }));
    expect(rankNotes([unrelated], "zzzqqq", 5, false)).toEqual([]);
  });

  it("counts repeated query terms once, so query phrasing cannot reshuffle hits", () => {
    // Neutral titles keep the title-phrase boost out of the comparison —
    // this isolates token dedupe: "cascade cascade" must score identically
    // to "cascade" over the same docs.
    const docs = [
      doc("one.md", note({ title: "Neutral one", body: "cascade" })),
      doc("two.md", note({ title: "Neutral two", body: "cascade cascade" })),
    ];
    const single = rankNotes(docs, "cascade", 5, false);
    const repeated = rankNotes(docs, "cascade cascade", 5, false);
    expect(JSON.stringify(repeated)).toBe(JSON.stringify(single));
  });

  it("caps results at the limit after ordering", () => {
    const docs = [
      doc("one.md", note({ title: "Cascade one", body: "cascade" })),
      doc("two.md", note({ title: "Cascade two", body: "cascade cascade" })),
      doc("three.md", note({ title: "Cascade three", body: "cascade cascade cascade" })),
    ];
    const hits = rankNotes(docs, "cascade", 2, false);
    expect(hits.map((hit) => hit.title)).toEqual(["Cascade three", "Cascade two"]);
  });

  it("is deterministic for a given store state regardless of input order", () => {
    const docs = [
      doc("a.md", note({ title: "Alpha cascade", body: "signal one", extra: "modified: 2026-09-01" })),
      doc("b.md", note({ title: "Beta cascade", body: "signal two signal two", extra: "modified: 2026-09-02" })),
      doc("c.md", note({ title: "Gamma cascade", body: "signal three", extra: "modified: 2026-09-01" })),
    ];
    const forward = rankNotes(docs, "cascade signal", 5, true);
    const reversed = rankNotes([...docs].reverse(), "cascade signal", 5, true);
    expect(JSON.stringify(reversed)).toBe(JSON.stringify(forward));
  });
});

describe("rankNotes — hit shape and locators", () => {
  it("points heading matches at the heading slug", () => {
    const doc1 = doc(
      "note-one.md",
      note({
        title: "Note one",
        permalink: "note-one",
        body: "- [decision] ranking plans below\n\n## Ranking details\n\nThe ranking details live here: ranking is lexical in v1.",
      }),
    );
    const hits = rankNotes([doc1], "ranking details", 5, true);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.locator).toBe("#ranking-details");
    expect(hits[0]?.snippet).toBe("## Ranking details");
  });

  it("points non-heading matches at the file line, frontmatter included", () => {
    const doc2 = doc(
      "note-two.md",
      note({
        title: "Note two",
        permalink: "note-two",
        body: "Something else entirely.\n\nThe ranking details are here in prose.",
      }),
    );
    const hits = rankNotes([doc2], "ranking details", 5, true);
    expect(hits[0]?.locator).toBe("L9");
    expect(hits[0]?.snippet).toBe("The ranking details are here in prose.");
  });

  it("does not treat a heading inside a code fence as a heading", () => {
    const fenced = doc(
      "fence.md",
      note({
        title: "Fence note",
        permalink: "fence-note",
        body:
          "```bash\n## Ranking details\nranking inside a fence\n```\n\nranking prose line",
      }),
    );
    const hits = rankNotes([fenced], "ranking details", 5, false);
    expect(hits[0]?.locator).toBe("L8");
  });

  it("handles CRLF line endings when computing locators", () => {
    const content = note({
      title: "Note two",
      permalink: "note-two",
      body: "Something else entirely.\n\nThe ranking details are here in prose.",
    }).replace(/\n/g, "\r\n");
    const hits = rankNotes([doc("crlf.md", content)], "ranking details", 5, false);
    expect(hits[0]?.locator).toBe("L9");
  });

  it("falls back to L1 when only the title matches", () => {
    const titleOnly = doc(
      "aurora.md",
      note({ title: "Aurora planning", permalink: "aurora-planning", body: "nothing relevant here at all" }),
    );
    const hits = rankNotes([titleOnly], "aurora", 5, true);
    expect(hits[0]?.locator).toBe("L1");
    expect(hits[0]?.snippet).toBeUndefined();
  });

  it("omits snippets unless with_context is set", () => {
    const doc3 = doc(
      "snippet.md",
      note({ title: "Snippet note", permalink: "snippet-note", body: "the ranking details appear here" }),
    );
    const bare = rankNotes([doc3], "ranking details", 5, false);
    const withContext = rankNotes([doc3], "ranking details", 5, true);
    expect(bare[0]?.snippet).toBeUndefined();
    expect(withContext[0]?.snippet).toBe("the ranking details appear here");
  });
});

describe("empty store behavior", () => {
  it("indexes an empty store as zero documents", async () => {
    const index = await RecallIndex.build(storeDir, () => {});
    expect(index.size).toBe(0);
    expect(index.search("anything at all", 5, false)).toEqual([]);
  });

  it("returns capture guidance instead of an empty result on an empty store", async () => {
    const index = await RecallIndex.build(storeDir, () => {});
    const payload = recallResult(index, {
      query: "anything",
      limit: 5,
      with_context: false,
    });
    expect(payload.storeEmpty).toBe(true);
    if (payload.storeEmpty) {
      expect(payload.guidance).toContain(storeDir);
      expect(payload.guidance).toMatch(/remember/i);
    }
  });

  it("does not confuse a non-empty store with no matches for an empty store", async () => {
    writeNote(
      "real.md",
      note({ title: "Real note", permalink: "real-note", body: "meaningful content" }),
    );
    const index = await RecallIndex.build(storeDir, () => {});
    const payload = recallResult(index, {
      query: "zzzqqq",
      limit: 5,
      with_context: false,
    });
    expect(payload.storeEmpty).toBe(false);
    if (!payload.storeEmpty) {
      expect(payload.hits).toEqual([]);
    }
  });
});

describe("RecallIndex — scan and refresh", () => {
  it("scans nested notes and skips malformed ones without crashing", async () => {
    writeNote(
      "good.md",
      note({ title: "Good note", permalink: "good-note", body: "valid prose" }),
    );
    writeNote(
      "projects/inner.md",
      note({ title: "Inner note", permalink: "inner-note", body: "nested signal" }),
    );
    writeNote("broken.md", "---\n: : :\n---\n");
    const onError = vi.fn();
    const index = await RecallIndex.build(storeDir, onError);

    expect(index.size).toBe(2);
    expect(onError).toHaveBeenCalledTimes(1);
    const hits = index.search("nested signal", 5, false);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.path.endsWith("projects/inner.md")).toBe(true);
  });

  it("picks up added and removed notes on rescan", async () => {
    writeNote(
      "first.md",
      note({ title: "First note", permalink: "first-note", body: "alpha opening" }),
    );
    const index = await RecallIndex.build(storeDir, () => {});
    expect(index.size).toBe(1);

    writeNote(
      "second.md",
      note({ title: "Second note", permalink: "second-note", body: "beta entry" }),
    );
    await index.rescan();
    expect(index.size).toBe(2);
    expect(index.search("beta entry", 5, false)).toHaveLength(1);

    rmSync(path.join(storeDir, "second.md"));
    await index.rescan();
    expect(index.size).toBe(1);
    expect(index.search("beta entry", 5, false)).toEqual([]);
  });

  it("survives concurrent rescans", async () => {
    writeNote(
      "only.md",
      note({ title: "Only note", permalink: "only-note", body: "stable signal" }),
    );
    const index = await RecallIndex.build(storeDir, () => {});
    await Promise.all([index.rescan(), index.rescan()]);
    expect(index.size).toBe(1);
  });
});
