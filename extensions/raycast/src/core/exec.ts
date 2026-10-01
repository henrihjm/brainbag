// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { BmCommandError } from "./errors";

const execFileAsync = promisify(execFile);

/** Runs a binary with args; resolves with stdout/stderr, rejects on non-zero exit. */
export type ExecFileFn = (
  file: string,
  args: string[],
) => Promise<{ stdout: string; stderr: string }>;

/**
 * Search results can carry whole-note `content`, so the default runner allows
 * 32 MiB before execFile bails with ENOBUFS on a large store.
 */
export const defaultExecFile: ExecFileFn = (file, args) =>
  execFileAsync(file, args, { maxBuffer: 32 * 1024 * 1024 });

/** Normalize an unknown exec rejection into a BmCommandError. */
export function toBmCommandError(
  bin: string,
  args: readonly string[],
  err: unknown,
): BmCommandError {
  if (typeof err === "object" && err !== null) {
    const e = err as { code?: unknown; stderr?: unknown; stdout?: unknown };
    return new BmCommandError({
      bin,
      args,
      exitCode: typeof e.code === "number" ? e.code : undefined,
      stderr: typeof e.stderr === "string" ? e.stderr : "",
      stdout: typeof e.stdout === "string" ? e.stdout : "",
    });
  }
  return new BmCommandError({ bin, args });
}
