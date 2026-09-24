import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { parseNote } from "../src/grammar.js";
import {
  buildNextHint,
  dedupePermalink,
  normalizeWikilinkTarget,
  RememberSchema,
  remember,
} from "../src/tools/remember.js";
import type { ToolContext } from "../src/tools/registry.js";
import { TemplateError } from "../src/templates.js";

function tempDir(prefix: string): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

/** A real config over temp dirs — the same resolution the server startup does. */
function tempContext(options?: { notesDir?: string }): ToolContext {
  const storeDir = tempDir("brainbag-store-");
  const stateDir = tempDir("brainbag-state-");
  const config = loadConfig(
    {
      BRAINBAG_STORE: storeDir,
      BRAINBAG_STATE: stateDir,
      ...(options?.notesDir !== undefined
        ? { BRAINBAG_NOTES_DIR: options.notesDir }
        : {}),
    },
    "/home/henri",
  );
  return { config };
}

function writeOverride(stateDir: string, name: string, content: string): void {
  mkdirSync(path.join(stateDir, "templates"), { recursive: true });
  writeFileSync(path.join(stateDir, "templates", `${name}.md`), content);
}

const DECISION_CAPTURE = {
  content:
    "recall ships lexical-only (tf-idf + title boost) in v1; vector search waits until a real recall-quality complaint exists.",
  title: "Defer semantic recall to v2",
  tags: ["brainbag-mcp"],
  links: [{ target: "brainbag-mcp recall ranking" }],
};

