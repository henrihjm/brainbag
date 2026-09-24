import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseNote, type NoteLike } from "../src/grammar.js";
import { linkRelation } from "../src/tools/link.js";
import { writeNote } from "../src/store.js";

async function tempStore(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "brainbag-link-store-"));
}

const SOURCE_NOTE: NoteLike = {
  frontmatter: {
    title: "Defer semantic recall to v2",
    type: "decision",
    permalink: "defer-semantic-recall-to-v2",
    tags: ["brainbag-mcp"],
  },
  lines: [
    {
      kind: "observation",
      category: "decision",
      text: "recall ships lexical-only in v1",
    },
  ],
};

const TARGET_NOTE: NoteLike = {
  frontmatter: {
    title: "Brainbag-mcp recall ranking",
    permalink: "brainbag-mcp-recall-ranking",
    tags: [],
  },
  lines: [
    {
      kind: "observation",
      category: "learning",
      text: "tf-idf plus title boost",
    },
  ],
};

async function readStored(store: string, relPath: string) {
  const text = await readFile(path.join(store, relPath), "utf8");
  return parseNote(text);
}

describe("linkRelation — add", () => {
  it("adds a relation line, starting the relations block at the end of the body", async () => {
    const store = await tempStore();
    await writeNote(store, "defer-semantic-recall-to-v2.md", SOURCE_NOTE);
    await writeNote(store, "brainbag-mcp-recall-ranking.md", TARGET_NOTE);

    const result = await linkRelation(store, {
      from: "Defer semantic recall to v2",
      to: "brainbag-mcp-recall-ranking",
    });

    expect(result.action).toBe("added");
    expect(result.relation).toBe("relates_to");
    expect(result.warning).toBeUndefined();
    expect(result.source).toBe(
      path.join(store, "defer-semantic-recall-to-v2.md"),
    );
    // A resolvable target is canonicalized to the linked note's title —
    // the Obsidian-canonical wikilink form.
    expect(result.target).toBe("Brainbag-mcp recall ranking");

    const stored = await readStored(store, "defer-semantic-recall-to-v2.md");
    expect(stored.lines).toEqual([
      ...SOURCE_NOTE.lines,
      {
        kind: "relation",
        relation: "relates_to",
        target: "Brainbag-mcp recall ranking",
      },
    ]);
  });

  it("is idempotent — a second identical add reports exists and rewrites nothing", async () => {
    const store = await tempStore();
    await writeNote(store, "defer-semantic-recall-to-v2.md", SOURCE_NOTE);
    await writeNote(store, "brainbag-mcp-recall-ranking.md", TARGET_NOTE);

    await linkRelation(store, {
      from: "defer-semantic-recall-to-v2",
      to: "Brainbag-mcp recall ranking",
    });
    const afterFirst = await readFile(
      path.join(store, "defer-semantic-recall-to-v2.md"),
      "utf8",
    );

    const second = await linkRelation(store, {
      from: "defer-semantic-recall-to-v2",
      to: "Brainbag-mcp recall ranking",
    });
    const afterSecond = await readFile(
      path.join(store, "defer-semantic-recall-to-v2.md"),
      "utf8",
    );

    expect(second.action).toBe("exists");
    expect(afterSecond).toBe(afterFirst);
  });

  it("inserts after the last relation line, keeping relations contiguous", async () => {
    const store = await tempStore();
    const withProse: NoteLike = {
      ...SOURCE_NOTE,
      lines: [
        ...SOURCE_NOTE.lines,
        { kind: "relation", relation: "relates_to", target: "Store" },
        { kind: "other", text: "Trailing prose stays where it is." },
      ],
    };
    await writeNote(store, "defer-semantic-recall-to-v2.md", withProse);
    await writeNote(store, "brainbag-mcp-recall-ranking.md", TARGET_NOTE);

    await linkRelation(store, {
      from: "defer-semantic-recall-to-v2",
      to: "brainbag-mcp-recall-ranking",
      relation: "contradicts",
    });

    const stored = await readStored(store, "defer-semantic-recall-to-v2.md");
    expect(stored.lines.map((line) => line.kind)).toEqual([
      "observation",
      "relation",
      "relation",
      "other",
    ]);
  });

  it("supports custom relations and warns on a dangling target", async () => {
    const store = await tempStore();
    await writeNote(store, "defer-semantic-recall-to-v2.md", SOURCE_NOTE);

    const custom = await linkRelation(store, {
      from: "defer-semantic-recall-to-v2",
      to: "Not written yet",
      relation: "contradicts",
    });

    expect(custom.action).toBe("added");
    expect(custom.warning).toMatch(/dangling reference/);
    expect(custom.target).toBe("Not written yet");
    const stored = await readStored(store, "defer-semantic-recall-to-v2.md");
    expect(stored.lines.at(-1)).toEqual({
      kind: "relation",
      relation: "contradicts",
      target: "Not written yet",
    });
  });

  it("quotes a multi-word relation per the upstream grammar", async () => {
    const store = await tempStore();
    await writeNote(store, "defer-semantic-recall-to-v2.md", SOURCE_NOTE);

    await linkRelation(store, {
      from: "defer-semantic-recall-to-v2",
      to: "Not written yet",
      relation: "depends on",
    });

    const raw = await readFile(
      path.join(store, "defer-semantic-recall-to-v2.md"),
      "utf8",
    );
    expect(raw).toContain('- "depends on" [[Not written yet]]');
  });

  it("preserves the rest of the note verbatim — prose, observations, extra frontmatter", async () => {
    const store = await tempStore();
    const rich: NoteLike = {
      ...SOURCE_NOTE,
      extraFrontmatter: { created: "2026-09-01T00:00:00.000Z" },
      lines: [
        { kind: "other", text: "# Decision log" },
        ...SOURCE_NOTE.lines,
        { kind: "other", text: "Some human prose in between." },
      ],
    };
    await writeNote(store, "defer-semantic-recall-to-v2.md", rich);
    await writeNote(store, "brainbag-mcp-recall-ranking.md", TARGET_NOTE);

    await linkRelation(store, {
      from: "defer-semantic-recall-to-v2",
      to: "brainbag-mcp-recall-ranking",
    });

    const stored = await readStored(store, "defer-semantic-recall-to-v2.md");
    expect(stored.extraFrontmatter?.["created"]).toBe(
      "2026-09-01T00:00:00.000Z",
    );
    expect(stored.lines.slice(0, -1)).toEqual(rich.lines);
    expect(stored.lines.at(-1)).toEqual({
      kind: "relation",
      relation: "relates_to",
      target: "Brainbag-mcp recall ranking",
    });
  });
});

