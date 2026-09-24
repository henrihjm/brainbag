import { exec } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NoteParseError, parseNote, type NoteLike } from "../src/grammar.js";
import type { BrainbagConfig } from "../src/config.js";
import { NoteRefResolutionError } from "../src/resolve.js";
import { forgetNote } from "../src/tools/forget.js";
import { readNote, writeNote, writeNoteText } from "../src/store.js";

const execAsync = promisify(exec);

async function tempStore(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "brainbag-store-"));
}

async function tempState(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "brainbag-state-"));
}

function configWith(store: string, state: string): BrainbagConfig {
  return { storeDir: store, stateDir: state };
}

const SAMPLE_NOTE: NoteLike = {
  frontmatter: {
    title: "Watcher lag",
    type: "learning",
    permalink: "watcher-lag",
    tags: ["fs"],
  },
  extraFrontmatter: { created: "2026-09-01T00:00:00.000Z" },
  lines: [
    { kind: "observation", category: "learning", text: "watchers lag writes" },
    { kind: "relation", relation: "relates_to", target: "Store" },
  ],
};

describe("forgetNote", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("tombstones the note, removes the original, and logs the same record", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-24T12:34:56.789Z"));
    const store = await tempStore();
    const state = await tempState();
    await writeNote(store, "watcher-lag.md", SAMPLE_NOTE);

    const result = await forgetNote(configWith(store, state), {
      note: "Watcher lag",
      reason: "superseded by a newer decision",
    });

    // The original is gone from the store.
    expect(await readNote(store, "watcher-lag.md")).toBeNull();

    // The tombstone preserves the note and carries the audit frontmatter.
    const tombstoneText = await readFile(result.tombstone_path, "utf8");
    const tombstone = parseNote(tombstoneText);
    expect(tombstone.frontmatter.title).toBe("Watcher lag");
    expect(tombstone.frontmatter.permalink).toBe("watcher-lag");
    expect(tombstone.frontmatter.type).toBe("learning");
    expect(tombstone.extraFrontmatter?.["original_path"]).toBe(
      result.original_path,
    );
    expect(tombstone.extraFrontmatter?.["deleted_at"]).toBe(
      "2026-09-24T12:34:56.789Z",
    );
    expect(tombstone.extraFrontmatter?.["reason"]).toBe(
      "superseded by a newer decision",
    );
    // Pre-existing extra frontmatter (upstream `created`) survives.
    expect(tombstone.extraFrontmatter?.["created"]).toBe(
      "2026-09-01T00:00:00.000Z",
    );
    // The body is preserved through the tombstone round-trip.
    expect(tombstone.lines).toEqual(SAMPLE_NOTE.lines);

    // The JSONL trail holds the same record.
    const log = await readFile(path.join(state, "audit", "log.jsonl"), "utf8");
    const lines = log.trim().split("\n");
    expect(lines).toHaveLength(1);
    const record = JSON.parse(lines[0] ?? "") as Record<string, unknown>;
    expect(record["original_path"]).toBe(result.original_path);
    expect(record["deleted_at"]).toBe("2026-09-24T12:34:56.789Z");
    expect(record["reason"]).toBe("superseded by a newer decision");
    expect(record["permalink"]).toBe("watcher-lag");
    expect(record["title"]).toBe("Watcher lag");
    expect(record["tombstone_path"]).toBe(result.tombstone_path);

    // The result tells the caller exactly where things went.
    expect(result.original_path).toBe(path.join(store, "watcher-lag.md"));
    expect(result.tombstone_path).toBe(
      path.join(state, "audit", "2026-09-24T12:34:56.789Z-watcher-lag.md"),
    );
  });

  it("restore hint actually restores the note when executed", async () => {
    const store = await tempStore();
    const state = await tempState();
    await writeNote(store, "watcher-lag.md", SAMPLE_NOTE);

    const result = await forgetNote(configWith(store, state), {
      note: "watcher-lag",
    });

    await execAsync(result.restore_hint);

    const restored = await readNote(store, "watcher-lag.md");
    expect(restored).not.toBeNull();
    expect(restored?.note.frontmatter.title).toBe("Watcher lag");
    expect(restored?.note.frontmatter.permalink).toBe("watcher-lag");
    expect(restored?.note.lines).toEqual(SAMPLE_NOTE.lines);
    // The mv-based restore carries the audit frontmatter with it — the note
    // is whole and valid, and its removal history travels with it.
    expect(restored?.note.extraFrontmatter?.["original_path"]).toBe(
      result.original_path,
    );
  });

  it("omits the reason key everywhere when no reason is given", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-24T12:00:00.000Z"));
    const store = await tempStore();
    const state = await tempState();
    await writeNote(store, "watcher-lag.md", SAMPLE_NOTE);

    const result = await forgetNote(configWith(store, state), {
      note: "Watcher lag",
    });

    const tombstoneText = await readFile(result.tombstone_path, "utf8");
    expect(tombstoneText).not.toMatch(/^reason:/m);
    const log = await readFile(path.join(state, "audit", "log.jsonl"), "utf8");
    const record = JSON.parse(log.trim()) as Record<string, unknown>;
    expect(record).not.toHaveProperty("reason");
  });

  it("accepts an absolute store path, as recall cites it", async () => {
    const store = await tempStore();
    const state = await tempState();
    await writeNote(store, "topics/nested/watcher-lag.md", SAMPLE_NOTE);

    const result = await forgetNote(configWith(store, state), {
      note: path.join(store, "topics/nested/watcher-lag.md"),
    });

    expect(result.original_path).toBe(
      path.join(store, "topics/nested/watcher-lag.md"),
    );
    expect(await readNote(store, "topics/nested/watcher-lag.md")).toBeNull();
    // The tombstone flattens into the audit dir; the record keeps the
    // nested original path so restore returns it to the right place.
    expect(path.dirname(result.tombstone_path)).toBe(path.join(state, "audit"));
  });

  it("suffixes the tombstone name instead of overwriting on collision", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-24T12:34:56.789Z"));
    const store = await tempStore();
    const state = await tempState();
    await writeNote(store, "watcher-lag.md", SAMPLE_NOTE);
    // A tombstone from a previous forget already occupies the base name.
    const auditDir = path.join(state, "audit");
    await mkdir(auditDir, { recursive: true });
    await writeFile(
      path.join(auditDir, "2026-09-24T12:34:56.789Z-watcher-lag.md"),
      "placeholder",
      "utf8",
    );

    const result = await forgetNote(configWith(store, state), {
      note: "Watcher lag",
    });

    expect(path.basename(result.tombstone_path)).toBe(
      "2026-09-24T12:34:56.789Z-watcher-lag-2.md",
    );
    const tombstoneText = await readFile(result.tombstone_path, "utf8");
    expect(tombstoneText).toMatch(/^title: Watcher lag$/m);
    // The pre-existing tombstone was not clobbered.
    await expect(
      readFile(
        path.join(auditDir, "2026-09-24T12:34:56.789Z-watcher-lag.md"),
        "utf8",
      ),
    ).resolves.toBe("placeholder");
  });

  it("errors on an unknown note and on an ambiguous title", async () => {
    const store = await tempStore();
    const state = await tempState();
    await writeNote(store, "watcher-lag.md", SAMPLE_NOTE);

    await expect(
      forgetNote(configWith(store, state), { note: "No such note" }),
    ).rejects.toThrow(NoteRefResolutionError);

    // Two notes share a title; forgetting by title must not guess.
    const duplicate = {
      ...SAMPLE_NOTE,
      frontmatter: { ...SAMPLE_NOTE.frontmatter, permalink: "watcher-lag-2" },
    };
    await writeNote(store, "watcher-lag-2.md", duplicate);
    const ambiguity = forgetNote(configWith(store, state), {
      note: "Watcher lag",
    });
    await expect(ambiguity).rejects.toThrow(NoteRefResolutionError);
    await expect(ambiguity).rejects.toThrow(/matches 2 notes/);
    // Both notes are still in the store — nothing was destroyed on a guess.
    expect(await readNote(store, "watcher-lag.md")).not.toBeNull();
    expect(await readNote(store, "watcher-lag-2.md")).not.toBeNull();
  });

  it("reports a malformed note with its path instead of deleting it", async () => {
    const store = await tempStore();
    const state = await tempState();
    await writeNoteText(store, "broken.md", "---\n[1, 2, 3]\n---\n\nbody\n");

    await expect(
      forgetNote(configWith(store, state), { note: "broken.md" }),
    ).rejects.toThrow(NoteParseError);
    // The note is still there — nothing was destroyed on a failed parse.
    const files = await readdir(store);
    expect(files).toContain("broken.md");
  });
});
