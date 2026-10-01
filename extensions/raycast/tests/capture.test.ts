// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { describe, expect, it, vi } from "vitest";
import {
  capture,
  parseWriteNote,
  splitCaptureText,
  writeNoteArgs,
} from "../src/core/capture";
import { BmCommandError } from "../src/core/errors";

const CREATED = JSON.stringify({
  title: "Distributed locks",
  permalink: "main/inbox/distributed-locks",
  file_path: "/Users/henri/basic-memory/main/inbox/distributed-locks.md",
  action: "created",
});

/** Mock runner: records calls, returns a fixed stdout, never touches a real bm. */
function runner(stdout: string) {
  const calls: { file: string; args: string[] }[] = [];
  const run = vi.fn(async (file: string, args: string[]) => {
    calls.push({ file, args });
    return { stdout, stderr: "" };
  });
  return { run, calls };
}

describe("splitCaptureText", () => {
  it("splits first line (title) from the rest (body)", () => {
    expect(splitCaptureText("Distributed locks\nFencing tokens etc.")).toEqual({
      title: "Distributed locks",
      content: "Fencing tokens etc.",
    });
  });

  it("keeps internal paragraphs and trims the edges", () => {
    expect(splitCaptureText("  Title \n\npara one\npara two\n")).toEqual({
      title: "Title",
      content: "para one\npara two",
    });
  });

  it("yields empty content for a single-line note", () => {
    expect(splitCaptureText("Just a title")).toEqual({
      title: "Just a title",
      content: "",
    });
  });
});

describe("write-note argv shape", () => {
  it("pins tool write-note with --title, --folder, --content in order", () => {
    expect(
      writeNoteArgs("Distributed locks\nFencing tokens etc.", "inbox"),
    ).toEqual([
      "tool",
      "write-note",
      "--title",
      "Distributed locks",
      "--folder",
      "inbox",
      "--content",
      "Fencing tokens etc.",
    ]);
  });

  it("honours an explicit title override over the first line", () => {
    expect(writeNoteArgs("first line", "inbox", "My title")).toEqual([
      "tool",
      "write-note",
      "--title",
      "My title",
      "--folder",
      "inbox",
      "--content",
      "",
    ]);
  });
});

describe("capture", () => {
  it("executes write-note and maps action created", async () => {
    const { run, calls } = runner(CREATED);
    const result = await capture(
      "/opt/homebrew/bin/bm",
      "Distributed locks\nbody",
      "inbox",
      undefined,
      run,
    );

    expect(run).toHaveBeenCalledOnce();
    expect(calls[0]).toEqual({
      file: "/opt/homebrew/bin/bm",
      args: [
        "tool",
        "write-note",
        "--title",
        "Distributed locks",
        "--folder",
        "inbox",
        "--content",
        "body",
      ],
    });
    expect(result).toEqual({
      title: "Distributed locks",
      permalink: "main/inbox/distributed-locks",
      file_path: "/Users/henri/basic-memory/main/inbox/distributed-locks.md",
      action: "created",
    });
  });

  it.each(["updated", "conflict"] as const)(
    "maps action %s",
    async (action) => {
      const { run } = runner(
        JSON.stringify({
          title: "t",
          permalink: "main/inbox/t",
          file_path: "/x/main/inbox/t.md",
          action,
        }),
      );
      const result = await capture("bm", "t", "inbox", undefined, run);
      expect(result.action).toBe(action);
    },
  );

  it("maps a non-zero exit to BmCommandError carrying the CLI's stderr", async () => {
    const run = vi.fn(async () => {
      const err = new Error("bm failed") as Error & {
        code: number;
        stderr: string;
      };
      err.code = 1;
      err.stderr = "the main project is wedged";
      throw err;
    });
    await expect(
      capture("bm", "t", "inbox", undefined, run),
    ).rejects.toMatchObject({
      name: "BmCommandError",
      exitCode: 1,
    });
    await expect(capture("bm", "t", "inbox", undefined, run)).rejects.toThrow(
      /wedged/,
    );
  });

  it("rejects stdout that does not match the 0.23.x contract", async () => {
    const { run } = runner("not json at all");
    await expect(
      capture("bm", "t", "inbox", undefined, run),
    ).rejects.toMatchObject({
      name: "BmContractError",
    });
  });

  it("rejects valid JSON that lacks the contract fields", async () => {
    const { run } = runner(JSON.stringify({ hello: "world" }));
    await expect(
      capture("bm", "t", "inbox", undefined, run),
    ).rejects.toMatchObject({
      name: "BmContractError",
    });
  });
});

describe("parseWriteNote", () => {
  it("passes through all three actions", () => {
    for (const action of ["created", "updated", "conflict"] as const) {
      expect(
        parseWriteNote(
          JSON.stringify({
            title: "t",
            permalink: "p",
            file_path: "f",
            action,
          }),
        ),
      ).toMatchObject({ action });
    }
  });
});

describe("BmCommandError", () => {
  it("includes exit code and stderr in the message", () => {
    const err = new BmCommandError({
      bin: "bm",
      args: ["tool", "write-note"],
      exitCode: 1,
      stderr: "boom",
    });
    expect(err.message).toContain("exit 1");
    expect(err.message).toContain("boom");
  });
});
