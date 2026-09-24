import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { NoteParseError, type NoteLike } from "../src/grammar.js";
import {
  NoteRefResolutionError,
  resolveNoteRef,
} from "../src/resolve.js";
import { StoreError, writeNote } from "../src/store.js";

async function tempStore(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "brainbag-resolve-store-"));
}

const NOTE: NoteLike = {
  frontmatter: {
    title: "Watcher lag",
    type: "learning",
    permalink: "watcher-lag",
    tags: [],
  },
  lines: [
    { kind: "observation", category: "learning", text: "watchers lag writes" },
  ],
};

describe("resolveNoteRef", () => {
  it("resolves by store-relative path, absolute in-store path, permalink, and title", async () => {
    const store = await tempStore();
    await writeNote(store, "topics/watcher-lag.md", NOTE);

    const byRelative = await resolveNoteRef(store, "topics/watcher-lag.md");
    expect(byRelative.kind).toBe("path");
    expect(byRelative.relPath).toBe("topics/watcher-lag.md");

    const byAbsolute = await resolveNoteRef(
      store,
      path.join(store, "topics/watcher-lag.md"),
    );
    expect(byAbsolute.kind).toBe("path");
    expect(byAbsolute.relPath).toBe("topics/watcher-lag.md");

    const byPermalink = await resolveNoteRef(store, "watcher-lag");
    expect(byPermalink.kind).toBe("permalink");

    const byTitle = await resolveNoteRef(store, "Watcher lag");
    expect(byTitle.kind).toBe("title");
    expect(byTitle.note.frontmatter.permalink).toBe("watcher-lag");
  });

  it("prefers exact matches, then a unique case-insensitive one", async () => {
    const store = await tempStore();
    await writeNote(store, "watcher-lag.md", NOTE);

    const loose = await resolveNoteRef(store, "watcher LAG");
    expect(loose.note.frontmatter.permalink).toBe("watcher-lag");
  });

  it("errors on ambiguity, nothing found, empty refs, and missing paths", async () => {
    const store = await tempStore();
    await writeNote(store, "a/watcher-lag.md", NOTE);
    await writeNote(
      store,
      "b/watcher-lag.md",
      {
        ...NOTE,
        frontmatter: { ...NOTE.frontmatter, permalink: "watcher-lag-two" },
      },
    );

    const ambiguous = resolveNoteRef(store, "Watcher lag");
    await expect(ambiguous).rejects.toThrow(NoteRefResolutionError);
    await expect(ambiguous).rejects.toThrow(/matches 2 notes/);
    // Candidates name the competing notes so the caller can pick a path.
    await expect(ambiguous).rejects.toMatchObject({
      candidates: ["a/watcher-lag.md", "b/watcher-lag.md"],
    });

    await expect(resolveNoteRef(store, "Nothing like this")).rejects.toThrow(
      /no note matches/,
    );
    await expect(resolveNoteRef(store, "   ")).rejects.toThrow(
      /must not be empty/,
    );
    await expect(resolveNoteRef(store, "ghost/path.md")).rejects.toThrow(
      /no note at path/,
    );
  });

  it("lets a malformed sibling note be skipped, but addresses it by path", async () => {
    const store = await tempStore();
    await writeNote(store, "good.md", NOTE);
    await writeFile(
      path.join(store, "broken.md"),
      "---\n[1, 2, 3]\n---\n\nbody\n",
      "utf8",
    );

    // Title resolution skips the malformed note instead of failing.
    const resolved = await resolveNoteRef(store, "Watcher lag");
    expect(resolved.relPath).toBe("good.md");

    // By path, the parse failure surfaces with the path in context.
    const byPath = resolveNoteRef(store, "broken.md");
    await expect(byPath).rejects.toThrow(NoteParseError);
    await expect(byPath).rejects.toThrow(/broken\.md/);
  });

  it("refuses absolute paths outside the store", async () => {
    const store = await tempStore();
    await writeNote(store, "watcher-lag.md", NOTE);

    const escape = resolveNoteRef(store, "/etc/passwd.md");
    await expect(escape).rejects.toThrow(StoreError);
    await expect(escape).rejects.toThrow(/must be relative to the store/);
  });
});
