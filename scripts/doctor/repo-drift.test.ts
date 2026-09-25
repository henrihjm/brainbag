// The canonical-command repo-drift guard (spec verification table,
// "canonical-command drift guard"): install.sh and every configs/ template
// must pin CANONICAL_SERVER_COMMAND verbatim, so the bash and Markdown sides
// cannot silently diverge from the TypeScript constant the checks and fixes
// read. The live case reads the real repo tree; the negative cases fail a
// deliberately edited template (fixture copy and in-memory mutations) and
// pin the shapes that are — and are not — copies of the command.

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CANONICAL_COMMAND } from "./clients.ts";
import { CANONICAL_SERVER_COMMAND } from "./matrix.ts";
import { PINNED_INSTALL_SCRIPT, assertRepoAgreement, repoDriftViolations, type RepoFile } from "./repo-drift.ts";

const DOCTOR_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(DOCTOR_DIR, "..", "..");

/** The canonical command's two declarations must stay the one fact. */
describe("canonical constant — argv and string forms agree", () => {
  it("matrix.ts string form and clients.ts argv form are the same command", () => {
    expect(CANONICAL_SERVER_COMMAND.split(" ")).toEqual([...CANONICAL_COMMAND]);
  });
});

describe("live drift guard — the real install.sh and configs/ tree", () => {
  const templatePaths = readdirSync(join(REPO_ROOT, "configs"), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => `configs/${entry.name}`)
    .sort();

  it("sees exactly the pinned file inventory (a new template is a deliberate change)", () => {
    expect([...templatePaths, PINNED_INSTALL_SCRIPT].sort()).toEqual(
      [
        "configs/README.md",
        "configs/chatgpt.md",
        "configs/claude-code.md",
        "configs/claude-desktop.md",
        "configs/codex.md",
        "configs/cursor.md",
        "configs/vscode.md",
        PINNED_INSTALL_SCRIPT,
      ].sort(),
    );
  });

  it("finds the canonical command verbatim in every pinned file", () => {
    const files = [PINNED_INSTALL_SCRIPT, ...templatePaths].map(readRepoFile);
    expect(repoDriftViolations(files)).toEqual([]);
    expect(() => assertRepoAgreement(files)).not.toThrow();
  });
});

describe("negative — a deliberately edited template fails the guard", () => {
  it("flags the fixture template that lost --prerelease=allow", () => {
    const drifted = readRepoFile("scripts/doctor/fixtures/repo-drift/cursor-drifted.md");
    const violations = repoDriftViolations([drifted]);
    expect(violations).toEqual([
      {
        kind: "drifted-command",
        file: drifted.path,
        line: 13,
        actual: "uvx basic-memory mcp",
        message: expect.stringContaining("not the canonical"),
      },
    ]);
    expect(() => assertRepoAgreement([drifted])).toThrow(/canonical-command repo drift/);
  });

  it("flags every copy in the real claude-code template when the flag is stripped in memory", () => {
    const template = readRepoFile("configs/claude-code.md");
    const stripped = { path: template.path, content: template.content.replaceAll("--prerelease=allow", "") };
    const violations = repoDriftViolations([stripped]);
    // Both copies drift (shell line + JSON block), and with no canonical copy
    // left the file also counts as missing the command.
    expect(violations.filter((violation) => violation.kind === "drifted-command")).toHaveLength(2);
    expect(violations.filter((violation) => violation.kind === "missing-command")).toHaveLength(1);
  });
});

