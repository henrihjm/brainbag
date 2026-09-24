import { describe, expect, it } from "vitest";
import { parseBody, renderBody, renderObservation, renderRelation } from "./body";
import { StoreError } from "./errors";

describe("parseBody observations", () => {
  it("parses `- [category] fact #tag` lines with mid-content tags", () => {
    const parsed = parseBody(
      "Prose.\n\n## Observations\n\n- [decision] basic-memory is the engine #memory #core\n- [preference] 100% white surfaces\n",
    );
    expect(parsed.observations).toEqual([
      { category: "decision", content: "basic-memory is the engine", tags: ["memory", "core"] },
      { category: "preference", content: "100% white surfaces", tags: [] },
    ]);
  });

  it("does not treat list items outside the Observations section as observations", () => {
    const parsed = parseBody("- [not-an-observation] stray item\n\n## Observations\n\n- [ok] real one\n");
    expect(parsed.observations).toHaveLength(1);
    expect(parsed.content).toContain("stray item");
  });

  it("throws PARSE_ERROR with the line number for a malformed observation", () => {
    try {
      parseBody("## Observations\n\nmissing brackets here\n");
      throw new Error("expected PARSE_ERROR");
    } catch (e) {
      const err = e as StoreError;
      expect(err.code).toBe("PARSE_ERROR");
      expect(err.message).toContain("Line 3");
    }
  });
});

describe("parseBody relations", () => {
  it("parses `- predicate [[Target]]` lines, keeping alias text verbatim", () => {
    const parsed = parseBody(
      "## Relations\n\n- implements [[Authentication Approaches]]\n- authored_by [[henri|the owner]]\n",
    );
    expect(parsed.relations).toEqual([
      { predicate: "implements", target: "Authentication Approaches" },
      { predicate: "authored_by", target: "henri|the owner" },
    ]);
  });

  it("keeps unknown sections between Observations and Relations as content", () => {
    const parsed = parseBody(
      "Intro.\n\n## Observations\n\n- [a] b\n\n## Custom Section\n\nFree text kept.\n\n## Relations\n\n- r [[T]]\n",
    );
    expect(parsed.content).toContain("Intro.");
    expect(parsed.content).toContain("## Custom Section");
    expect(parsed.content).toContain("Free text kept.");
    expect(parsed.observations).toHaveLength(1);
    expect(parsed.relations).toHaveLength(1);
  });

  it("throws PARSE_ERROR for a malformed relation with the line number", () => {
    try {
      parseBody("## Relations\n\n- broken relation no brackets\n");
      throw new Error("expected PARSE_ERROR");
    } catch (e) {
      const err = e as StoreError;
      expect(err.code).toBe("PARSE_ERROR");
      expect(err.message).toContain("Line 3");
    }
  });
});

describe("renderBody", () => {
  it("inverts parseBody exactly (canonical shape, blank line after the fence)", () => {
    const parsed = {
      content: "Prose.",
      observations: [{ category: "decision", content: "the engine", tags: ["memory"] }],
      relations: [{ predicate: "implements", target: "Auth" }],
    };
    expect(renderBody(parsed)).toBe(
      "\nProse.\n\n## Observations\n\n- [decision] the engine #memory\n\n## Relations\n\n- implements [[Auth]]\n",
    );
  });

  it("renders an empty body as an empty string", () => {
    expect(renderBody({ content: "", observations: [], relations: [] })).toBe("");
  });

  it("round-trips its own output (idempotent)", () => {
    const once = renderBody({
      content: "Words.",
      observations: [{ category: "a", content: "b", tags: [] }],
      relations: [],
    });
    const twice = renderBody(parseBody(once));
    expect(twice).toBe(once);
  });
});

describe("grammar renderers", () => {
  it("renderObservation emits `- [category] content #tags`", () => {
    expect(renderObservation({ category: "c", content: "text", tags: ["x", "y"] })).toBe(
      "- [c] text #x #y",
    );
  });

  it("renderRelation emits `- predicate [[Target]]`", () => {
    expect(renderRelation({ predicate: "p", target: "T" })).toBe("- p [[T]]");
  });
});
