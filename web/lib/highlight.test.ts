import { describe, expect, it } from "vitest";
import { splitOnMatch } from "./highlight";

describe("splitOnMatch", () => {
  it("returns the whole text as a single segment for an empty query", () => {
    expect(splitOnMatch("Hello world", "")).toEqual([
      { text: "Hello world", match: false },
    ]);
  });

  it("treats whitespace-only queries as empty", () => {
    expect(splitOnMatch("Hello", "   ")).toEqual([{ text: "Hello", match: false }]);
  });

  it("marks case-insensitive matches", () => {
    const segments = splitOnMatch("The Rust Server", "rust");
    expect(segments).toEqual([
      { text: "The ", match: false },
      { text: "Rust", match: true },
      { text: " Server", match: false },
    ]);
  });

  it("marks every occurrence", () => {
    const segments = splitOnMatch("ab ab", "ab");
    expect(segments).toEqual([
      { text: "ab", match: true },
      { text: " ", match: false },
      { text: "ab", match: true },
    ]);
  });

  it("keeps the full text when there is no match", () => {
    expect(splitOnMatch("Hello", "xyz")).toEqual([{ text: "Hello", match: false }]);
  });
});
