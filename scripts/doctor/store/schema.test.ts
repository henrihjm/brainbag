// @vitest-environment node
// store.schema — duplicate effective permalinks warn (both members, with
// where the collision stands), non-kebab declared permalinks and unknown
// front-matter fields stay informational, and every repair is manual:
// the doctor never rewrites permalinks (renames ripple into inbound links).

import { describe, expect, it } from "vitest";
import { withHome } from "../testing/withHome.ts";
import { doctorOptions } from "./test-support.ts";
import { schemaCheck } from "./schema.ts";

const options = doctorOptions();

describe("store.schema", () => {
  it("is clean on a healthy store", async () => {
    const fixture = await withHome({
      store: [
        { path: "alpha.md", content: "---\ntitle: Alpha\npermalink: alpha\ntype: note\ntags: [a]\ncreated: 2026-01-01\nmodified: 2026-01-02\n---\n" },
        { path: "beta.md", content: "---\ntitle: Beta\n---\n" },
      ],
    });
    try {
      const result = await schemaCheck.run({ env: fixture.env, options });
      expect(result.findings).toEqual([]);
    } finally {
      await fixture.dispose();
    }
  });

  it("warns on duplicate declared permalinks, both members with cross-evidence", async () => {
    const fixture = await withHome({
      store: [
        { path: "a.md", content: "---\ntitle: A\npermalink: dup\n---\n" },
        { path: "b.md", content: "---\ntitle: B\npermalink: dup\n---\n" },
      ],
    });
    try {
      const result = await schemaCheck.run({ env: fixture.env, options });
      expect(result.findings).toHaveLength(2);
      for (const finding of result.findings) {
        expect(finding.severity).toBe("warn");
        expect(finding.fix.kind).toBe("manual");
        expect(finding.evidence.permalink).toBe("dup");
      }
      const evidences = result.findings.map((f) => [f.evidence.path, f.evidence.alsoIn].join(" -> "));
      expect(evidences.sort()).toEqual([
        "~/basic-memory/a.md -> ~/basic-memory/b.md",
        "~/basic-memory/b.md -> ~/basic-memory/a.md",
      ]);
    } finally {
      await fixture.dispose();
    }
  });

  it("warns when two titles derive the same permalink", async () => {
    const fixture = await withHome({
      store: [
        { path: "one.md", content: "---\ntitle: Same Name\n---\n" },
        { path: "two.md", content: "---\ntitle: Same Name\n---\n" },
      ],
    });
    try {
      const result = await schemaCheck.run({ env: fixture.env, options });
      expect(result.findings).toHaveLength(2);
      expect(result.findings.every((f) => f.severity === "warn")).toBe(true);
      expect(result.findings.every((f) => f.evidence.permalink === "same-name")).toBe(true);
    } finally {
      await fixture.dispose();
    }
  });

  it("warns when a declared permalink collides with a derived one", async () => {
    const fixture = await withHome({
      store: [
        { path: "declared.md", content: "---\ntitle: Declared\npermalink: clash\n---\n" },
        { path: "derived.md", content: "---\ntitle: Clash\n---\n" },
      ],
    });
    try {
      const result = await schemaCheck.run({ env: fixture.env, options });
      expect(result.findings).toHaveLength(2);
      expect(result.findings.every((f) => f.severity === "warn")).toBe(true);
    } finally {
      await fixture.dispose();
    }
  });

  it("keeps a non-kebab declared permalink informational, with the kebab suggestion", async () => {
    const fixture = await withHome({
      store: [{ path: "w.md", content: "---\ntitle: W\npermalink: Not Kebab\n---\n" }],
    });
    try {
      const result = await schemaCheck.run({ env: fixture.env, options });
      expect(result.findings).toHaveLength(1);
      const finding = result.findings[0];
      expect(finding?.severity).toBe("info");
      expect(finding?.fix.kind).toBe("manual");
      expect(finding?.evidence.permalink).toBe("Not Kebab");
      expect(finding?.evidence.line).toBe(3);
      expect(finding?.fix.description).toContain("not-kebab");
    } finally {
      await fixture.dispose();
    }
  });

  it("keeps unknown front-matter fields informational, naming them once", async () => {
    const fixture = await withHome({
      store: [{ path: "c.md", content: "---\ntitle: C\nstatus: draft\nmood: fine\n---\n" }],
    });
    try {
      const result = await schemaCheck.run({ env: fixture.env, options });
      expect(result.findings).toHaveLength(1);
      const finding = result.findings[0];
      expect(finding?.severity).toBe("info");
      expect(finding?.fix.kind).toBe("manual");
      expect(finding?.evidence.fields).toBe("status, mood");
    } finally {
      await fixture.dispose();
    }
  });

  it("does not report notes with a missing block — frontmatter owns that", async () => {
    const fixture = await withHome({ store: [{ path: "bare.md", content: "No block.\n" }] });
    try {
      const result = await schemaCheck.run({ env: fixture.env, options });
      expect(result.findings).toEqual([]);
    } finally {
      await fixture.dispose();
    }
  });
});
