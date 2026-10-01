// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { BmContractError } from "./errors";
import { defaultExecFile, toBmCommandError, type ExecFileFn } from "./exec";

export type WriteNoteAction = "created" | "updated" | "conflict";

/** Shape of `bm tool write-note --json`-style stdout in the 0.23.x CLI. */
export interface WriteNoteResult {
  title: string;
  /** Project-prefixed, e.g. `main/inbox/distributed-locks`. */
  permalink: string;
  file_path: string;
  action: WriteNoteAction;
}

const ACTIONS: readonly WriteNoteAction[] = ["created", "updated", "conflict"];

/** Split capture text: the first line is the title, the rest is the body. */
export function splitCaptureText(text: string): {
  title: string;
  content: string;
} {
  const lines = text.split("\n");
  const title = (lines[0] ?? "").trim();
  const content = lines.slice(1).join("\n").trim();
  return { title, content };
}

/** The exact argv `bm tool write-note` is invoked with — pinned by tests. */
export function writeNoteArgs(
  text: string,
  folder: string,
  title?: string,
): string[] {
  const parts = splitCaptureText(text);
  return [
    "tool",
    "write-note",
    "--title",
    title ?? parts.title,
    "--folder",
    folder,
    "--content",
    parts.content,
  ];
}

function isAction(value: unknown): value is WriteNoteAction {
  return (
    typeof value === "string" && (ACTIONS as readonly string[]).includes(value)
  );
}

function snippet(stdout: string): string {
  const trimmed = stdout.trim();
  if (!trimmed) return "(empty output)";
  return trimmed.length > 160 ? `${trimmed.slice(0, 160)}…` : trimmed;
}

/** Parse `write-note` stdout against the 0.23.x contract. */
export function parseWriteNote(stdout: string): WriteNoteResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new BmContractError(
      `write-note printed non-JSON output: ${snippet(stdout)}`,
    );
  }
  const rec = parsed as Partial<WriteNoteResult> | null;
  if (
    !rec ||
    typeof rec.permalink !== "string" ||
    typeof rec.file_path !== "string" ||
    !isAction(rec.action)
  ) {
    throw new BmContractError(
      `write-note output missing permalink/file_path/action: ${snippet(stdout)}`,
    );
  }
  return {
    title: typeof rec.title === "string" ? rec.title : "",
    permalink: rec.permalink,
    file_path: rec.file_path,
    action: rec.action,
  };
}

/**
 * File a note: one exec of `bm tool write-note`. A non-zero exit throws
 * BmCommandError — the caller keeps the capture text alive and shows the error.
 */
export async function capture(
  bm: string,
  text: string,
  folder: string,
  title?: string,
  run: ExecFileFn = defaultExecFile,
): Promise<WriteNoteResult> {
  const args = writeNoteArgs(text, folder, title);
  let stdout: string;
  try {
    ({ stdout } = await run(bm, args));
  } catch (err) {
    throw toBmCommandError(bm, args, err);
  }
  return parseWriteNote(stdout);
}
