import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CaptureJournal } from "../src/journal.js";

describe("capture journal", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "serve-journal-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("persists entries durably and reloads them after a restart", async () => {
    const path = join(dir, "journal.json");
    const first = await CaptureJournal.load(path);
    await first.markWritten("cap-aaaaaaaa01", "captures/one.md");
    expect(first.lookup("cap-aaaaaaaa01")?.file).toBe("captures/one.md");

    // Simulates a server restart: a fresh journal instance over the same file.
    const second = await CaptureJournal.load(path);
    expect(second.lookup("cap-aaaaaaaa01")?.file).toBe("captures/one.md");
    await second.markWritten("cap-bbbbbbbb01", "captures/two.md");

    const third = await CaptureJournal.load(path);
    expect(third.lookup("cap-aaaaaaaa01")).toBeDefined();
    expect(third.lookup("cap-bbbbbbbb01")).toBeDefined();
  });

  it("starts empty on a missing file and tolerates a corrupt one", async () => {
    const missing = await CaptureJournal.load(join(dir, "absent.json"));
    expect(missing.lookup("whatever-0001")).toBeUndefined();

    const corruptPath = join(dir, "corrupt.json");
    await writeFile(corruptPath, "not json at all", "utf8");
    const corrupt = await CaptureJournal.load(corruptPath);
    expect(corrupt.lookup("whatever-0001")).toBeUndefined();
  });

  it("skips malformed entries but keeps valid ones", async () => {
    const path = join(dir, "mixed.json");
    await writeFile(
      path,
      JSON.stringify([
        { id: "cap-cccccccc01", file: "a.md", writtenAt: "t" },
        { nope: true },
        "junk",
      ]),
      "utf8",
    );
    const journal = await CaptureJournal.load(path);
    expect(journal.lookup("cap-cccccccc01")).toBeDefined();
  });
});
