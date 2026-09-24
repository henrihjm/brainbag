import { describe, expect, it } from "vitest";
import { formatDateTime, parseTagList } from "./format";

describe("parseTagList", () => {
  it("splits, trims, and drops empties", () => {
    expect(parseTagList("rust, mcp ,  ")).toEqual(["rust", "mcp"]);
    expect(parseTagList("")).toEqual([]);
  });
});

describe("formatDateTime", () => {
  it("formats an epoch in a stable readable form", () => {
    expect(formatDateTime(1_700_000_000_000)).toMatch(/Nov 14, 2023/);
  });
});
