// FileEditPlan application — the only code that rewrites a file on --fix
// (spec D2: "merge, never replace; timestamped .bak-<ts> sibling before first
// write of a run").
//
// Kinds, and what each may do:
//   merge   parse the client config, assign the plan's canonical entry at the
//           plan's servers path + name, serialize back. Every neighbor key —
//           every unrelated server entry, every other setting — survives; the
//           doctor's own entry key is the one value rewritten.
//   prepend front matter ahead of existing note bytes; the body is never
//           touched. Already-prepended content is detected and skipped.
//   create  write a new store file. An existing file is never overwritten —
//           that would be a rewrite wearing a "create" label.
//
// All writes go through the Environment port (spec: "All fix execution goes
// through the Environment port"). Before the first write to a file in a run,
// the original bytes land in a `<name>.bak-<runId>` sibling — the runId
// (one per doctor invocation) is what makes "before first write per run"
// observable and the backup findable again.

import type { ConfigMergePlan } from "../mcp/config-state.ts";
import type { Environment, FileEditPlan } from "../types.ts";
import { parseConfigFile, serializeConfigFile, type ParsedConfigFile } from "./parse-config.ts";
import { FixFailure, type FixValue } from "./types.ts";

/** Sibling backup name for a file's first write during run `runId`. */
export function backupPathFor(path: string, runId: string): string {
  return `${path}.bak-${runId}`;
}

/**
 * Run-scoped set of files already backed up (spec: backup "before first write
 * per run" — a second write to the same file in one run never re-backs-up the
 * already-fixed bytes).
 */
export class BackupLedger {
  readonly #backedUp = new Set<string>();

  constructor(private readonly runId: string) {}

  /**
   * Copy `env`'s current bytes at `path` to the timestamped backup sibling.
   * Idempotent per run; the backup is verified to exist before any write is
   * allowed to proceed.
   */
  async backupOnce(env: Environment, path: string): Promise<string> {
    const backupPath = backupPathFor(path, this.runId);
    if (this.#backedUp.has(path)) return backupPath;
    const original = await env.readFile(path);
    if (original === null) {
      throw new FixFailure(`cannot back up ${path}: unreadable — refusing to write without a backup`);
    }
    await writeThrough(env, backupPath, original);
    const stored = await env.readFile(backupPath);
    if (stored !== original) {
      throw new FixFailure(`backup verification failed for ${path} — refusing to write`);
    }
    this.#backedUp.add(path);
    return backupPath;
  }
}

/** The run id: one timestamp per doctor invocation, e.g. "20260925T103000000Z". */
export function timestampRunId(now: Date = new Date()): string {
  // Fixed width: YYYYMMDD (8) + T + HHMMSS (6) + millis (3, ISO pads) = 18.
  return `${now.toISOString().replaceAll(/[-:]/g, "").replaceAll(".", "").slice(0, 18)}Z`;
}

async function writeThrough(env: Environment, path: string, content: string): Promise<void> {
  try {
    await env.writeFile(path, content);
  } catch (err) {
    throw new FixFailure(`write failed for ${path}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export interface FileEditOutcome {
  value: FixValue;
  /** Human action line when a write happened (or was proven unnecessary). */
  action?: string;
}

/**
 * Apply one FileEditPlan through the Environment port. Throws FixFailure on
 * any refusal — never mutates halfway to a failure (read → decide → backup →
 * write, in that order).
 */
export async function applyFileEdit(
  edit: FileEditPlan,
  env: Environment,
  ledger: BackupLedger,
): Promise<FileEditOutcome> {
  if (edit.kind === "merge") return applyMerge(edit, env, ledger);
  if (edit.kind === "prepend") return applyPrepend(edit, env, ledger);
  return applyCreate(edit, env);
}

/** The ConfigMergePlan FileEditPlan.entry must carry — validated, never cast blind. */
function isConfigMergePlan(entry: unknown): entry is ConfigMergePlan {
  if (typeof entry !== "object" || entry === null) return false;
  const candidate = entry as Partial<ConfigMergePlan> & Record<string, unknown>;
  const server = candidate.server;
  return (
    (candidate.format === "json" || candidate.format === "toml") &&
    Array.isArray(candidate.serversPath) &&
    candidate.serversPath.every((part) => typeof part === "string") &&
    typeof candidate.name === "string" &&
    typeof server === "object" &&
    server !== null &&
    typeof (server as { command?: unknown }).command === "string" &&
    Array.isArray((server as { args?: unknown }).args) &&
    ((server as { args: unknown[] }).args as unknown[]).every((arg) => typeof arg === "string")
  );
}

async function applyMerge(edit: FileEditPlan, env: Environment, ledger: BackupLedger): Promise<FileEditOutcome> {
  if (!isConfigMergePlan(edit.entry)) {
    throw new FixFailure("merge plan is not a valid {format, serversPath, name, server} structure");
  }
  const plan = edit.entry;
  const stat = await env.stat(edit.path);
  if (!stat.exists) {
    throw new FixFailure(`cannot merge into ${edit.path}: the file does not exist (restore it from its configs/ template first)`);
  }
  const content = await env.readFile(edit.path);
  if (content === null) {
    throw new FixFailure(`cannot merge into ${edit.path}: the file is unreadable`);
  }
  const parsed = parseConfigFile(plan.format, content);
  if (parsed === null) {
    throw new FixFailure(`cannot merge into ${edit.path}: the file does not parse as ${plan.format}`);
  }

  const servers = walkToServers(parsed, plan);
  const canonicalEntry: Record<string, unknown> = { command: plan.server.command, args: [...plan.server.args] };
  if (servers[plan.name] !== undefined && sameServerEntry(servers[plan.name], canonicalEntry)) {
    return { value: { kind: "already-satisfied", detail: `${plan.name} entry is already canonical` } };
  }

  const backupPath = await ledger.backupOnce(env, edit.path);
  servers[plan.name] = canonicalEntry;
  const serialized = serializeConfigFile(parsed);
  if (serialized === content) {
    // Serialization reproduced the bytes exactly — no write needed.
    return { value: { kind: "already-satisfied", detail: `${plan.name} entry is already canonical` } };
  }
  await writeThrough(env, edit.path, serialized);
  return {
    value: { kind: "applied", detail: `wrote the canonical ${plan.name} entry (backup: ${backupPath})` },
    action: `merged canonical entry into ${edit.path} (backup: ${backupPath})`,
  };
}

/** Walk the parsed document to the servers object the plan names, creating nothing. */
function walkToServers(parsed: ParsedConfigFile, plan: ConfigMergePlan): Record<string, unknown> {
  let node: unknown = parsed.parsed;
  const walked: string[] = [];
  for (const key of plan.serversPath) {
    if (typeof node !== "object" || node === null || Array.isArray(node)) {
      throw new FixFailure(`cannot merge: the config has no object to hold ${plan.serversPath.join(" → ")}`);
    }
    const record = node as Record<string, unknown>;
    const next = record[key];
    if (next === undefined || next === null) {
      const where = walked.length === 0 ? "root" : `section ${walked.join(" → ")}`;
      throw new FixFailure(
        `cannot merge: the config's ${where} has no "${key}" section — the fix merges into an existing servers section only`,
      );
    }
    walked.push(key);
    node = next;
  }
  if (typeof node !== "object" || node === null || Array.isArray(node)) {
    throw new FixFailure(`cannot merge: ${plan.serversPath.join(" → ")} is not an object in this config`);
  }
  return node as Record<string, unknown>;
}

