// @vitest-environment node
// store.index — shells out through the Environment port to the installed
// basic-memory CLI. The exact `status --json` schema is not published (A3),
// so these tests pin the accepted shapes: JSON array-of-paths, wrapped
// unsynced keys, bare counts, a plain-text fallback, and fail-soft skips
// for CLI absence, spawn failure, nonzero status, and timeouts.

import { describe, expect, it } from "vitest";
import { withHome } from "../testing/withHome.ts";
import { doctorOptions, writeBasicMemoryFake } from "./test-support.ts";
import { indexCheck, parseStatusJson, scanStatusText } from "./index.ts";

describe("store.index", () => {
  it("skips when the basic-memory CLI is absent", async () => {
    const fixture = await withHome({ store: [{ path: "a.md", content: "x\n" }] });
    try {
      const result = await indexCheck.run({ env: fixture.env, options: doctorOptions() });
      expect(result.findings).toEqual([]);
      expect(result.skipped?.reason).toMatch(/CLI not found/i);
    } finally {
      await fixture.dispose();
    }
  });

  it("is clean when the JSON status reports nothing unsynced", async () => {
    const fixture = await withHome({ store: [{ path: "a.md", content: "x\n" }] });
    await writeBasicMemoryFake(fixture.fakeBin, `echo '{"files_not_in_index": []}'`);
    try {
      const result = await indexCheck.run({ env: fixture.env, options: doctorOptions() });
      expect(result.findings).toEqual([]);
      expect(result.skipped).toBeUndefined();
    } finally {
      await fixture.dispose();
    }
  });

  it("reports unsynced files from the JSON array-of-paths shape", async () => {
    const fixture = await withHome({ store: [{ path: "a.md", content: "x\n" }] });
    await writeBasicMemoryFake(fixture.fakeBin, `echo '["alpha.md", "projects/beta.md"]'`);
    try {
      const result = await indexCheck.run({ env: fixture.env, options: doctorOptions() });
      expect(result.findings).toHaveLength(1);
      const finding = result.findings[0];
      expect(finding?.evidence.path).toBe("~/basic-memory/alpha.md"); // first file
      expect(finding?.evidence.line).toBe(0); // status output, not a note line
      expect(finding?.evidence.files).toBe("alpha.md, projects/beta.md");
      expect(finding?.fix.kind).toBe("auto");
      expect(finding?.fix.command).toEqual(["basic-memory", "sync"]);
    } finally {
      await fixture.dispose();
    }
  });

  it("walks wrapped reports to find a recognized unsynced key", async () => {
    const fixture = await withHome({ store: [{ path: "a.md", content: "x\n" }] });
    await writeBasicMemoryFake(fixture.fakeBin, `echo '{"report": {"unsynced": ["x.md"]}}'`);
    try {
      const result = await indexCheck.run({ env: fixture.env, options: doctorOptions() });
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]?.evidence.files).toBe("x.md");
    } finally {
      await fixture.dispose();
    }
  });

  it("reports a bare count when the status names no files", async () => {
    const fixture = await withHome({ store: [{ path: "a.md", content: "x\n" }] });
    await writeBasicMemoryFake(fixture.fakeBin, `echo '{"unindexed": 2}'`);
    try {
      const result = await indexCheck.run({ env: fixture.env, options: doctorOptions() });
      expect(result.findings).toHaveLength(1);
      const finding = result.findings[0];
      expect(finding?.evidence.path).toBe("~/basic-memory");
      expect(finding?.evidence.count).toBe(2);
      expect(finding?.evidence.files).toBeUndefined();
    } finally {
      await fixture.dispose();
    }
  });

  it("falls back to plain-text status when --json prints garbage", async () => {
    const fixture = await withHome({ store: [{ path: "a.md", content: "x\n" }] });
    await writeBasicMemoryFake(
      fixture.fakeBin,
      `if [ "$2" = "--json" ]; then echo 'nope'; exit 0; fi\nprintf 'not synced: foo.md\\nalso out of sync: bar.md\\n'`,
    );
    try {
      const result = await indexCheck.run({ env: fixture.env, options: doctorOptions() });
      expect(result.findings).toHaveLength(1);
      const finding = result.findings[0];
      expect(finding?.evidence.files).toBe("foo.md, bar.md");
      expect(finding?.evidence.statusLine).toBe(1); // where the text report named the first file
    } finally {
      await fixture.dispose();
    }
  });

  it("is clean when the text report names nothing unsynced", async () => {
    const fixture = await withHome({ store: [{ path: "a.md", content: "x\n" }] });
    await writeBasicMemoryFake(
      fixture.fakeBin,
      `if [ "$2" = "--json" ]; then echo 'nope'; exit 0; fi\necho 'All notes are in sync.'`,
    );
    try {
      const result = await indexCheck.run({ env: fixture.env, options: doctorOptions() });
      expect(result.findings).toEqual([]);
      expect(result.skipped).toBeUndefined();
    } finally {
      await fixture.dispose();
    }
  });

  it("falls back to text when --json exits nonzero", async () => {
    const fixture = await withHome({ store: [{ path: "a.md", content: "x\n" }] });
    await writeBasicMemoryFake(
      fixture.fakeBin,
      `if [ "$2" = "--json" ]; then exit 3; fi\necho 'not synced: foo.md'`,
    );
    try {
      const result = await indexCheck.run({ env: fixture.env, options: doctorOptions() });
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]?.evidence.files).toBe("foo.md");
    } finally {
      await fixture.dispose();
    }
  });

  it("skips fail-soft when both status runs fail", async () => {
    const fixture = await withHome({ store: [{ path: "a.md", content: "x\n" }] });
    await writeBasicMemoryFake(fixture.fakeBin, `echo 'boom' >&2\nexit 7`);
    try {
      const result = await indexCheck.run({ env: fixture.env, options: doctorOptions() });
      expect(result.findings).toEqual([]);
      expect(result.skipped?.reason).toMatch(/failed/i);
    } finally {
      await fixture.dispose();
    }
  });

  it("skips fail-soft when the status call times out — never hangs", async () => {
    const fixture = await withHome({ store: [{ path: "a.md", content: "x\n" }] });
    await writeBasicMemoryFake(fixture.fakeBin, `sleep 5`);
    try {
      const result = await indexCheck.run({ env: fixture.env, options: doctorOptions({ timeoutMs: 300 }) });
      expect(result.findings).toEqual([]);
      expect(result.skipped?.reason).toMatch(/timed out/i);
    } finally {
      await fixture.dispose();
    }
  });
});

