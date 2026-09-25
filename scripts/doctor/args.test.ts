// Unit tests for the doctor argv parser — every flag, every malformed variant.

import { describe, expect, it } from "vitest";
import { DEFAULT_TIMEOUT_MS, parseDoctorArgs, usageText } from "./args.ts";

describe("parseDoctorArgs", () => {
  it("defaults to a read-only, network-on, all-categories run", () => {
    const parsed = parseDoctorArgs([]);
    expect(parsed).toEqual({
      kind: "ok",
      options: {
        fix: false,
        json: false,
        timeoutMs: DEFAULT_TIMEOUT_MS,
        noNetwork: false,
      },
    });
  });

  it("parses each boolean flag", () => {
    expect(parseDoctorArgs(["--fix"])).toMatchObject({
      kind: "ok",
      options: { fix: true },
    });
    expect(parseDoctorArgs(["--json"])).toMatchObject({
      kind: "ok",
      options: { json: true },
    });
    expect(parseDoctorArgs(["--no-network"])).toMatchObject({
      kind: "ok",
      options: { noNetwork: true },
    });
  });

  it("parses --category single, multi, deduped and order-preserving", () => {
    expect(parseDoctorArgs(["--category=store"])).toMatchObject({
      options: { categories: ["store"] },
    });
    expect(parseDoctorArgs(["--category=mcp,sys"])).toMatchObject({
      options: { categories: ["mcp", "sys"] },
    });
    expect(parseDoctorArgs(["--category=env,env,store"])).toMatchObject({
      options: { categories: ["env", "store"] },
    });
  });

  it("accepts the space form for value flags", () => {
    expect(parseDoctorArgs(["--home", "/tmp/x"])).toMatchObject({
      options: { home: "/tmp/x" },
    });
    expect(parseDoctorArgs(["--check", "store.links"])).toMatchObject({
      options: { checks: ["store.links"] },
    });
  });

  it("accumulates repeated --check flags", () => {
    expect(parseDoctorArgs(["--check=a", "--check=b", "--check=c"])).toMatchObject({
      options: { checks: ["a", "b", "c"] },
    });
  });

  it("parses --home and --timeout", () => {
    expect(parseDoctorArgs(["--home=/tmp/fake-home"])).toMatchObject({
      options: { home: "/tmp/fake-home" },
    });
    expect(parseDoctorArgs(["--timeout=2500"])).toMatchObject({
      options: { timeoutMs: 2500 },
    });
  });

  it("parses a fully-loaded realistic invocation", () => {
    const parsed = parseDoctorArgs([
      "--fix",
      "--json",
      "--category=mcp,store",
      "--check=store.links",
      "--home=/tmp/h",
      "--timeout=1500",
      "--no-network",
    ]);
    expect(parsed).toEqual({
      kind: "ok",
      options: {
        fix: true,
        json: true,
        categories: ["mcp", "store"],
        checks: ["store.links"],
        home: "/tmp/h",
        timeoutMs: 1500,
        noNetwork: true,
      },
    });
  });

  it("--help wins over other flags", () => {
    expect(parseDoctorArgs(["--json", "--help", "--bogus"])).toEqual({ kind: "help" });
  });

  it.each([
    [["--category=bogus"], /unknown category/],
    [["--category=mcp,"], /empty value/],
    [["--category="], /empty value/],
    [["--check"], /requires a value/],
    [["--check="], /non-empty check id/],
    [["--home"], /requires a value/],
    [["--home="], /non-empty path/],
    [["--timeout"], /requires a value/],
    [["--timeout=abc"], /positive integer/],
    [["--timeout=0"], /positive integer/],
    [["--timeout=-5"], /positive integer/],
    [["--timeout=1.5"], /positive integer/],
    [["--bogus"], /unknown flag/],
    [["positional"], /unexpected argument/],
    [["--json=extra"], /does not take a value/],
  ])("rejects %j", (argv, expectedPattern) => {
    const parsed = parseDoctorArgs(argv);
    expect(parsed.kind).toBe("error");
    // Type narrowing for the assertion below.
    if (parsed.kind !== "error") return;
    expect(parsed.message).toMatch(expectedPattern);
  });

  it("reports whether --json was requested when parsing fails", () => {
    const withJson = parseDoctorArgs(["--json", "--bogus"]);
    const withoutJson = parseDoctorArgs(["--bogus"]);
    expect(withJson.kind === "error" && withJson.jsonRequested).toBe(true);
    expect(withoutJson.kind === "error" && withoutJson.jsonRequested).toBe(false);
  });

  it("detects --json regardless of flag order (D6: JSON error object either way)", () => {
    // A scripting consumer appending --json after a bad flag still gets the
    // JSON error object on stdout — the pre-scan must not depend on parse order.
    const jsonAfterBadFlag = parseDoctorArgs(["--bogus", "--json"]);
    const jsonAfterUnexpected = parseDoctorArgs(["positional", "--json"]);
    const jsonAfterValueFlag = parseDoctorArgs(["--category=nope", "--json"]);
    expect(jsonAfterBadFlag.kind === "error" && jsonAfterBadFlag.jsonRequested).toBe(true);
    expect(jsonAfterUnexpected.kind === "error" && jsonAfterUnexpected.jsonRequested).toBe(true);
    expect(jsonAfterValueFlag.kind === "error" && jsonAfterValueFlag.jsonRequested).toBe(true);
    expect(parseDoctorArgs(["--category=nope"]).kind === "error").toBe(true);
  });

  it("last occurrence of a repeated value flag wins", () => {
    expect(parseDoctorArgs(["--home=/a", "--home=/b"])).toMatchObject({
      options: { home: "/b" },
    });
    expect(parseDoctorArgs(["--timeout=100", "--timeout=200"])).toMatchObject({
      options: { timeoutMs: 200 },
    });
  });

  it("usage text names every flag and every exit code", () => {
    const usage = usageText();
    for (const flag of [
      "--fix",
      "--json",
      "--category",
      "--check",
      "--home",
      "--timeout",
      "--no-network",
      "--help",
    ]) {
      expect(usage).toContain(flag);
    }
    for (const code of ["0", "1", "2", "3"]) {
      expect(usage).toContain(code);
    }
  });
});
