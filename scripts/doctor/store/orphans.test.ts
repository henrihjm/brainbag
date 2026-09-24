// @vitest-environment node
// store.orphans — A2's definition: a note with zero inbound AND zero
// outbound links is graph-isolated, reported informationally with no
// automated repair (the doctor never edits store content to fabricate
// links). A broken outbound link still counts as outbound intent, and a
// resolved inbound link protects the target.

import { describe, expect, it } from "vitest";
import { withHome } from "../testing/withHome.ts";
import { doctorOptions } from "./test-support.ts";
import { orphansCheck } from "./orphans.ts";

const options = doctorOptions();

describe("store.orphans", () => {
  it("is clean when every note participates in the link graph", async () => {
    const fixture = await withHome({
      store: [
        { path: "alpha.md", content: "---\ntitle: Alpha\n---\n\nSee [[beta]].\n" },
        { path: "beta.md", content: "---\ntitle: Beta\n---\n\nBack to [[alpha]].\n" },
      ],
    });
    try {
      const result = await orphansCheck.run({ env: fixture.env, options });
      expect(result.findings).toEqual([]);
    } finally {
      await fixture.dispose();
    }
  });

  it("is clean on an empty store", async () => {
    const fixture = await withHome({ store: true });
    try {
      const result = await orphansCheck.run({ env: fixture.env, options });
      expect(result.findings).toEqual([]);
    } finally {
      await fixture.dispose();
    }
  });

  it("flags a graph-isolated note informationally, with no repair", async () => {
    const fixture = await withHome({
      store: [{ path: "island.md", content: "---\ntitle: Island\n---\n\nNo links at all.\n" }],
    });
    try {
      const result = await orphansCheck.run({ env: fixture.env, options });
      expect(result.findings).toHaveLength(1);
      const finding = result.findings[0];
      expect(finding?.severity).toBe("info");
      expect(finding?.evidence.path).toBe("~/basic-memory/island.md");
      expect(finding?.evidence.line).toBe(1);
      expect(finding?.fix.kind).toBe("none");
      expect(finding?.fix.description).toContain("No repair");
    } finally {
      await fixture.dispose();
    }
  });

  it("does not flag a note whose only outbound link is broken — intent counts", async () => {
    const fixture = await withHome({
      store: [{ path: "hopeful.md", content: "---\ntitle: Hopeful\n---\n\nPoints at [[ghost]].\n" }],
    });
    try {
      const result = await orphansCheck.run({ env: fixture.env, options });
      expect(result.findings).toEqual([]);
    } finally {
      await fixture.dispose();
    }
  });

  it("does not flag a note reached only by a resolved inbound link", async () => {
    const fixture = await withHome({
      store: [
        { path: "hub.md", content: "---\ntitle: Hub\n---\n\nPoints at [[target]].\n" },
        // Outbound link is broken (so target has no resolved inbound edge
        // FROM anyone else), but hub itself must not be flagged: it links out.
        { path: "target.md", content: "---\ntitle: Target\n---\n\n[[missing-elsewhere]].\n" },
      ],
    });
    try {
      const result = await orphansCheck.run({ env: fixture.env, options });
      expect(result.findings).toEqual([]);
    } finally {
      await fixture.dispose();
    }
  });

  it("flags each isolated note separately", async () => {
    const fixture = await withHome({
      store: [
        { path: "a.md", content: "---\ntitle: A\n---\n\nAlone.\n" },
        { path: "b.md", content: "---\ntitle: B\n---\n\nAlso alone.\n" },
      ],
    });
    try {
      const result = await orphansCheck.run({ env: fixture.env, options });
      expect(result.findings).toHaveLength(2);
      expect(result.findings.map((f) => f.evidence.path).sort()).toEqual([
        "~/basic-memory/a.md",
        "~/basic-memory/b.md",
      ]);
    } finally {
      await fixture.dispose();
    }
  });
});