describe("parseStatusJson — the declared output contract", () => {
  it("accepts the documented shapes and rejects non-JSON", () => {
    expect(parseStatusJson(`["a.md"]`)).toEqual({ files: ["a.md"], count: null });
    expect(parseStatusJson(`{"files_not_in_index": ["a.md"]}`)).toEqual({ files: ["a.md"], count: null });
    expect(parseStatusJson(`{"unsynced": 3}`)).toEqual({ files: [], count: 3 });
    expect(parseStatusJson(`{"report": {"not_indexed": ["a.md"]}}`)).toEqual({ files: ["a.md"], count: null });
    expect(parseStatusJson(`{"files_not_in_index": []}`)).toEqual({ files: [], count: null });
    expect(parseStatusJson(`plain text`)).toBeNull();
  });

  it("does not mistake unrecognized keys for paths", () => {
    // A wrapped report whose recognized key is absent stays empty — no
    // invented findings from unrelated fields.
    expect(parseStatusJson(`{"files": 2, "version": "1.0"}`)).toEqual({ files: [], count: null });
  });
});

describe("scanStatusText — the plain-text fallback", () => {
  it("extracts flagged files with their 1-based line numbers", () => {
    const scanned = scanStatusText("intro line\nnot synced: foo.md\nalso out of sync: bar.md\ntail");
    expect(scanned.files).toEqual(["foo.md", "bar.md"]);
    expect(scanned.lines).toEqual([2, 3]);
    expect(scanned.count).toBe(2);
  });

  it("ignores flagged lines without a file token and file names without flags", () => {
    const scanned = scanStatusText("not synced (nothing named)\nfoo.md\nEverything is in sync.");
    expect(scanned.files).toEqual([]);
    expect(scanned.count).toBeNull();
  });
});
