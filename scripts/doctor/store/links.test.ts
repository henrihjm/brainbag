// @vitest-environment node
// store.links — broken-wikilink reporting: one finding per broken target
// (normalized, so case/underscore variants of the same missing note
// aggregate), first-occurrence evidence with line numbers, an additive
// stub-creation fix plan, and zero false positives on legitimately
// linkless notes or resolvable links.

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { linksCheck } from "./links.ts";
import { withHome } from "../testing/withHome.ts";
import { doctorOptions } from "./test-support.ts";

const options = doctorOptions();

describe("store.links", () => {
  it("is clean when every link resolves", async () => {
    const fixture = await withHome({
      store: [
        { path: "alpha.md", content: "---\ntitle: Alpha\npermalink: alpha\n---\n\nSee [[Beta]] and [[gamma]].\n" },
        { path: "beta.md", content: "---\ntitle: Beta\n---\n\nBack to [[alpha]].\n" },
        { path: "gamma.md", content: "---\ntitle: Gamma\npermalink: gamma\n---\n" },
      ],
    });
    try {
      const result = await linksCheck.run({ env: fixture.env, options });
      expect(result.findings).toEqual([]);
    } finally {
      await fixture.dispose();
    }
  });

  it("is clean on a legitimately linkless note — no false positives", async () => {
    const fixture = await withHome({
      store: [{ path: "island.md", content: "---\ntitle: Island\n---\n\nNo links here by choice.\n" }],
    });
    try {
      const result = await linksCheck.run({ env: fixture.env, options });
      expect(result.findings).toEqual([]);
    } finally {
      await fixture.dispose();
    }
  });

  it("reports a broken link with source path, line, and target evidence", async () => {
    const fixture = await withHome({
      store: [
        { path: "projects/alpha.md", content: "---\ntitle: Alpha\n---\n\nfirst line\nlinks to [[auth-flow-decision]] here.\n" },
      ],
    });
    try {
      const result = await linksCheck.run({ env: fixture.env, options });
      expect(result.findings).toHaveLength(1);
      const finding = result.findings[0];
      expect(finding?.severity).toBe("warn");
      expect(finding?.evidence.source).toBe("~/basic-memory/projects/alpha.md");
      expect(finding?.evidence.line).toBe(6); // the link's 1-based line
      expect(finding?.evidence.target).toBe("auth-flow-decision");
    } finally {
      await fixture.dispose();
    }
  });

  it("proposes an additive stub note, never a content rewrite", async () => {
    const fixture = await withHome({
      store: [{ path: "alpha.md", content: "---\ntitle: Alpha\n---\n\n[[Missing Note]]\n" }],
    });
    try {
      const result = await linksCheck.run({ env: fixture.env, options });
      const fix = result.findings[0]?.fix;
      expect(fix?.kind).toBe("auto");
      const edit = fix?.fileEdit;
      expect(edit?.kind).toBe("create");
      expect(edit?.path).toBe(join(fixture.home, "basic-memory", "Missing Note.md"));
      expect(edit?.content).toContain("title: Missing Note");
      expect(edit?.content).toContain("permalink: missing-note");
    } finally {
      await fixture.dispose();
    }
  });

  it("aggregates case variants of one broken target into a single finding", async () => {
    const fixture = await withHome({
      store: [
        { path: "a.md", content: "---\ntitle: A\n---\n\n[[Ghost]]\n" },
        { path: "b.md", content: "---\ntitle: B\n---\n\n[[ghost]] again\n" },
        { path: "c.md", content: "---\ntitle: C\n---\n\nand [[GHOST]] with caps\n" },
      ],
    });
    try {
      const result = await linksCheck.run({ env: fixture.env, options });
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]?.evidence.occurrences).toBe(3);
      expect(result.findings[0]?.evidence.source).toBe("~/basic-memory/a.md"); // first occurrence
    } finally {
      await fixture.dispose();
    }
  });

  it("keeps underscore spellings distinct — _ maps to -, not away", async () => {
    // "G_host" and "ghost" are different targets (the underscore normalizes
    // to a hyphen, it does not disappear): two findings, one occurrence each.
    const fixture = await withHome({
      store: [
        { path: "a.md", content: "---\ntitle: A\n---\n\n[[ghost]] and [[g_host]]\n" },
      ],
    });
    try {
      const result = await linksCheck.run({ env: fixture.env, options });
      expect(result.findings).toHaveLength(2);
      expect(result.findings.map((f) => f.evidence.target).sort()).toEqual(["g_host", "ghost"]);
    } finally {
      await fixture.dispose();
    }
  });

  it("reports distinct broken targets separately", async () => {
    const fixture = await withHome({
      store: [{ path: "a.md", content: "---\ntitle: A\n---\n\n[[one]] and [[two]]\n" }],
    });
    try {
      const result = await linksCheck.run({ env: fixture.env, options });
      expect(result.findings).toHaveLength(2);
      expect(result.findings.map((f) => f.evidence.target).sort()).toEqual(["one", "two"]);
    } finally {
      await fixture.dispose();
    }
  });

  it("resolves through the documented order — permalink, title, path, stem", async () => {
    const fixture = await withHome({
      store: [
        // resolved by permalink
        { path: "p.md", content: "---\ntitle: P\npermalink: by-permalink\n---\n\nx\n" },
        // resolved by title
        { path: "t.md", content: "---\ntitle: By Title\n---\n\nx\n" },
        // resolved by path
        { path: "deep/by-path.md", content: "---\ntitle: Unrelated\n---\n\nx\n" },
        // resolved by stem, underscore/hyphen equivalence
        { path: "by_stem.md", content: "---\ntitle: Unrelated Too\n---\n\nx\n" },
        { path: "hub.md", content: "---\ntitle: Hub\n---\n\n[[by-permalink]] [[By Title]] [[deep/by-path]] [[by-stem]]\n" },
      ],
    });
    try {
      const result = await linksCheck.run({ env: fixture.env, options });
      expect(result.findings).toEqual([]);
    } finally {
      await fixture.dispose();
    }
  });
});