describe("synthetic shapes — what counts as a copy of the command", () => {
  it("accepts every shipped shape: bash array, shell line, JSON pair, TOML pair", () => {
    const installSh: RepoFile = {
      path: PINNED_INSTALL_SCRIPT,
      content: [
        "MCP_SERVER_CMD=(uvx --prerelease=allow basic-memory mcp)",
        `claude mcp add basic-memory -- "\${MCP_SERVER_CMD[@]}"`,
        "  claude mcp add basic-memory -- uvx --prerelease=allow basic-memory mcp",
        "uvx --prerelease=allow basic-memory mcp",
        "uv tool install basic-memory --prerelease=allow",
      ].join("\n"),
    };
    const jsonTemplate: RepoFile = {
      path: "configs/cursor.md",
      content: [
        "```json",
        "{",
        `  "mcpServers": {`,
        `    "basic-memory": {`,
        `      "command": "uvx",`,
        `      "args": ["--prerelease=allow", "basic-memory", "mcp"]`,
        `    }`,
        `  }`,
        "}",
        "```",
      ].join("\n"),
    };
    const tomlTemplate: RepoFile = {
      path: "configs/codex.md",
      content: [
        "```toml",
        "[mcp_servers.basic-memory]",
        `command = "uvx"`,
        `args = ["--prerelease=allow", "basic-memory", "mcp"]`,
        "```",
      ].join("\n"),
    };
    expect(repoDriftViolations([installSh, jsonTemplate, tomlTemplate])).toEqual([]);
  });

  it("flags reordered, extra-flag, and replaced-flag variants as drifted", () => {
    const base = (args: string) => [
      "```json",
      "{",
      `  "mcpServers": {`,
      `    "basic-memory": {`,
      `      "command": "uvx",`,
      `      "args": [${args}]`,
      `    }`,
      `  }`,
      "}",
      "```",
    ].join("\n");
    const reordered: RepoFile = { path: "configs/cursor.md", content: base(`"basic-memory", "mcp", "--prerelease=allow"`) };
    const extraFlag: RepoFile = { path: "configs/cursor.md", content: base(`"--prerelease=allow", "--verbose", "basic-memory", "mcp"`) };
    const replaced: RepoFile = { path: "configs/cursor.md", content: base(`"--from", "git+https://github.com/basicmachines-co/basic-memory", "basic-memory", "mcp"`) };
    for (const file of [reordered, extraFlag, replaced]) {
      const violations = repoDriftViolations([file]);
      // Exactly one drifted copy each; with no canonical copy left the pinned
      // file also counts as missing the command.
      expect(violations.filter((violation) => violation.kind === "drifted-command")).toHaveLength(1);
      expect(violations.filter((violation) => violation.kind === "missing-command")).toHaveLength(1);
    }
  });

  it("flags a stale absolute uvx path as missing (no uvx anchor means no canonical copy)", () => {
    const stale: RepoFile = {
      path: "configs/cursor.md",
      content: [
        "```json",
        "{",
        `  "mcpServers": {`,
        `    "basic-memory": {`,
        `      "command": "/Users/henri/tools/uvx",`,
        `      "args": ["--prerelease=allow", "basic-memory", "mcp"]`,
        `    }`,
        `  }`,
        "}",
        "```",
      ].join("\n"),
    };
    const violations = repoDriftViolations([stale]);
    expect(violations).toEqual([
      {
        kind: "missing-command",
        file: stale.path,
        line: 0,
        message: expect.stringContaining("no copy of the canonical command"),
      },
    ]);
  });

  it("does not mistake prose or uv tool invocations for drifted copies", () => {
    const prose: RepoFile = {
      path: "configs/README.md",
      content:
        "`--prerelease=allow` must appear on **every** `uvx`/`uv tool` command that touches\n" +
        "basic-memory (it depends on a FastMCP 4 pre-release); without it the install\n" +
        "silently ages out.\n",
    };
    const toolInstall: RepoFile = {
      path: "configs/claude-code.md",
      content: "uv tool install basic-memory --prerelease=allow",
    };
    for (const file of [prose, toolInstall]) {
      const violations = repoDriftViolations([file]);
      expect(violations.filter((violation) => violation.kind === "drifted-command")).toEqual([]);
      // Neither carries the server command, so the pinned-file rule still fires.
      expect(violations.filter((violation) => violation.kind === "missing-command")).toHaveLength(1);
    }
  });

  it("skips the ChatGPT template entirely (cloud path, no local command)", () => {
    const chatgpt: RepoFile = { path: "configs/chatgpt.md", content: "Connect over HTTPS to a hosted endpoint." };
    expect(repoDriftViolations([chatgpt])).toEqual([]);
  });

  it("ignores non-pinned paths for the missing-command rule but still flags their drifted spans", () => {
    const random: RepoFile = { path: "docs/some-note.md", content: "uvx basic-memory mcp" };
    const violations = repoDriftViolations([random]);
    expect(violations).toHaveLength(1);
    expect(violations[0].kind).toBe("drifted-command");
  });
});

/** Reads a real repo file for the live guard, pathed repo-relative. */
function readRepoFile(relativePath: string): RepoFile {
  return { path: relativePath, content: readFileSync(join(REPO_ROOT, relativePath), "utf8") };
}
