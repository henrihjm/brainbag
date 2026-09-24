import { describe, expect, it, vi } from "vitest";
import type { Config } from "../src/config.js";
import {
  CaptureError,
  type CapturePorts,
  type ExistingNote,
  type FilingDecision,
  type WroteNote,
  capture,
} from "../src/core.js";

// Expanded spec defaults — the same values loadConfig() produces for HOME.
const CFG: Config = {
  store: { path: "/home/testuser/basic-memory", inbox: "inbox" },
  filing: { confidenceThreshold: 0.62, dedupe: true, dedupeSimilarity: 0.85 },
  clipboard: { command: "pbpaste" },
  poller: {
    imapHost: "imap.gmail.com",
    imapPort: 993,
    mailbox: "[Gmail]/brainbag",
    subjectTag: "#brainbag",
    pollIntervalSeconds: 60,
    stateFile: "/home/testuser/.local/state/brainbag/poll-uids.json",
  },
};

const INPUT = { text: "Met Anna about the pricing rewrite", source: "argv" as const };

const EXISTING: ExistingNote = {
  path: "person/anna-makivirta.md",
  permalink: "anna-makivirta",
  title: "Anna Makivirta",
  type: "person",
};

function decision(type: FilingDecision["type"], confidence: number): FilingDecision {
  return { type, confidence, evidence: ["cue: test"] };
}

function wrote(path: string, permalink: string): WroteNote {
  return { path, permalink };
}

/** Stub ports with the happy-path canned behavior; tests override per case. */
function makePorts(overrides: Partial<CapturePorts> = {}): CapturePorts {
  return {
    classify: vi.fn(() => decision("person", 0.9)),
    enqueueInbox: vi.fn(async () => wrote("inbox/met-anna.md", "met-anna")),
    findExistingNote: vi.fn(async () => null),
    appendToNote: vi.fn(async () => wrote("person/anna-makivirta.md", "anna-makivirta")),
    writeTemplatedNote: vi.fn(async () => wrote("person/anna-makivirta.md", "anna-makivirta")),
    ...overrides,
  };
}

describe("capture() — confident capture", () => {
  it("classifies, finds no duplicate, and writes a templated note", async () => {
    const ports = makePorts();

    const result = await capture(INPUT, CFG, ports);

    expect(ports.classify).toHaveBeenCalledWith(INPUT, CFG);
    expect(ports.findExistingNote).toHaveBeenCalledTimes(1);
    expect(ports.writeTemplatedNote).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      path: "person/anna-makivirta.md",
      action: "created",
      permalink: "anna-makivirta",
      elapsedMs: expect.any(Number),
    });
    expect(result.elapsedMs).toBeGreaterThanOrEqual(0);
  });

  it("files directly when confidence equals the threshold (at/above files)", async () => {
    const ports = makePorts({ classify: vi.fn(() => decision("project", CFG.filing.confidenceThreshold)) });

    const result = await capture(INPUT, CFG, ports);

    expect(ports.enqueueInbox).not.toHaveBeenCalled();
    expect(result.action).toBe("created");
  });

  it("appends to an existing note on a same-type dedupe match", async () => {
    const ports = makePorts({ findExistingNote: vi.fn(async () => EXISTING) });

    const result = await capture(INPUT, CFG, ports);

    expect(ports.appendToNote).toHaveBeenCalledWith(EXISTING, INPUT, expect.anything(), CFG);
    expect(result).toMatchObject({ action: "appended", permalink: "anna-makivirta" });
    expect(ports.writeTemplatedNote).not.toHaveBeenCalled();
  });

  it("routes a cross-type dedupe match to triage instead of auto-appending", async () => {
    const ports = makePorts({
      classify: vi.fn(() => decision("project", 0.9)),
      findExistingNote: vi.fn(async () => EXISTING), // person note, classifier says project
    });

    const result = await capture(INPUT, CFG, ports);

    expect(ports.appendToNote).not.toHaveBeenCalled();
    expect(ports.enqueueInbox).toHaveBeenCalledTimes(1);
    expect(result.action).toBe("inboxed");
  });

  it("skips the dedupe lookup when filing.dedupe is disabled", async () => {
    const ports = makePorts();
    const noDedupe: Config = { ...CFG, filing: { ...CFG.filing, dedupe: false } };

    const result = await capture(INPUT, noDedupe, ports);

    expect(ports.findExistingNote).not.toHaveBeenCalled();
    expect(ports.appendToNote).not.toHaveBeenCalled();
    expect(result.action).toBe("created");
  });
});

describe("capture() — low confidence", () => {
  it("inboxes without a dedupe lookup when below the threshold", async () => {
    const ports = makePorts({ classify: vi.fn(() => decision("idea", 0.3)) });

    const result = await capture(INPUT, CFG, ports);

    expect(ports.findExistingNote).not.toHaveBeenCalled();
    expect(ports.enqueueInbox).toHaveBeenCalledWith(INPUT, decision("idea", 0.3), CFG);
    expect(result.action).toBe("inboxed");
  });
});

describe("capture() — contract guards", () => {
  it.each(["", "   ", "\n\t"])("rejects whitespace-only input without classifying", async (text) => {
    const ports = makePorts();

    await expect(capture({ ...INPUT, text }, CFG, ports)).rejects.toThrow(CaptureError);
    expect(ports.classify).not.toHaveBeenCalled();
    expect(ports.enqueueInbox).not.toHaveBeenCalled();
  });

  it("rejects a classifier that reports confidence outside 0..1", async () => {
    const ports = makePorts({ classify: vi.fn(() => decision("idea", 1.5)) });

    await expect(capture(INPUT, CFG, ports)).rejects.toThrow(/outside 0..1/);
    expect(ports.enqueueInbox).not.toHaveBeenCalled();
    expect(ports.writeTemplatedNote).not.toHaveBeenCalled();
  });

  it("rejects NaN confidence", async () => {
    const ports = makePorts({ classify: vi.fn(() => decision("idea", Number.NaN)) });

    await expect(capture(INPUT, CFG, ports)).rejects.toThrow(CaptureError);
  });
});

describe("capture() — input shapes", () => {
  it("passes email provenance through to the ports untouched", async () => {
    const ports = makePorts();
    const emailInput = {
      text: "Notes from the vendor call",
      source: "email" as const,
      sender: "vendor@example.com",
      receivedAt: "2026-09-24T10:00:00Z",
    };

    await capture(emailInput, CFG, ports);

    expect(ports.classify).toHaveBeenCalledWith(emailInput, CFG);
    expect(ports.writeTemplatedNote).toHaveBeenCalledWith(emailInput, expect.anything(), CFG);
  });
});
