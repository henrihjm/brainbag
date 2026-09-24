// Shared helpers for the store-check test suites — pure utilities only, no
// vitest imports (so any test file can pull them in without ordering games).
// The fake `basic-memory` writer is for the index check's spawn path: it must
// land in the fixture's fake bin, never anywhere the real PATH could see.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CheckResult, DoctorOptions, Finding } from "../types.ts";

/** Resolved options with the offline test defaults (D4): no network, short timeouts. */
export function doctorOptions(overrides: Partial<DoctorOptions> = {}): DoctorOptions {
  return { fix: false, json: false, timeoutMs: 2000, noNetwork: true, ...overrides };
}

/**
 * One comparable string per finding: check id, severity, evidence path/line,
 * plus the evidence fields that distinguish same-line sub-cases (link target,
 * permalink, unknown-field names). Golden comparisons use sets of these.
 */
export function fingerprint(finding: Finding): string {
  const evidence = finding.evidence;
  const parts = [finding.checkId, finding.severity, String(evidence.path ?? ""), String(evidence.line ?? "")];
  for (const key of ["target", "permalink", "fields", "problem", "files", "alsoIn", "source"]) {
    const value = evidence[key];
    if (typeof value === "string") parts.push(`${key}=${value}`);
  }
  return parts.join("|");
}

export function findingSet(...results: CheckResult[]): Set<string> {
  return new Set(results.flatMap((result) => result.findings.map(fingerprint)));
}

/** Write a fake `basic-memory` executable printing the given body into the fixture's fake bin. */
export async function writeBasicMemoryFake(bin: string, body: string): Promise<void> {
  await mkdir(bin, { recursive: true });
  await writeFile(join(bin, "basic-memory"), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
}
