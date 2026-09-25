// @vitest-environment node
//
// FileEditPlan application (spec D2): merges preserve every neighbor key and
// back up the original bytes before the first write of a run; prepends never
// touch the body; creates never overwrite. Every refusal is a FixFailure —
// the runner routes it to "remaining", the world is never half-mutated.

import { chmod, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { canonicalEntry, configPath } from "../clients.ts";
import { canonicalMergePlan } from "../mcp/config-state.ts";
import { withHome } from "../testing/withHome.ts";
import { backupPathFor, applyFileEdit, BackupLedger, timestampRunId } from "./apply-file-edit.ts";
import { FixFailure } from "./types.ts";

const RUN_ID = "20260925T100000000Z";

async function withFixture(run: (fx: Awaited<ReturnType<typeof withHome>>) => Promise<void>): Promise<void> {
  const fx = await withHome({ clients: { cursor: "drifted" } });
  try {
    await run(fx);
  } finally {
    await fx.dispose();
  }
}

const cursorConfig = (fx: Awaited<ReturnType<typeof withHome>>) => join(fx.home, configPath("cursor", "linux") ?? "");

async function expectFixFailure(run: () => Promise<unknown>, fragment: string): Promise<void> {
  try {
    await run();
    expect.unreachable(`expected a FixFailure mentioning "${fragment}"`);
  } catch (err) {
    expect(err).toBeInstanceOf(FixFailure);
    expect((err as Error).message).toContain(fragment);
  }
}

describe("applyFileEdit — merge (client configs)", () => {
  it("rewrites only the basic-memory entry; every neighbor key survives byte-identical; backup holds the original", async () => {
    await withFixture(async (fx) => {
      const file = cursorConfig(fx);
      const before = await readFile(file, "utf8");
      const beforeParsed = JSON.parse(before) as { mcpServers: Record<string, unknown> };

      const outcome = await applyFileEdit(
        { path: file, kind: "merge", entry: canonicalMergePlan("cursor") },
        fx.env,
        new BackupLedger(RUN_ID),
      );

      expect(outcome.value.kind).toBe("applied");
      const after = await readFile(file, "utf8");
      const afterParsed = JSON.parse(after) as { mcpServers: Record<string, unknown> };
      // The canonical entry landed…
      expect(afterParsed.mcpServers["basic-memory"]).toEqual(canonicalEntry());
      // …and every OTHER key is byte-identical (deep-equal to the original subtree).
      for (const [key, value] of Object.entries(beforeParsed.mcpServers)) {
        if (key === "basic-memory") continue;
        expect(afterParsed.mcpServers[key], `neighbor ${key} preserved`).toEqual(value);
      }
      expect(Object.keys(afterParsed.mcpServers).sort()).toEqual(Object.keys(beforeParsed.mcpServers).sort());
      // The backup exists and holds the original bytes.
      const backup = await readFile(backupPathFor(file, RUN_ID), "utf8");
      expect(backup).toBe(before);
    });
  });

  it("merges into Codex's TOML table without touching the neighbor table", async () => {
    const fx = await withHome({ clients: { codex: "drifted" } });
    try {
      const file = join(fx.home, configPath("codex", "linux") ?? "");
      const before = await readFile(file, "utf8");
      const outcome = await applyFileEdit(
        { path: file, kind: "merge", entry: canonicalMergePlan("codex") },
        fx.env,
        new BackupLedger(RUN_ID),
      );
      expect(outcome.value.kind).toBe("applied");
      const after = await readFile(file, "utf8");
      // Comments do not survive a parse→serialize cycle; the merge contract is
      // about STRUCTURE: the neighbor table keeps its values, the canonical
      // table lands.
      expect(after).toContain("[other]");
      expect(after).toContain('setting = "value"');
      expect(after).toContain("[mcp_servers.basic-memory]");
      expect(after).toContain('command = "uvx"');
      expect(after).toContain('"--prerelease=allow"');
      expect(await readFile(backupPathFor(file, RUN_ID), "utf8")).toBe(before);
    } finally {
      await fx.dispose();
    }
  });

  it("is already satisfied when the entry is canonical — no write, no backup", async () => {
    const fx = await withHome({ clients: { cursor: "canonical" } });
    try {
      const file = cursorConfig(fx);
      const before = await readFile(file, "utf8");
      const outcome = await applyFileEdit(
        { path: file, kind: "merge", entry: canonicalMergePlan("cursor") },
        fx.env,
        new BackupLedger(RUN_ID),
      );
      expect(outcome.value.kind).toBe("already-satisfied");
      expect(await readFile(file, "utf8")).toBe(before);
      await expect(stat(backupPathFor(file, RUN_ID))).rejects.toThrow();
    } finally {
      await fx.dispose();
    }
  });

  it("refuses to merge into a missing or unparseable file", async () => {
    const fx = await withHome({ clients: { cursor: "no-config" } });
    try {
      const file = cursorConfig(fx);
      await expectFixFailure(
        () => applyFileEdit({ path: file, kind: "merge", entry: canonicalMergePlan("cursor") }, fx.env, new BackupLedger(RUN_ID)),
        "does not exist",
      );
      // Unparseable: write junk, then attempt the merge.
      await writeFile(file, "{ truncated", "utf8");
      await expectFixFailure(
        () => applyFileEdit({ path: file, kind: "merge", entry: canonicalMergePlan("cursor") }, fx.env, new BackupLedger(RUN_ID)),
        "does not parse",
      );
    } finally {
      await fx.dispose();
    }
  });

  it("refuses to invent a missing servers section", async () => {
    // "no-config" makes the fixture create the config DIRECTORY (client
    // installed, file absent) so the test's own write lands.
    const fx = await withHome({ clients: { cursor: "no-config" } });
    try {
      const file = cursorConfig(fx);
      await fx.env.writeFile(file, JSON.stringify({ someOtherKey: true }));
      await expectFixFailure(
        () => applyFileEdit({ path: file, kind: "merge", entry: canonicalMergePlan("cursor") }, fx.env, new BackupLedger(RUN_ID)),
        'has no "mcpServers" section',
      );
    } finally {
      await fx.dispose();
    }
  });

  it("refuses a merge plan that is not a valid ConfigMergePlan", async () => {
    await withFixture(async (fx) => {
      await expectFixFailure(
        () => applyFileEdit({ path: cursorConfig(fx), kind: "merge", entry: { bogus: true } }, fx.env, new BackupLedger(RUN_ID)),
        "not a valid",
      );
    });
  });

  it("is idempotent: the second merge writes nothing new", async () => {
    await withFixture(async (fx) => {
      const file = cursorConfig(fx);
      const first = await applyFileEdit(
        { path: file, kind: "merge", entry: canonicalMergePlan("cursor") },
        fx.env,
        new BackupLedger(RUN_ID),
      );
      expect(first.value.kind).toBe("applied");
      const afterFirst = await readFile(file, "utf8");

      const second = await applyFileEdit(
        { path: file, kind: "merge", entry: canonicalMergePlan("cursor") },
        fx.env,
        new BackupLedger(RUN_ID),
      );
      expect(second.value.kind).toBe("already-satisfied");
      expect(await readFile(file, "utf8")).toBe(afterFirst);
      // Exactly one backup — the original bytes, not the already-fixed ones.
      expect(await readFile(backupPathFor(file, RUN_ID), "utf8")).not.toBe(afterFirst);
    });
  });
});

describe("applyFileEdit — prepend (front matter)", () => {
  const BLOCK = "---\ntitle: Body Only\ntype: note\npermalink: body-only\n---\n\n";

  it("prepends the block ahead of existing bytes, body untouched, backup kept", async () => {
    const fx = await withHome({ store: [{ path: "body-only.md", content: "Some body text.\n" }] });
    try {
      const file = join(fx.home, "basic-memory", "body-only.md");
      const outcome = await applyFileEdit({ path: file, kind: "prepend", content: BLOCK }, fx.env, new BackupLedger(RUN_ID));
      expect(outcome.value.kind).toBe("applied");
      expect(await readFile(file, "utf8")).toBe(`${BLOCK}Some body text.\n`);
      expect(await readFile(backupPathFor(file, RUN_ID), "utf8")).toBe("Some body text.\n");
    } finally {
      await fx.dispose();
    }
  });

  it("is already satisfied when the block is present", async () => {
    const fx = await withHome({ store: [{ path: "ready.md", content: `${BLOCK}Body.\n` }] });
    try {
      const file = join(fx.home, "basic-memory", "ready.md");
      const outcome = await applyFileEdit({ path: file, kind: "prepend", content: BLOCK }, fx.env, new BackupLedger(RUN_ID));
      expect(outcome.value.kind).toBe("already-satisfied");
    } finally {
      await fx.dispose();
    }
  });

  it("refuses when the note is missing or unreadable", async () => {
    const fx = await withHome({ store: true });
    try {
      const file = join(fx.home, "basic-memory", "gone.md");
      await expectFixFailure(
        () => applyFileEdit({ path: file, kind: "prepend", content: BLOCK }, fx.env, new BackupLedger(RUN_ID)),
        "missing or unreadable",
      );
      const unreadable = join(fx.home, "basic-memory", "locked.md");
      await writeFile(unreadable, "Body.\n", "utf8");
      await chmod(unreadable, 0o000);
      try {
        await expectFixFailure(
          () => applyFileEdit({ path: unreadable, kind: "prepend", content: BLOCK }, fx.env, new BackupLedger(RUN_ID)),
          "missing or unreadable",
        );
      } finally {
        await chmod(unreadable, 0o644); // allow fixture disposal
      }
    } finally {
      await fx.dispose();
    }
  });
});

describe("applyFileEdit — create (stub notes)", () => {
  const STUB = "---\ntitle: Missing Target\ntype: note\npermalink: missing-target\n---\n\n";

  it("creates a new file with the exact content — and no backup, since nothing existed", async () => {
    const fx = await withHome({ store: true });
    try {
      const file = join(fx.home, "basic-memory", "missing-target.md");
      const outcome = await applyFileEdit({ path: file, kind: "create", content: STUB }, fx.env, new BackupLedger(RUN_ID));
      expect(outcome.value.kind).toBe("applied");
      expect(await readFile(file, "utf8")).toBe(STUB);
      await expect(stat(backupPathFor(file, RUN_ID))).rejects.toThrow();
    } finally {
      await fx.dispose();
    }
  });

  it("never overwrites: an existing target is already-satisfied, byte-identical", async () => {
    const fx = await withHome({ store: [{ path: "exists.md", content: "User's own content.\n" }] });
    try {
      const file = join(fx.home, "basic-memory", "exists.md");
      const outcome = await applyFileEdit({ path: file, kind: "create", content: STUB }, fx.env, new BackupLedger(RUN_ID));
      expect(outcome.value.kind).toBe("already-satisfied");
      expect(await readFile(file, "utf8")).toBe("User's own content.\n");
      await expect(stat(backupPathFor(file, RUN_ID))).rejects.toThrow();
    } finally {
      await fx.dispose();
    }
  });
});

describe("BackupLedger", () => {
  it("backs up a file once per run — the second write skips the re-backup", async () => {
    const fx = await withHome({ clients: { cursor: "drifted" } });
    try {
      const file = cursorConfig(fx);
      const original = await readFile(file, "utf8");
      const ledger = new BackupLedger(RUN_ID);
      await ledger.backupOnce(fx.env, file);
      // Simulate the doctor writing the fixed bytes, then a second write in
      // the same run: the backup must still hold the ORIGINAL bytes.
      await fx.env.writeFile(file, '{"mcpServers":{}}');
      await ledger.backupOnce(fx.env, file);
      expect(await readFile(backupPathFor(file, RUN_ID), "utf8")).toBe(original);
    } finally {
      await fx.dispose();
    }
  });

  it("refuses to back up an unreadable file — no write happens without a backup", async () => {
    const fx = await withHome({ clients: { cursor: "drifted" } });
    try {
      const file = cursorConfig(fx);
      await chmod(file, 0o000);
      try {
        await expectFixFailure(() => new BackupLedger(RUN_ID).backupOnce(fx.env, file), "refusing to write");
      } finally {
        await chmod(file, 0o644);
      }
    } finally {
      await fx.dispose();
    }
  });
});

describe("timestampRunId", () => {
  it("is a sortable timestamp with a Z suffix", () => {
    const id = timestampRunId(new Date("2026-09-25T10:00:00.123Z"));
    expect(id).toBe("20260925T100000123Z");
  });
});
