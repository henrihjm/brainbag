import { mkdir, appendFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { BrainbagConfig } from "../config.js";
import { renderNote, slugifyPermalink } from "../grammar.js";
import { resolveNoteRef } from "../resolve.js";
import { errorResult, jsonResult, toolErrorMessage } from "../results.js";

/**
 * forget — the workflow tool upstream's one-way `delete_note` lacks. It never
 * deletes silently: the note is preserved as a tombstone in brainbag's audit
 * state with frontmatter recording what was removed and why, the removal is
 * logged to a JSONL trail, and the result tells the caller exactly how to
 * restore. Per the spec, the audit trail lives in BRAINBAG_STATE and never
 * leaks into the store.
 */

export interface ForgetResult {
  tombstone_path: string;
  original_path: string;
  restore_hint: string;
}

const AUDIT_DIR = "audit";
const AUDIT_LOG = "log.jsonl";

/** Tombstone filename stem: the note's permalink, with title/basename fallbacks. */
function tombstoneStem(
  relPath: string,
  frontmatter: { permalink: string; title: string },
): string {
  if (frontmatter.permalink.trim().length > 0) {
    return slugifyPermalink(frontmatter.permalink);
  }
  if (frontmatter.title.trim().length > 0) {
    return slugifyPermalink(frontmatter.title);
  }
  return slugifyPermalink(path.basename(relPath, ".md"));
}

/**
 * Pick an unused tombstone filename: `<iso-ts>-<permalink>.md`, suffixed
 * `-2`, `-3`, … on a collision. The `wx` flag makes the claim atomic, so two
 * forgets in the same millisecond cannot overwrite each other.
 */
async function reserveTombstonePath(
  auditDir: string,
  stem: string,
  deletedAt: string,
): Promise<string> {
  const base = `${deletedAt}-${stem}.md`;
  for (let attempt = 1; attempt <= 100; attempt++) {
    const name = attempt === 1 ? base : `${deletedAt}-${stem}-${attempt}.md`;
    const candidate = path.join(auditDir, name);
    try {
      await writeFile(candidate, "", { flag: "wx" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        continue;
      }
      throw error;
    }
    return candidate;
  }
  throw new Error(
    `cannot reserve a tombstone filename in ${auditDir}: ${base} and 99 suffixed variants all exist`,
  );
}

/** POSIX single-quote a path so the restore hint survives spaces and globs. */
function shellSingleQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

export interface ForgetInput {
  note: string;
  reason?: string;
}

/**
 * Tombstone a note: read the original, write the tombstone copy into the
 * audit directory, remove the original from the store, append the same record
 * to the JSONL trail. Order matters — tombstone first (nothing is lost if a
 * later step fails), JSONL last (a logged removal that never happened would
 * mislead a restore).
 */
export async function forgetNote(
  config: Pick<BrainbagConfig, "storeDir" | "stateDir">,
  input: ForgetInput,
): Promise<ForgetResult> {
  const resolved = await resolveNoteRef(config.storeDir, input.note);
  const deletedAt = new Date().toISOString();
  const reason = input.reason?.trim();

  // The tombstone is the original note plus audit frontmatter. Frontmatter
  // values must be single-line YAML scalars, so a multi-line reason is
  // collapsed for the tombstone; the JSONL record keeps the exact text.
  const auditFrontmatter: Record<string, string> = {
    original_path: resolved.note.absolutePath,
    deleted_at: deletedAt,
    ...(reason !== undefined && reason.length > 0
      ? { reason: reason.replace(/\s+/g, " ") }
      : {}),
  };
  const tombstone = renderNote({
    ...resolved.note.note,
    extraFrontmatter: {
      ...resolved.note.note.extraFrontmatter,
      ...auditFrontmatter,
    },
  });

  const auditDir = path.join(config.stateDir, AUDIT_DIR);
  await mkdir(auditDir, { recursive: true });
  const tombstonePath = await reserveTombstonePath(
    auditDir,
    tombstoneStem(resolved.note.relPath, resolved.note.note.frontmatter),
    deletedAt,
  );
  await writeFile(tombstonePath, tombstone, "utf8");

  await rm(resolved.note.absolutePath);

  const record = {
    deleted_at: deletedAt,
    original_path: resolved.note.absolutePath,
    permalink: resolved.note.note.frontmatter.permalink,
    title: resolved.note.note.frontmatter.title,
    ...(reason !== undefined && reason.length > 0 ? { reason } : {}),
    tombstone_path: tombstonePath,
  };
  await appendFile(
    path.join(auditDir, AUDIT_LOG),
    `${JSON.stringify(record)}\n`,
    "utf8",
  );

  return {
    tombstone_path: tombstonePath,
    original_path: resolved.note.absolutePath,
    restore_hint: `mv ${shellSingleQuote(tombstonePath)} ${shellSingleQuote(resolved.note.absolutePath)}`,
  };
}

export const ForgetInputSchema = {
  note: z
    .string()
    .min(1)
    .describe(
      "Title, permalink, or store path of the note to forget (an absolute path as cited by recall works)",
    ),
  reason: z
    .string()
    .optional()
    .describe("Why the note is being forgotten, recorded in the audit trail"),
} as const;

/** Register the forget tool on the server. */
export function registerForgetTool(
  server: McpServer,
  config: BrainbagConfig,
): void {
  server.registerTool(
    "forget",
    {
      title: "Forget a note (audit-tracked)",
      description:
        "Forget a note from the shared store — never a silent delete. " +
        "The note is moved to a tombstone in the audit trail (with its original path, a timestamp, and your reason), " +
        "the removal is logged, and the result carries a restore hint that puts the note back if the forgetting was a mistake.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: ForgetInputSchema,
    },
    async (input) => {
      try {
        return jsonResult(await forgetNote(config, input));
      } catch (error) {
        return errorResult(toolErrorMessage(error));
      }
    },
  );
}
