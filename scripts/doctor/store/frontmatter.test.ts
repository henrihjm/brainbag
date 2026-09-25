// @vitest-environment node
// store.frontmatter — missing block or missing title detection, with the
// fix split the safety model demands: a missing block gets an auto prepend
// (bytes derived from the stem), a block without title gets a manual edit
// (prepending a second block would corrupt the note). Also covers the
// notes.ts parsing edges the check leans on (BOM, quotes, unterminated
// block, dot-directories).

import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { canonicalFrontMatterBlock } from "./notes.ts";
import { frontmatterCheck } from "./frontmatter.ts";
import { withHome } from "../testing/withHome.ts";
import { doctorOptions } from "./test-support.ts";

const options = doctorOptions();
const skipAsRoot = process.getuid?.() === 0;

/** The canonical block the check must propose for a stem, as one string. */
function block(title: string): string {
  return canonicalFrontMatterBlock(title);
}

describe("store.frontmatter", () => {
  it("is clean on a healthy store", async () => {
    const fixture = await withHome({
      store: [
        { path: "alpha.md", content: "---\ntitle: Alpha\npermalink: alpha\n---\n\nBody.\n" },
        { path: "projects/gamma.md", content: "---\ntitle: Gamma\ntype: note\ntags: [a, b]\n---\n\nBody.\n" },
      ],
    });
    try {
      const result = await frontmatterCheck.run({ env: fixture.env, options });
      expect(result.findings).toEqual([]);
    } finally {
      await fixture.dispose();
    }
  });

  it("flags a note without a front-matter block, evidence at line 1", async () => {
    const fixture = await withHome({ store: [{ path: "bare.md", content: "Just a body.\n" }] });
    try {
      const result = await frontmatterCheck.run({ env: fixture.env, options });
      expect(result.findings).toHaveLength(1);
      const finding = result.findings[0];
      expect(finding?.severity).toBe("warn");
      expect(finding?.evidence.path).toBe("~/basic-memory/bare.md");
      expect(finding?.evidence.line).toBe(1);
    } finally {
      await fixture.dispose();
    }
  });

  it("proposes an auto prepend derived from the filename stem", async () => {
    const fixture = await withHome({ store: [{ path: "projects/My Note.md", content: "Body.\n" }] });
    try {
      const result = await frontmatterCheck.run({ env: fixture.env, options });
      const fix = result.findings[0]?.fix;
      expect(fix?.kind).toBe("auto");
      const edit = fix?.fileEdit;
      expect(edit?.kind).toBe("prepend");
      expect(edit?.path).toBe(join(fixture.home, "basic-memory", "projects", "My Note.md"));
      expect(edit?.content).toBe(block("My Note"));
    } finally {
      await fixture.dispose();
    }
  });

  it("flags a block without a title as a manual edit, evidence at the block", async () => {
    const fixture = await withHome({
      store: [{ path: "notitle.md", content: "---\npermalink: notitle\n---\n\nBody.\n" }],
    });
    try {
      const result = await frontmatterCheck.run({ env: fixture.env, options });
      expect(result.findings).toHaveLength(1);
      const finding = result.findings[0];
      expect(finding?.severity).toBe("warn");
      expect(finding?.evidence.line).toBe(1); // the block's opening line
      expect(finding?.fix.kind).toBe("manual");
      expect(finding?.fix.fileEdit).toBeUndefined();
    } finally {
      await fixture.dispose();
    }
  });

  it("treats an empty title value as missing", async () => {
    const fixture = await withHome({ store: [{ path: "empty.md", content: "---\ntitle:\n---\n\nBody.\n" }] });
    try {
      const result = await frontmatterCheck.run({ env: fixture.env, options });
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]?.fix.kind).toBe("manual");
    } finally {
      await fixture.dispose();
    }
  });

  it("does not flag a quoted title (parser strips one quote layer)", async () => {
    const fixture = await withHome({ store: [{ path: "quoted.md", content: '---\ntitle: "Quoted"\n---\n\nBody.\n' }] });
    try {
      const result = await frontmatterCheck.run({ env: fixture.env, options });
      expect(result.findings).toEqual([]);
    } finally {
      await fixture.dispose();
    }
  });

  it("does not flag a BOM-prefixed block", async () => {
    const fixture = await withHome({
      store: [{ path: "bom.md", content: "﻿---\ntitle: Bom\n---\n\nBody.\n" }],
    });
    try {
      const result = await frontmatterCheck.run({ env: fixture.env, options });
      expect(result.findings).toEqual([]);
    } finally {
      await fixture.dispose();
    }
  });

  it("does not flag an unterminated --- (a horizontal rule, not a block)", async () => {
    const fixture = await withHome({
      store: [{ path: "hr.md", content: "---\n\nA body that begins with a rule.\n" }],
    });
    try {
      const result = await frontmatterCheck.run({ env: fixture.env, options });
      expect(result.findings).toHaveLength(1); // missing-block finding, not a parse crash
      expect(result.findings[0]?.fix.kind).toBe("auto");
    } finally {
      await fixture.dispose();
    }
  });

  it.skipIf(skipAsRoot)("reports unreadable notes instead of silently passing them", async () => {
    const fixture = await withHome({ store: [{ path: "secret.md", content: "---\ntitle: Secret\n---\n" }] });
    try {
      const file = join(fixture.home, "basic-memory", "secret.md");
      await chmod(file, 0o000);
      const result = await frontmatterCheck.run({ env: fixture.env, options });
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]?.evidence.problem).toBe("unreadable");
      expect(result.findings[0]?.fix.kind).toBe("manual");
    } finally {
      await chmod(join(fixture.home, "basic-memory", "secret.md"), 0o644);
      await fixture.dispose();
    }
  });

  it("ignores note-like files inside dot-directories (.obsidian, .trash)", async () => {
    const fixture = await withHome({ store: true });
    try {
      const root = join(fixture.home, "basic-memory");
      for (const dir of [".obsidian", ".trash"]) {
        await mkdir(join(root, dir), { recursive: true });
        await writeFile(join(root, dir, "internal.md"), "no front matter on purpose\n", "utf8");
      }
      const result = await frontmatterCheck.run({ env: fixture.env, options });
      expect(result.findings).toEqual([]);
    } finally {
      await fixture.dispose();
    }
  });
});
