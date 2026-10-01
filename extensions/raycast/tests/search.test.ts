// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { describe, expect, it, vi } from "vitest";
import {
  parseSearchNotes,
  searchNotes,
  searchNotesArgs,
} from "../src/core/search";

const RAW = JSON.stringify({
  results: [
    {
      title: "Distributed locks",
      score: 0.81,
      permalink: "main/inbox/distributed-locks",
      file_path: "/Users/henri/basic-memory/main/inbox/distributed-locks.md",
      content: "Fencing tokens ensure…",
      matched_chunk: "fencing tokens",
    },
  ],
});

describe("search-notes argv shape", () => {
  it("pins tool search-notes with the query and --json", () => {
    expect(searchNotesArgs("fencing")).toEqual([
      "tool",
      "search-notes",
      "fencing",
      "--json",
    ]);
  });
});

describe("search-notes mapping", () => {
  it("maps title, score, permalink, file_path and matched_chunk", () => {
    const hits = parseSearchNotes(RAW);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      title: "Distributed locks",
      score: 0.81,
      permalink: "main/inbox/distributed-locks",
      file_path: "/Users/henri/basic-memory/main/inbox/distributed-locks.md",
      matched_chunk: "fencing tokens",
    });
  });

  it("treats empty or missing results as no hits — never trusts a count field", () => {
    expect(parseSearchNotes(JSON.stringify({ results: [] }))).toEqual([]);
    expect(parseSearchNotes(JSON.stringify({}))).toEqual([]);
  });

  it("rejects non-JSON stdout", () => {
    expect(() => parseSearchNotes("boom")).toThrowError(/contract/i);
  });
});

describe("searchNotes", () => {
  it("executes the pinned argv against the resolved binary and maps the payload", async () => {
    const run = vi.fn(async () => ({ stdout: RAW, stderr: "" }));
    const hits = await searchNotes("/home/henri/.local/bin/bm", "fencing", run);
    expect(run).toHaveBeenCalledWith("/home/henri/.local/bin/bm", [
      "tool",
      "search-notes",
      "fencing",
      "--json",
    ]);
    expect(hits).toHaveLength(1);
  });

  it("maps a non-zero exit to BmCommandError", async () => {
    const run = vi.fn(async () => {
      const err = new Error("bm failed") as Error & {
        code: number;
        stderr: string;
      };
      err.code = 2;
      err.stderr = "no project configured";
      throw err;
    });
    await expect(searchNotes("bm", "fencing", run)).rejects.toMatchObject({
      name: "BmCommandError",
      exitCode: 2,
    });
  });
});
