import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach } from "vitest";

const created: string[] = [];

afterEach(() => {
  while (created.length > 0) {
    rmSync(created.pop() as string, { recursive: true, force: true });
  }
});

/** Creates a temporary docs tree from {relativePath: content}; removed after the test. */
export function makeDocsTree(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "brainbag-docs-"));
  created.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content, "utf8");
  }
  return root;
}

/** Fixture tree mirroring the real suite's shape: index + one page per pillar. */
export const FIXTURE_DOCS: Record<string, string> = {
  "index.md": [
    "# Brainbag docs",
    "",
    "The front door for the kit docs.",
    "",
    "See [the install guide](reference/install.md).",
    "",
  ].join("\n"),
  "reference/install.md": [
    "# Install",
    "",
    "Run install.sh — the --prerelease=allow flag is load-bearing.",
    "",
    "## Steps",
    "",
    "Five idempotent steps.",
    "",
    "Team notes live in [AGENTS.md](../../AGENTS.md).",
    "",
  ].join("\n"),
  "reference/basic-memory-cli.md": [
    "# basic-memory CLI",
    "",
    "Commands the kit references: `mcp`, `import`, `project`, `status`.",
    "",
  ].join("\n"),
  "concepts/the-store.md": [
    "# The store",
    "",
    "Plain Markdown at ~/basic-memory, indexed with [permalinks](../reference/install.md).",
    "",
  ].join("\n"),
  "tutorials/personal-5-minutes.md": [
    "# Personal setup",
    "",
    "Five minutes from install.sh to first capture.",
    "",
  ].join("\n"),
};