/** Structural equality of a config's current entry against the canonical {command, args}. */
function sameServerEntry(current: unknown, canonical: Record<string, unknown>): boolean {
  if (typeof current !== "object" || current === null || Array.isArray(current)) return false;
  const record = current as Record<string, unknown>;
  if (record.command !== canonical.command) return false;
  const args = record.args;
  const canonicalArgs = canonical.args;
  if (!Array.isArray(args) || !Array.isArray(canonicalArgs) || args.length !== canonicalArgs.length) return false;
  return args.every((arg, index) => arg === canonicalArgs[index]);
}

async function applyPrepend(edit: FileEditPlan, env: Environment, ledger: BackupLedger): Promise<FileEditOutcome> {
  if (typeof edit.content !== "string") {
    throw new FixFailure("prepend plan carries no content to prepend");
  }
  const content = await env.readFile(edit.path);
  if (content === null) {
    throw new FixFailure(`cannot prepend to ${edit.path}: the file is missing or unreadable`);
  }
  if (content.startsWith(edit.content)) {
    return { value: { kind: "already-satisfied", detail: "front matter is already canonical" } };
  }
  const backupPath = await ledger.backupOnce(env, edit.path);
  await writeThrough(env, edit.path, `${edit.content}${content}`);
  return {
    value: { kind: "applied", detail: "prepended canonical front matter (body untouched)" },
    action: `prepended canonical front matter to ${edit.path} (backup: ${backupPath})`,
  };
}

async function applyCreate(edit: FileEditPlan, env: Environment): Promise<FileEditOutcome> {
  if (typeof edit.content !== "string") {
    throw new FixFailure("create plan carries no content to write");
  }
  const stat = await env.stat(edit.path);
  if (stat.exists) {
    if (!stat.readable) {
      throw new FixFailure(`cannot create ${edit.path}: an unreadable file already exists there`);
    }
    // Never overwrite — a target that already exists means the world moved
    // between the check and the fix (or the check re-ran after a fix).
    return { value: { kind: "already-satisfied", detail: "the target file already exists — nothing written" } };
  }
  await writeThrough(env, edit.path, edit.content);
  return {
    value: { kind: "applied", detail: "created the file" },
    action: `created ${edit.path}`,
  };
}
