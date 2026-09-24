import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigError, DEFAULT_CONFIG, defaultConfigPath, expandHomePath, loadConfig } from "../src/config.js";

// Fictional home so '~/' expansion is asserted against a known value.
const HOME = join("/home", "testuser");

async function tempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "brainbag-config-"));
}

/** Write a config.toml into `<dir>/brainbag/` and return its path. */
async function writeDefaultLayout(dir: string, body: string): Promise<string> {
  const brainbag = join(dir, "brainbag");
  await mkdir(brainbag, { recursive: true });
  const file = join(brainbag, "config.toml");
  await writeFile(file, body, "utf8");
  return file;
}

/** Point XDG_CONFIG_HOME at dir for the duration of the test. */
function stubXdg(dir: string): void {
  vi.stubEnv("XDG_CONFIG_HOME", dir);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("defaultConfigPath", () => {
  it("honors XDG_CONFIG_HOME when set", () => {
    expect(defaultConfigPath({ XDG_CONFIG_HOME: "/custom/cfg" })).toBe(
      join("/custom/cfg", "brainbag", "config.toml"),
    );
  });

  it("falls back to ~/.config/brainbag/config.toml", () => {
    expect(defaultConfigPath({ XDG_CONFIG_HOME: "" })).toBe(
      join(homedir(), ".config", "brainbag", "config.toml"),
    );
  });
});

describe("expandHomePath", () => {
  it("expands bare ~ and ~/ prefixes against the given home", () => {
    expect(expandHomePath("~", HOME, "store.path")).toBe(HOME);
    expect(expandHomePath("~/basic-memory", HOME, "store.path")).toBe(join(HOME, "basic-memory"));
  });

  it("passes absolute paths through, normalized", () => {
    expect(expandHomePath("/data/store//nested", HOME, "store.path")).toBe("/data/store/nested");
  });

  it("rejects relative paths with an actionable message", () => {
    expect(() => expandHomePath("notes/store", HOME, "store.path")).toThrow(ConfigError);
    expect(() => expandHomePath("notes/store", HOME, "store.path")).toThrow(/absolute path or start with/);
  });

  it("rejects ~user paths and empty strings", () => {
    expect(() => expandHomePath("~other/store", HOME, "store.path")).toThrow(/~user/);
    expect(() => expandHomePath("  ", HOME, "store.path")).toThrow(/non-empty/);
  });
});

describe("loadConfig — defaults", () => {
  it("returns the spec defaults, expanded, when the default file is absent", async () => {
    const dir = await tempDir();
    stubXdg(dir); // no brainbag/config.toml inside

    const cfg = await loadConfig({ homeDir: HOME });

    expect(cfg).toEqual({
      store: { path: join(HOME, "basic-memory"), inbox: "inbox" },
      filing: { confidenceThreshold: 0.62, dedupe: true, dedupeSimilarity: 0.85 },
      clipboard: { command: "pbpaste" },
      poller: {
        imapHost: "imap.gmail.com",
        imapPort: 993,
        mailbox: "[Gmail]/brainbag",
        subjectTag: "#brainbag",
        pollIntervalSeconds: 60,
        stateFile: join(HOME, ".local", "state", "brainbag", "poll-uids.json"),
      },
    });
  });

  it("expands ~ in DEFAULT_CONFIG the same way loadConfig does", async () => {
    const dir = await tempDir();
    stubXdg(dir);
    const cfg = await loadConfig({ homeDir: HOME });
    // DEFAULT_CONFIG stores the raw ~/ forms; the loader resolves them.
    expect(DEFAULT_CONFIG.store.path).toBe("~/basic-memory");
    expect(cfg.store.path).toBe(join(HOME, "basic-memory"));
  });
});

describe("loadConfig — file overrides", () => {
  it("loads a full config file over the defaults", async () => {
    const dir = await tempDir();
    const file = await writeDefaultLayout(
      dir,
      [
        "[store]",
        'path = "~/store"',
        'inbox = "pending"',
        "",
        "[filing]",
        "confidence_threshold = 0.7",
        "dedupe = false",
        "dedupe_similarity = 0.9",
        "",
        "[clipboard]",
        'command = "pbcopy -p"',
        "",
        "[poller]",
        'imap_host = "imap.fastmail.com"',
        "imap_port = 993",
        'mailbox = "INBOX"',
        'subject_tag = ""',
        "poll_interval_seconds = 30",
        'state_file = "~/state/uids.json"',
        "",
      ].join("\n"),
    );

    const cfg = await loadConfig({ configPath: file, homeDir: HOME });

    expect(cfg.store).toEqual({ path: join(HOME, "store"), inbox: "pending" });
    expect(cfg.filing).toEqual({ confidenceThreshold: 0.7, dedupe: false, dedupeSimilarity: 0.9 });
    expect(cfg.clipboard.command).toBe("pbcopy -p");
    expect(cfg.poller).toEqual({
      imapHost: "imap.fastmail.com",
      imapPort: 993,
      mailbox: "INBOX",
      subjectTag: "",
      pollIntervalSeconds: 30,
      stateFile: join(HOME, "state", "uids.json"),
    });
  });

  it("merges a partial file — unspecified keys keep their defaults", async () => {
    const dir = await tempDir();
    const file = await writeDefaultLayout(dir, "[filing]\nconfidence_threshold = 0.7\n");

    const cfg = await loadConfig({ configPath: file, homeDir: HOME });

    expect(cfg.filing.confidenceThreshold).toBe(0.7);
    expect(cfg.filing.dedupeSimilarity).toBe(0.85); // still the spec default
    expect(cfg.store.path).toBe(join(HOME, "basic-memory"));
    expect(cfg.poller.mailbox).toBe("[Gmail]/brainbag");
  });

  it("prefers runtime overrides over file values, and file values over defaults", async () => {
    const dir = await tempDir();
    const file = await writeDefaultLayout(dir, "[filing]\nconfidence_threshold = 0.7\n");

    const fromFile = await loadConfig({ configPath: file, homeDir: HOME });
    const withOverride = await loadConfig({
      configPath: file,
      homeDir: HOME,
      overrides: { filing: { confidenceThreshold: 0.9 } },
    });

    expect(fromFile.filing.confidenceThreshold).toBe(0.7);
    expect(withOverride.filing.confidenceThreshold).toBe(0.9);
    expect(withOverride.filing.dedupeSimilarity).toBe(0.85); // untouched by the override
  });
});

describe("loadConfig — explicit --config path", () => {
  it("errors when an explicitly given config file is missing", async () => {
    const missing = join(await tempDir(), "nope.toml");
    await expect(loadConfig({ configPath: missing, homeDir: HOME })).rejects.toThrow(ConfigError);
    await expect(loadConfig({ configPath: missing, homeDir: HOME })).rejects.toThrow(/config file not found/);
  });
});

describe("loadConfig — store-path resolution", () => {
  it("expands the default ~/basic-memory against the runtime home", async () => {
    const dir = await tempDir();
    stubXdg(dir);
    const cfg = await loadConfig({ homeDir: "/users/henri" });
    expect(cfg.store.path).toBe(join("/users", "henri", "basic-memory"));
  });

  it("accepts an absolute store path unchanged", async () => {
    const dir = await tempDir();
    const file = await writeDefaultLayout(dir, '[store]\npath = "/data/basic-memory"\n');
    const cfg = await loadConfig({ configPath: file, homeDir: HOME });
    expect(cfg.store.path).toBe("/data/basic-memory");
  });

  it("rejects a repo-relative store path instead of guessing the cwd", async () => {
    const dir = await tempDir();
    const file = await writeDefaultLayout(dir, '[store]\npath = "../basic-memory"\n');
    const err = await loadConfig({ configPath: file, homeDir: HOME }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConfigError);
    expect((err as ConfigError).message).toMatch(/store\.path.*absolute path or start with/);
  });
});

describe("loadConfig — invalid files", () => {
  it("rejects malformed TOML with the file path in the message", async () => {
    const dir = await tempDir();
    const file = await writeDefaultLayout(dir, "[filing\nconfidence_threshold = 0.7");
    await expect(loadConfig({ configPath: file, homeDir: HOME })).rejects.toThrow(/invalid TOML in/);
  });

  it("rejects unknown sections and unknown keys", async () => {
    const dir = await tempDir();
    const unknownSection = await writeDefaultLayout(dir, '[archive]\npath = "/tmp"\n');
    await expect(loadConfig({ configPath: unknownSection, homeDir: HOME })).rejects.toThrow(/unknown section "archive"/);

    const unknownKey = await writeDefaultLayout(dir, "[filing]\nconfidnece_threshold = 0.7\n");
    await expect(loadConfig({ configPath: unknownKey, homeDir: HOME })).rejects.toThrow(/unknown key "filing\.confidnece_threshold"/);
  });

  it("rejects wrong value types", async () => {
    const dir = await tempDir();
    const file = await writeDefaultLayout(dir, '[filing]\nconfidence_threshold = "high"\n');
    await expect(loadConfig({ configPath: file, homeDir: HOME })).rejects.toThrow(/must be a number/);
  });

  it("rejects out-of-range and out-of-spec values", async () => {
    const dir = await tempDir();
    const cases: Array<[string, RegExp]> = [
      ["confidence_threshold = 1.5", /between 0 and 1/],
      ["confidence_threshold = -0.1", /between 0 and 1/],
      ["dedupe_similarity = 1.5", /between 0 and 1/],
    ];
    for (const [line, message] of cases) {
      const file = await writeDefaultLayout(dir, `[filing]\n${line}\n`);
      await expect(loadConfig({ configPath: file, homeDir: HOME })).rejects.toThrow(message);
    }
    const port = await writeDefaultLayout(dir, "[poller]\nimap_port = 70000\n");
    await expect(loadConfig({ configPath: port, homeDir: HOME })).rejects.toThrow(/between 1 and 65535/);
    const interval = await writeDefaultLayout(dir, "[poller]\npoll_interval_seconds = 0\n");
    await expect(loadConfig({ configPath: interval, homeDir: HOME })).rejects.toThrow(/>= 1/);
  });

  it("keeps the inbox inside the store", async () => {
    const dir = await tempDir();
    const absolute = await writeDefaultLayout(dir, '[store]\ninbox = "/tmp/inbox"\n');
    await expect(loadConfig({ configPath: absolute, homeDir: HOME })).rejects.toThrow(/store-relative folder/);

    const escape = await writeDefaultLayout(dir, '[store]\ninbox = "../outside"\n');
    await expect(loadConfig({ configPath: escape, homeDir: HOME })).rejects.toThrow(/inside the store/);

    const nested = await writeDefaultLayout(dir, '[store]\ninbox = "captures/inbox"\n');
    const cfg = await loadConfig({ configPath: nested, homeDir: HOME });
    expect(cfg.store.inbox).toBe("captures/inbox");
  });

  it("allows an empty subject_tag (tag matching disabled) but not an empty command", async () => {
    const dir = await tempDir();
    const noTag = await writeDefaultLayout(dir, '[poller]\nsubject_tag = ""\n');
    const cfg = await loadConfig({ configPath: noTag, homeDir: HOME });
    expect(cfg.poller.subjectTag).toBe("");

    const noCommand = await writeDefaultLayout(dir, '[clipboard]\ncommand = ""\n');
    await expect(loadConfig({ configPath: noCommand, homeDir: HOME })).rejects.toThrow(/clipboard\.command/);
  });
});
