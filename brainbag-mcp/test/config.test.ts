import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, expandTilde, loadConfig } from "../src/config.js";

function tempDir(prefix: string): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

describe("expandTilde", () => {
  it("expands a bare ~ to home", () => {
    expect(expandTilde("~", "/home/henri")).toBe("/home/henri");
  });

  it("expands a ~/ prefix", () => {
    expect(expandTilde("~/basic-memory", "/home/henri")).toBe(
      "/home/henri/basic-memory",
    );
  });

  it("leaves absolute and relative paths alone", () => {
    expect(expandTilde("/data/store", "/home/henri")).toBe("/data/store");
    expect(expandTilde("store", "/home/henri")).toBe("store");
  });
});

describe("loadConfig", () => {
  it("defaults to ~/basic-memory and ~/brainbag under home", () => {
    const home = tempDir("brainbag-home-");
    // The store must exist for startup to succeed.
    mkdirSync(path.join(home, "basic-memory"));

    const config = loadConfig({}, home);

    expect(config.storeDir).toBe(path.join(home, "basic-memory"));
    expect(config.stateDir).toBe(path.join(home, "brainbag"));
    // The state directory is brainbag-owned and created on boot.
    expect(existsSync(path.join(home, "brainbag"))).toBe(true);
  });

  it("honors BRAINBAG_STORE and BRAINBAG_STATE overrides", () => {
    const store = tempDir("brainbag-store-");
    const state = tempDir("brainbag-state-");

    const config = loadConfig(
      { BRAINBAG_STORE: store, BRAINBAG_STATE: state },
      "/home/henri",
    );

    expect(config.storeDir).toBe(store);
    expect(config.stateDir).toBe(state);
  });

  it("fails fast when the store is missing, naming the fix", () => {
    const home = tempDir("brainbag-home-");

    expect(() => loadConfig({}, home)).toThrow(ConfigError);
    expect(() => loadConfig({}, home)).toThrow(/BRAINBAG_STORE/);
    expect(() => loadConfig({}, home)).toThrow(/mkdir/);
  });

  it("fails fast when the store path is a file", () => {
    const home = tempDir("brainbag-home-");
    const storeFile = path.join(home, "not-a-store");
    writeFileSync(storeFile, "not a directory");

    expect(() => loadConfig({ BRAINBAG_STORE: storeFile }, home)).toThrow(
      /must be a directory/,
    );
  });

  it("creates the state directory recursively", () => {
    const store = tempDir("brainbag-store-");
    const state = path.join(tempDir("brainbag-state-parent-"), "nested", "state");

    const config = loadConfig(
      { BRAINBAG_STORE: store, BRAINBAG_STATE: state },
      "/home/henri",
    );

    expect(config.stateDir).toBe(state);
    expect(existsSync(state)).toBe(true);
  });

  it("defaults notesDir to the store root", () => {
    const store = tempDir("brainbag-store-");
    const state = tempDir("brainbag-state-");

    const config = loadConfig(
      { BRAINBAG_STORE: store, BRAINBAG_STATE: state },
      "/home/henri",
    );

    expect(config.notesDir).toBe("");
  });

  it("normalizes BRAINBAG_NOTES_DIR to a store-relative directory", () => {
    const store = tempDir("brainbag-store-");
    const state = tempDir("brainbag-state-");

    const config = loadConfig(
      { BRAINBAG_STORE: store, BRAINBAG_STATE: state, BRAINBAG_NOTES_DIR: "notes/inbox/" },
      "/home/henri",
    );

    expect(config.notesDir).toBe("notes/inbox");
  });

  it("treats a root reference as the store root", () => {
    const store = tempDir("brainbag-store-");
    const state = tempDir("brainbag-state-");

    for (const raw of [".", "  "] as const) {
      const config = loadConfig(
        { BRAINBAG_STORE: store, BRAINBAG_STATE: state, BRAINBAG_NOTES_DIR: raw },
        "/home/henri",
      );
      expect(config.notesDir).toBe("");
    }
  });

  it("refuses a notes dir that escapes the store, naming the var", () => {
    const store = tempDir("brainbag-store-");
    const state = tempDir("brainbag-state-");

    for (const raw of ["../outside", "/etc", ".hidden"]) {
      expect(() =>
        loadConfig(
          { BRAINBAG_STORE: store, BRAINBAG_STATE: state, BRAINBAG_NOTES_DIR: raw },
          "/home/henri",
        ),
      ).toThrow(/BRAINBAG_NOTES_DIR/);
    }
  });
});
