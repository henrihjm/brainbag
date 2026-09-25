import { describe, expect, it } from "vitest";
import { parseObservationLines } from "./parse-observations";

describe("parseObservationLines", () => {
  it("parses the basic-memory observation grammar", () => {
    const { observations, errors } = parseObservationLines(
      "- [decision] File-first integration #architecture\n- [preference] White UI #design #ui",
    );
    expect(errors).toEqual([]);
    expect(observations).toEqual([
      { category: "decision", content: "File-first integration", tags: ["architecture"] },
      { category: "preference", content: "White UI", tags: ["design", "ui"] },
    ]);
  });

  it("reports lines that do not match the grammar", () => {
    const { observations, errors } = parseObservationLines("just prose\n- [ok] fine");
    expect(observations).toEqual([{ category: "ok", content: "fine", tags: [] }]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("Line 1");
  });

  it("skips blank lines", () => {
    const { observations, errors } = parseObservationLines("\n- [note] hi\n\n");
    expect(errors).toEqual([]);
    expect(observations).toHaveLength(1);
  });
});