describe("RememberSchema", () => {
  it("trims content and rejects whitespace-only captures", () => {
    const parsed = RememberSchema.parse({ content: "  grounded  \n" });
    expect(parsed.content).toBe("grounded");
    expect(() => RememberSchema.parse({ content: "   \n\t " })).toThrow(
      /content/,
    );
  });

  it("errors on an unknown template, listing the available set", () => {
    const result = RememberSchema.safeParse({
      content: "x",
      template: "meeting",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const message = result.error.message;
      for (const name of [
        "decision",
        "learning",
        "preference",
        "context",
      ]) {
        expect(message).toContain(name);
      }
    }
  });

  it("defaults the relation to relates_to", () => {
    const parsed = RememberSchema.parse({
      content: "x",
      links: [{ target: "Some note" }],
    });
    expect(parsed.links?.[0]?.relation).toBe("relates_to");
  });
});

describe("remember — template selection", () => {
  it("uses the requested template and reports it", async () => {
    const context = tempContext();
    const result = await remember(
      { ...DECISION_CAPTURE, template: "decision" },
      context,
    );
    expect(result.template_used).toBe("decision");
  });

  it("picks a template when omitted and states which one it used", async () => {
    const context = tempContext();
    const decided = await remember(
      { content: "We decided to keep the chokidar watcher" },
      context,
    );
    expect(decided.template_used).toBe("decision");

    const learned = await remember(
      {
        content:
          "The watcher lags behind writes; turns out it awaits quiescence",
      },
      context,
    );
    expect(learned.template_used).toBe("learning");

    const preferred = await remember(
      { content: "Always prefer kebab-case permalinks" },
      context,
    );
    expect(preferred.template_used).toBe("preference");
  });

  it("uses the override template by filename, including its categories", async () => {
    const context = tempContext();
    writeOverride(
      context.config.stateDir,
      "decision",
      "---\ntitle: t\ntype: ruling\npermalink: t\n---\n- [decision] x\n- [why] y\n",
    );

    const result = await remember(
      {
        content:
          "We chose squash merges\nbecause history stays readable\nforever",
        template: "decision",
      },
      context,
    );

    expect(result.template_used).toBe("decision");
    const note = parseNote(await readFile(result.path, "utf8"));
    expect(note.frontmatter.type).toBe("ruling");
    expect(note.lines).toEqual([
      {
        kind: "observation",
        category: "decision",
        text: "We chose squash merges",
      },
      {
        kind: "observation",
        category: "why",
        text: "because history stays readable",
      },
      { kind: "observation", category: "why", text: "forever" },
    ]);
  });
});

describe("remember — grammar output", () => {
  it("renders the spec's canonical decision note", async () => {
    const context = tempContext();
    const result = await remember(
      { ...DECISION_CAPTURE, template: "decision" },
      context,
    );

    expect(result.permalink).toBe("defer-semantic-recall-to-v2");
    expect(result.title).toBe("Defer semantic recall to v2");
    expect(result.path).toBe(
      path.join(context.config.storeDir, "defer-semantic-recall-to-v2.md"),
    );

    const text = await readFile(result.path, "utf8");
    expect(text).toBe(
      [
        "---",
        "title: Defer semantic recall to v2",
        "type: decision",
        "permalink: defer-semantic-recall-to-v2",
        "tags: [brainbag-mcp]",
        "---",
        "",
        "- [decision] recall ships lexical-only (tf-idf + title boost) in v1; vector search waits until a real recall-quality complaint exists.",
        "- relates_to [[brainbag-mcp recall ranking]]",
        "",
      ].join("\n"),
    );
  });

  it("writes each content line as an observation under the template category", async () => {
    const context = tempContext();
    const result = await remember(
      { content: "First fact\nSecond fact", template: "learning" },
      context,
    );
    const note = parseNote(await readFile(result.path, "utf8"));
    expect(note.lines).toEqual([
      { kind: "observation", category: "learning", text: "First fact" },
      { kind: "observation", category: "learning", text: "Second fact" },
    ]);
  });

  it("renders multiple relations and passes bare wikilink targets through", async () => {
    const context = tempContext();
    const result = await remember(
      {
        content: "A capture with links",
        links: [
          { target: "[[Already bracketed]]", relation: "supports" },
          { target: "Bare target" },
        ],
      },
      context,
    );
    const note = parseNote(await readFile(result.path, "utf8"));
    expect(note.lines.slice(1)).toEqual([
      { kind: "relation", relation: "supports", target: "Already bracketed" },
      { kind: "relation", relation: "relates_to", target: "Bare target" },
    ]);
  });

  it("derives title and permalink when title is omitted", async () => {
    const context = tempContext();
    const result = await remember(
      { content: "# 1. Ship the store layer." },
      context,
    );
    expect(result.title).toBe("Ship the store layer");
    expect(result.permalink).toBe("ship-the-store-layer");
    expect(result.path).toBe(
      path.join(context.config.storeDir, "ship-the-store-layer.md"),
    );
  });

  it("lands notes in BRAINBAG_NOTES_DIR when set", async () => {
    const context = tempContext({ notesDir: "notes/inbox" });
    const result = await remember({ content: "Filed away" }, context);
    expect(result.path).toBe(
      path.join(context.config.storeDir, "notes", "inbox", "filed-away.md"),
    );
  });

  it("suffixes the permalink instead of overwriting an existing note", async () => {
    const context = tempContext();
    const first = await remember({ ...DECISION_CAPTURE }, context);
    const second = await remember({ ...DECISION_CAPTURE }, context);
    expect(first.permalink).toBe("defer-semantic-recall-to-v2");
    expect(second.permalink).toBe("defer-semantic-recall-to-v2-2");
    expect(second.path).toBe(
      path.join(
        context.config.storeDir,
        "defer-semantic-recall-to-v2-2.md",
      ),
    );
    // Both survive — the first capture was never overwritten.
    expect(await readFile(first.path, "utf8")).toContain(
      "title: Defer semantic recall to v2",
    );
    expect(await readFile(second.path, "utf8")).toContain(
      "permalink: defer-semantic-recall-to-v2-2",
    );
  });

  it("treats stems case-insensitively when deduping", async () => {
    const context = tempContext();
    writeFileSync(
      path.join(context.config.storeDir, "Camera-Notes.md"),
      "human note",
      "utf8",
    );
    const permalink = await dedupePermalink(
      context.config.storeDir,
      "camera-notes",
    );
    expect(permalink).toBe("camera-notes-2");
  });
});

describe("remember — result contract", () => {
  it("returns the full result object with a next_hint", async () => {
    const context = tempContext();
    const linked = await remember(
      { ...DECISION_CAPTURE, template: "decision" },
      context,
    );
    expect(linked).toEqual({
      permalink: "defer-semantic-recall-to-v2",
      path: path.join(
        context.config.storeDir,
        "defer-semantic-recall-to-v2.md",
      ),
      template_used: "decision",
      title: "Defer semantic recall to v2",
      next_hint: linked.next_hint,
    });
    expect(linked.next_hint).toMatch(/recall/i);

    const unlinked = await remember({ content: "No links here" }, context);
    expect(unlinked.next_hint).toMatch(/link/i);
  });
});

describe("buildNextHint", () => {
  it("nudges toward link when no links were given", () => {
    expect(buildNextHint(0)).toMatch(/\blink\b/);
  });

  it("points at recall verification once linked", () => {
    expect(buildNextHint(1)).toMatch(/recall/i);
    expect(buildNextHint(3)).toContain("3 targets");
  });
});

describe("normalizeWikilinkTarget", () => {
  it("strips brackets and whitespace from both forms", () => {
    expect(normalizeWikilinkTarget("  [[Some Note]] ")).toBe("Some Note");
    expect(normalizeWikilinkTarget("some-permalink")).toBe("some-permalink");
    expect(normalizeWikilinkTarget("[[unclosed")).toBe("unclosed");
  });
});

describe("remember — error states", () => {
  it("surfaces a broken override as an isError-worthy TemplateError", async () => {
    const context = tempContext();
    writeOverride(
      context.config.stateDir,
      "context",
      "---\ntitle: t\npermalink: t\n---\nno observations",
    );
    await expect(
      remember({ content: "x", template: "context" }, context),
    ).rejects.toThrow(TemplateError);
  });

  it("propagates unknown template names as TemplateError listing the set", async () => {
    const context = tempContext();
    // Defense in depth: the zod enum rejects this at the protocol layer;
    // the loader still refuses it for direct callers.
    await expect(
      remember({ content: "x", template: "meeting" as "decision" }, context),
    ).rejects.toThrow(
      /available templates: decision, learning, preference, context/,
    );
  });
});
