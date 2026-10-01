// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

/** A `bm` invocation exited non-zero. Carries the CLI's stderr so failures can speak. */
export class BmCommandError extends Error {
  readonly exitCode: number | undefined;
  readonly stderr: string;
  readonly stdout: string;

  constructor(input: {
    bin: string;
    args: readonly string[];
    exitCode?: number;
    stderr?: string;
    stdout?: string;
  }) {
    const stderr = input.stderr ?? "";
    const details = [
      input.exitCode !== undefined ? `exit ${input.exitCode}` : undefined,
      stderr.trim() ? stderr.trim() : undefined,
    ]
      .filter((part): part is string => part !== undefined)
      .join(": ");
    super(
      `\`${input.bin} ${input.args.join(" ")}\` failed${details ? ` (${details})` : ""}`,
    );
    this.name = "BmCommandError";
    this.exitCode = input.exitCode;
    this.stderr = stderr;
    this.stdout = input.stdout ?? "";
  }
}

/** `bm` printed something that does not match the 0.23.x JSON contract the tests pin. */
export class BmContractError extends Error {
  constructor(detail: string) {
    super(
      `basic-memory CLI output does not match the expected contract: ${detail}`,
    );
    this.name = "BmContractError";
  }
}
