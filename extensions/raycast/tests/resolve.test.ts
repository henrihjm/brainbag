// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BmNotFoundError,
  PATH_CANDIDATES,
  expandTilde,
  resolveBm,
} from "../src/core/resolve";

/** Stub exists() that reports a fixed set of present paths. */
function existsAt(present: string[]) {
  return async (path: string) => present.includes(path);
}

describe("PATH_CANDIDATES", () => {
  it("searches in the spec order: ~/.local/bin → /opt/homebrew/bin → /usr/local/bin", () => {
    expect([...PATH_CANDIDATES]).toEqual([
      "~/.local/bin",
      "/opt/homebrew/bin",
      "/usr/local/bin",
    ]);
  });
});

describe("expandTilde", () => {
  it("expands a leading ~ to the home directory", () => {
    expect(expandTilde("~")).toBe(homedir());
    expect(expandTilde("~/.local/bin")).toBe(join(homedir(), ".local/bin"));
  });

  it("leaves absolute and relative paths alone", () => {
    expect(expandTilde("/opt/homebrew/bin")).toBe("/opt/homebrew/bin");
    expect(expandTilde("bin")).toBe("bin");
  });
});

describe("resolveBm", () => {
  it("returns the first existing candidate in order", async () => {
    const bm = await resolveBm(undefined, {
      exists: existsAt([
        join(homedir(), ".local/bin/bm"),
        "/opt/homebrew/bin/bm",
      ]),
    });
    expect(bm).toBe(join(homedir(), ".local/bin/bm"));
  });

  it("skips missing earlier candidates and falls through", async () => {
    const bm = await resolveBm(undefined, {
      exists: existsAt(["/usr/local/bin/bm"]),
    });
    expect(bm).toBe("/usr/local/bin/bm");
  });

  it("probes candidates in order and reports the tilde display paths when none exist", async () => {
    const probed: string[] = [];
    await expect(
      resolveBm(undefined, {
        exists: async (path) => {
          probed.push(path);
          return false;
        },
      }),
    ).rejects.toMatchObject({
      name: "BmNotFoundError",
      searchedPaths: [
        "~/.local/bin/bm",
        "/opt/homebrew/bin/bm",
        "/usr/local/bin/bm",
      ],
    });
    expect(probed).toEqual([
      join(homedir(), ".local/bin/bm"),
      "/opt/homebrew/bin/bm",
      "/usr/local/bin/bm",
    ]);
  });

  it("prefers an explicit path over every candidate", async () => {
    const bm = await resolveBm("/opt/bm", {
      exists: existsAt(["/opt/bm", "/opt/homebrew/bin/bm"]),
    });
    expect(bm).toBe("/opt/bm");
  });

  it("expands ~ in an explicit path", async () => {
    const bm = await resolveBm("~/bin/bm", {
      exists: existsAt([join(homedir(), "bin/bm")]),
    });
    expect(bm).toBe(join(homedir(), "bin/bm"));
  });

  it("throws naming the explicit path when the override does not exist", async () => {
    await expect(
      resolveBm("/opt/missing/bm", { exists: async () => false }),
    ).rejects.toMatchObject({
      name: "BmNotFoundError",
      searchedPaths: ["/opt/missing/bm"],
    });
  });

  it("ignores a whitespace-only override and auto-detects", async () => {
    const bm = await resolveBm("   ", {
      exists: existsAt(["/opt/homebrew/bin/bm"]),
    });
    expect(bm).toBe("/opt/homebrew/bin/bm");
  });
});

describe("BmNotFoundError", () => {
  it("names the searched paths in its message", () => {
    expect(new BmNotFoundError(["/a/bm"]).message).toContain("/a/bm");
  });
});
