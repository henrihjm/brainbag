import { mkdir, mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { renderNote, type NoteLike } from "../src/grammar.js";
import {
  resolveStorePath,
  StoreError,
  writeNote,
  writeNoteText,
} from "../src/store.js";

async function tempStore(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "brainbag-store-"));
}

const SAMPLE_NOTE: NoteLike = {
  frontmatter: {
    title: "Watcher lag",
    type: "learning",
    permalink: "watcher-lag",
    tags: ["fs"],
  },
  lines: [
    { kind: "observation", category: "learning", text: "watchers lag writes" },
    { kind: "relation", relation: "relates_to", target: "Store" },
  ],
};

describe("resolveStorePath", () => {
  const store = "/tmp/store";

  it("resolves plain and nested note paths", () => {
    expect(resolveStorePath(store, "note.md")).toBe(
      path.resolve(store, "note.md"),
    );
    expect(resolveStorePath(store, "topics/decision.md")).toBe(
      path.resolve(store, "topics/decision.md"),
    );
  });

  it("rejects absolute paths, escapes, non-notes, and hidden segments", () => {
    expect(() => resolveStorePath(store, "/etc/passwd.md")).toThrow(StoreError);
    expect(() => resolveStorePath(store, "../outside.md")).toThrow(StoreError);
    expect(() => resolveStorePath(store, "topics/../../outside.md")).toThrow(
      StoreError,
    );
    expect(() => resolveStorePath(store, "note.txt")).toThrow(StoreError);
    expect(() => resolveStorePath(store, ".hidden/note.md")).toThrow(StoreError);
    expect(() => resolveStorePath(store, "")).toThrow(StoreError);
    expect(() => resolveStorePath(store, ".md")).toThrow(StoreError);
  });
});

describe("writeNoteText / writeNote", () => {
  it("writes a rendered note and reports the absolute path", async () => {
    const store = await tempStore();
    const written = await writeNote(store, "watcher-lag.md", SAMPLE_NOTE);
    expect(written).toBe(path.resolve(store, "watcher-lag.md"));
    expect(await readFile(written, "utf8")).toBe(renderNote(SAMPLE_NOTE));
  });

  it("overwrites an existing note atomically", async () => {
    const store = await tempStore();
    await writeNote(store, "watcher-lag.md", SAMPLE_NOTE);
    const updated = {
      ...SAMPLE_NOTE,
      frontmatter: { ...SAMPLE_NOTE.frontmatter, title: "Watcher lag (v2)" },
    };
    await writeNote(store, "watcher-lag.md", updated);
    expect(await readFile(path.join(store, "watcher-lag.md"), "utf8")).toBe(
      renderNote(updated),
    );
  });

  it("creates nested directories and leaves no temp files behind", async () => {
    const store = await tempStore();
    await writeNote(store, "topics/deep/note.md", SAMPLE_NOTE);
    expect(await readFile(path.join(store, "topics/deep/note.md"), "utf8")).toBe(
      renderNote(SAMPLE_NOTE),
    );
    const rootEntries = await readdir(store);
    expect(rootEntries).toContain("topics");
    for (const entry of rootEntries) {
      expect(entry.startsWith(".")).toBe(false);
    }
  });

  it("refuses unsafe paths and propagates write failures as StoreError", async () => {
    const store = await tempStore();
    await expect(writeNote(store, "../escape.md", SAMPLE_NOTE)).rejects.toThrow(
      StoreError,
    );
    await expect(writeNote(store, "note.txt", SAMPLE_NOTE)).rejects.toThrow(
      StoreError,
    );
    // A directory where the note should be makes rename fail → StoreError.
    await mkdir(path.join(store, "blocker.md"), { recursive: true });
    await expect(
      writeNoteText(store, "blocker.md", "content"),
    ).rejects.toThrow(StoreError);
  });

  it("writes raw text through writeNoteText", async () => {
    const store = await tempStore();
    const written = await writeNoteText(store, "raw.md", "---\ntitle: R\n");
    expect(await readFile(written, "utf8")).toBe("---\ntitle: R\n");
  });
});
