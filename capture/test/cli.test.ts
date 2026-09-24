import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseArgs, usage } from "../src/cli.js";
import { VERSION } from "../src/version.js";

const packageJson = JSON.parse(
  readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"),
) as { version: string };

describe("parseArgs", () => {
  it("parses a capture command with its text", () => {
    expect(parseArgs(["capture", "Met Anna about", "the pricing rewrite"])).toEqual({
      kind: "capture",
      text: "Met Anna about the pricing rewrite",
    });
  });

  it("rejects capture without text", () => {
    expect(parseArgs(["capture"])).toMatchObject({ kind: "error" });
    expect(parseArgs(["capture", "   "])).toMatchObject({ kind: "error" });
  });

  it("maps --help and --version", () => {
    expect(parseArgs(["--help"])).toEqual({ kind: "help" });
    expect(parseArgs(["-h"])).toEqual({ kind: "help" });
    expect(parseArgs(["--version"])).toEqual({ kind: "version" });
    expect(parseArgs(["-V"])).toEqual({ kind: "version" });
  });

  it("errors on unknown commands and on no arguments", () => {
    expect(parseArgs(["frobnicate"])).toMatchObject({ kind: "error" });
    expect(parseArgs([])).toMatchObject({ kind: "error" });
  });
});

describe("usage", () => {
  it("documents the capture command", () => {
    expect(usage()).toContain("capture");
    expect(usage()).toContain("brainbag");
  });
});

describe("VERSION", () => {
  it("stays in lockstep with package.json", () => {
    expect(VERSION).toBe(packageJson.version);
  });
});
