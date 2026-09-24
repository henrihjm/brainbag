import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_CAPTURE_FOLDER,
  titleForCapture,
  writeCapture,
} from "../src/capture.js";
import { CaptureJournal } from "../src/journal.js";

describe("capture write path", () => {
  let vault: string;
  let journal: CaptureJournal;

  beforeEach(async () => {
    vault = await mkdtemp(join(tmpdir(), "serve-write-"));
    journal = await CaptureJournal.load(join(vault, "journal.json"));
  });

  afterEach(async () => {
    await rm(vault, { recursive: true, force: true });
  });

  it("writes minimal frontmatter and the raw body", async () => {
    const file = await writeCapture(vault, journal, {
      id: "writepath-0000001",
      title: "Attention as a budget",
      text: "Spend it deliberately.",
      folder: DEFAULT_CAPTURE_FOLDER,
    });
    expect(file).toBe("captures/attention-as-a-budget.md");
    const content = await readFile(join(vault, file), "utf8");
    expect(content).toBe(
      '---\ntitle: "Attention as a budget"\ntype: note\nsource: brainbag-pwa\n---\n\nSpend it deliberately.\n',
    );
  });

  it("suffixes collisions instead of overwriting", async () => {
    const first = await writeCapture(vault, journal, {
      id: "collide-00000001",
      title: "Ideas",
      text: "one",
      folder: "captures",
    });
    const second = await writeCapture(vault, journal, {
      id: "collide-00000002",
      title: "Ideas",
      text: "two",
      folder: "captures",
    });
    expect(first).toBe("captures/ideas.md");
    expect(second).toBe("captures/ideas-2.md");
    expect(await readFile(join(vault, first), "utf8")).toContain("one");
    expect(await readFile(join(vault, second), "utf8")).toContain("two");
  });

  it("a retry after a journal failure writes a new file instead of corrupting", async () => {
    const failing = {
      lookup: () => undefined,
      markWritten: async () => {
        throw new Error("disk full");
      },
    } as unknown as CaptureJournal;

    await expect(
      writeCapture(vault, failing, {
        id: "retrypath-0000001",
        title: "Resilient",
        text: "x",
        folder: "captures",
      }),
    ).rejects.toThrow("disk full");
    // The rename already committed — the note is on disk even though the
    // journal persist failed.
    await expect(
      stat(join(vault, "captures/resilient.md")),
    ).resolves.toBeDefined();

    // The client's retry therefore lands in a fresh suffixed file.
    const retried = await writeCapture(vault, journal, {
      id: "retrypath-0000001",
      title: "Resilient",
      text: "x",
      folder: "captures",
    });
    expect(retried).toBe("captures/resilient-2.md");
    expect(await readdir(join(vault, "captures"))).toHaveLength(2);
  });

  it("derives the title from the first line when none is given", () => {
    expect(
      titleForCapture({ text: "Deep work needs long blocks\nmore text" }),
    ).toBe("Deep work needs long blocks");
    expect(titleForCapture({ title: "  Explicit  ", text: "x" })).toBe(
      "Explicit",
    );
    expect(titleForCapture({ text: "   " })).toBe("Untitled capture");
  });
});
