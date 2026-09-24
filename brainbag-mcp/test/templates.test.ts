import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BUILT_IN_TEMPLATES,
  deriveTitle,
  isTemplateName,
  loadCaptureTemplate,
  parseTemplateOverride,
  selectTemplate,
  TemplateError,
  TEMPLATE_NAMES,
} from "../src/templates.js";

function tempState(): string {
  return mkdtempSync(path.join(tmpdir(), "brainbag-state-"));
}

function writeOverride(
  stateDir: string,
  name: string,
  content: string,
): string {
  mkdirSync(path.join(stateDir, "templates"), { recursive: true });
  const filePath = path.join(stateDir, "templates", `${name}.md`);
  writeFileSync(filePath, content);
  return filePath;
}

describe("built-in templates", () => {
  it("exposes the four AGENTS.md capture categories", () => {
    expect([...TEMPLATE_NAMES]).toEqual([
      "decision",
      "learning",
      "preference",
      "context",
    ]);
  });

  it("fixes note type and category per built-in", () => {
    expect(BUILT_IN_TEMPLATES.decision).toEqual({
      name: "decision",
      noteType: "decision",
      categories: ["decision"],
    });
    for (const name of TEMPLATE_NAMES) {
      expect(BUILT_IN_TEMPLATES[name].noteType).toBe(name);
      expect(BUILT_IN_TEMPLATES[name].categories).toEqual([name]);
    }
  });
});

describe("isTemplateName", () => {
  it("accepts the four names and rejects everything else", () => {
    for (const name of TEMPLATE_NAMES) {
      expect(isTemplateName(name)).toBe(true);
    }
    expect(isTemplateName("meeting")).toBe(false);
    expect(isTemplateName("")).toBe(false);
  });
});

describe("selectTemplate", () => {
  it("selects decision for decision-shaped content", () => {
    expect(selectTemplate("We decided to ship lexical recall first")).toBe(
      "decision",
    );
  });

  it("selects learning for bug and root-cause content", () => {
    expect(
      selectTemplate("Found a gotcha: the root cause was a stale index"),
    ).toBe("learning");
  });

  it("selects preference for stated conventions", () => {
    expect(selectTemplate("I always prefer noun-phrase note titles")).toBe(
      "preference",
    );
  });

  it("falls back to context when nothing scores", () => {
    expect(selectTemplate("Something happened at some point")).toBe("context");
    expect(selectTemplate("...")).toBe("context");
  });

  it("is deterministic: the same content always selects the same template", () => {
    const content = "We decided to keep the watcher, and I prefer strict mode";
    const first = selectTemplate(content);
    for (let i = 0; i < 5; i += 1) {
      expect(selectTemplate(content)).toBe(first);
    }
  });

  it("breaks decision/learning ties toward decision", () => {
    // One match for each; the fixed rule order keeps decision.
    expect(selectTemplate("we agreed to a bug fix")).toBe("decision");
  });
});

describe("deriveTitle", () => {
  it("uses the first non-blank line", () => {
    expect(deriveTitle("\n\n  \nDefer semantic recall to v2")).toBe(
      "Defer semantic recall to v2",
    );
  });

  it("strips Markdown markers and trailing punctuation", () => {
    expect(deriveTitle("- **Defer semantic recall to v2.**")).toBe(
      "Defer semantic recall to v2",
    );
    expect(deriveTitle("# 1. Ship the store layer")).toBe(
      "Ship the store layer",
    );
  });

  it("truncates long lines at a word boundary", () => {
    const long =
      "recall ships lexical-only tf-idf with title boost in v1 while vector search waits for a real complaint";
    const title = deriveTitle(long);
    expect(title.length).toBeLessThanOrEqual(60);
    expect(title).toMatch(/v1$/);
    expect(title).toContain("tf-idf");
  });

  it("returns a fallback for whitespace-only content", () => {
    expect(deriveTitle("   \n\t ")).toBe("Note");
  });
});

describe("parseTemplateOverride", () => {
  const name = "decision";

  it("extracts type and categories from an ordinary upstream note", () => {
    const template = parseTemplateOverride(
      name,
      "/state/templates/decision.md",
      [
        "---",
        "title: Decision capture",
        "type: ruling",
        "permalink: decision-capture",
        "---",
        "",
        "- [decision] what was chosen",
        "- [why] the reasoning",
        "- [decision] repeated categories dedupe",
      ].join("\n"),
    );
    expect(template).toEqual({
      name,
      noteType: "ruling",
      categories: ["decision", "why"],
    });
  });

  it("rejects an override without a frontmatter type, naming the file", () => {
    const filePath = "/state/templates/decision.md";
    const broken = "---\ntitle: X\npermalink: x\n---\n- [decision] text";
    expect(() => parseTemplateOverride(name, filePath, broken)).toThrow(
      TemplateError,
    );
    expect(() => parseTemplateOverride(name, filePath, broken)).toThrow(
      /decision\.md/,
    );
    expect(() => parseTemplateOverride(name, filePath, broken)).toThrow(
      /type/,
    );
  });

  it("rejects an override with no observation lines", () => {
    expect(() =>
      parseTemplateOverride(
        name,
        "/state/templates/decision.md",
        "---\ntitle: X\ntype: decision\npermalink: x\n---\nJust prose.",
      ),
    ).toThrow(/observation/);
  });

  it("wraps grammar failures in TemplateError", () => {
    expect(() =>
      parseTemplateOverride(
        name,
        "/state/templates/decision.md",
        "---\ntags: [not, valid, yaml: here]\n---\nbody",
      ),
    ).toThrow(TemplateError);
  });
});

describe("loadCaptureTemplate", () => {
  it("returns the built-in when no override exists", async () => {
    const stateDir = tempState();
    expect(await loadCaptureTemplate("decision", stateDir)).toEqual(
      BUILT_IN_TEMPLATES.decision,
    );
  });

  it("prefers the override file by filename", async () => {
    const stateDir = tempState();
    writeOverride(
      stateDir,
      "decision",
      "---\ntitle: t\ntype: ruling\npermalink: t\n---\n- [decision] x\n- [why] y\n",
    );
    const loaded = await loadCaptureTemplate("decision", stateDir);
    expect(loaded.noteType).toBe("ruling");
    expect(loaded.categories).toEqual(["decision", "why"]);
  });

  it("errors on an unknown name, listing the available set", async () => {
    const stateDir = tempState();
    await expect(loadCaptureTemplate("meeting", stateDir)).rejects.toThrow(
      TemplateError,
    );
    await expect(loadCaptureTemplate("meeting", stateDir)).rejects.toThrow(
      /available templates: decision, learning, preference, context/,
    );
  });

  it("surfaces a broken override instead of falling back silently", async () => {
    const stateDir = tempState();
    writeOverride(
      stateDir,
      "learning",
      "---\ntitle: t\npermalink: t\n---\n- no observations here\n",
    );
    await expect(loadCaptureTemplate("learning", stateDir)).rejects.toThrow(
      /template override/,
    );
  });
});
