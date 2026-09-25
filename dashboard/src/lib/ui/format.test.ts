import { describe, expect, it } from "vitest";
import { formatTimestamp } from "./format";

describe("formatTimestamp", () => {
  it("renders a stable UTC string", () => {
    expect(formatTimestamp("2026-09-24T10:05:00.000Z")).toBe("2026-09-24 10:05 UTC");
  });

  it("returns the input unchanged when unparseable", () => {
    expect(formatTimestamp("not-a-date")).toBe("not-a-date");
  });
});
