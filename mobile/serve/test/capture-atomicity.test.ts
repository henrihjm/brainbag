import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeCapture } from "../src/capture.js";
import { CaptureJournal } from "../src/journal.js";

// Wraps rename so the test can observe the directory at the exact moment the
// atomic rename commits — the moment the watcher would first see the file.
const hooks = vi.hoisted(() => ({
  beforeRename: async (): Promise<void> => {},
}));
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  const rename: typeof actual.rename = async (...args) => {
    const hook = hooks.beforeRename;
    hooks.beforeRename = async (): Promise<void> => {}; // one-shot
    await hook();
    return actual.rename(...args);
  };
  return { ...actual, rename };
});

describe("capture write atomicity", () => {
  let vault: string;

  beforeEach(async () => {
    vault = await mkdtemp(join(tmpdir(), "serve-atomic-"));
  });

  afterEach(async () => {
    await rm(vault, { recursive: true, force: true });
  });

  it("never exposes a half-written note to the watcher", async () => {
    const journal = await CaptureJournal.load(join(vault, "journal.json"));
    let sawTmpContent: string | null = null;
    hooks.beforeRename = async () => {
      const dir = join(vault, "captures");
      const entries = await readdir(dir);
      // No .md file may exist before the rename — a half-written note would
      // be one the watcher could index.
      expect(entries.filter((name) => name.endsWith(".md"))).toEqual([]);
      const tmpName = entries.find((name) => name.includes(".tmp-"));
      expect(tmpName).toBeDefined();
      if (tmpName !== undefined) {
        sawTmpContent = await readFile(join(dir, tmpName), "utf8");
      }
    };

    const file = await writeCapture(vault, journal, {
      id: "atomic-test-00001",
      title: "Focus modes drain attention",
      text: "Firing focus mode during deep work costs more than it saves.\n\nRelated: [[Attention as a budget]]",
      folder: "captures",
    });

    // The tmp file already carried the complete note before it became visible.
    expect(sawTmpContent).toContain("Firing focus mode during deep work");
    expect(sawTmpContent).toContain("[[Attention as a budget]]");

    // After the write: exactly the final note, no tmp leftovers.
    expect(file).toBe("captures/focus-modes-drain-attention.md");
    const entries = await readdir(join(vault, "captures"));
    expect(entries).toEqual(["focus-modes-drain-attention.md"]);
    const finalContent = await readFile(join(vault, file), "utf8");
    expect(finalContent).toContain('title: "Focus modes drain attention"');
    expect(finalContent).toContain("source: brainbag-pwa");
  });

  it("marks the journal only after the rename commits", async () => {
    const journal = await CaptureJournal.load(join(vault, "journal.json"));
    hooks.beforeRename = async () => {
      expect(journal.lookup("atomic-test-00002")).toBeUndefined();
    };
    await writeCapture(vault, journal, {
      id: "atomic-test-00002",
      title: "Order matters",
      text: "body",
      folder: "captures",
    });
    expect(journal.lookup("atomic-test-00002")).toBeDefined();
  });
});