describe("linkRelation — remove", () => {
  it("strips the relation line and is idempotent about it", async () => {
    const store = await tempStore();
    const linked: NoteLike = {
      ...SOURCE_NOTE,
      lines: [
        ...SOURCE_NOTE.lines,
        { kind: "relation", relation: "relates_to", target: "Store" },
      ],
    };
    await writeNote(store, "defer-semantic-recall-to-v2.md", linked);

    const removed = await linkRelation(store, {
      from: "defer-semantic-recall-to-v2",
      to: "Store",
      remove: true,
    });
    expect(removed.action).toBe("removed");
    const afterRemove = await readStored(
      store,
      "defer-semantic-recall-to-v2.md",
    );
    expect(afterRemove.lines).toEqual(SOURCE_NOTE.lines);

    const again = await linkRelation(store, {
      from: "defer-semantic-recall-to-v2",
      to: "Store",
      remove: true,
    });
    expect(again.action).toBe("absent");
    const afterAgain = await readFile(
      path.join(store, "defer-semantic-recall-to-v2.md"),
      "utf8",
    );
    // The idempotent remove rewrote nothing.
    expect(afterAgain).toContain("recall ships lexical-only in v1");
  });

  it("removes only the exact relation, leaving other relations alone", async () => {
    const store = await tempStore();
    const linked: NoteLike = {
      ...SOURCE_NOTE,
      lines: [
        { kind: "relation", relation: "relates_to", target: "Store" },
        { kind: "relation", relation: "contradicts", target: "Store" },
      ],
    };
    await writeNote(store, "defer-semantic-recall-to-v2.md", linked);

    await linkRelation(store, {
      from: "defer-semantic-recall-to-v2",
      to: "Store",
      relation: "relates_to",
      remove: true,
    });

    const stored = await readStored(store, "defer-semantic-recall-to-v2.md");
    expect(stored.lines).toEqual([
      { kind: "relation", relation: "contradicts", target: "Store" },
    ]);
  });
});

describe("linkRelation — errors", () => {
  it("errors when the source note does not resolve", async () => {
    const store = await tempStore();
    await expect(
      linkRelation(store, { from: "Ghost note", to: "Anything" }),
    ).rejects.toThrow(/no note matches/);
  });
});
