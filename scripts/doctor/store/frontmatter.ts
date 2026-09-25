// store.frontmatter — every note carries a YAML front-matter block with a
// title (matrix: "Any .md lacks a YAML front-matter block or a title").
//
// Two sub-cases with deliberately different fixes (D2 safety first):
//  - no block at all → auto: prepend the canonical block (title from the
//    filename stem, kebab permalink); existing body bytes untouched.
//  - block present but no title → manual: prepending a second block above
//    an existing one would produce a malformed note, and no non-destructive
//    byte-safe auto edit exists — so the finding names the exact edit instead.
//
// Unreadable notes surface here too: front matter cannot be verified on a
// file the doctor cannot open, and silently skipping would hide it.

import { matrixRow } from "../matrix.ts";
import type { CheckDeclaration } from "../registry.ts";
import type { CheckResult, Finding } from "../types.ts";
import {
  canonicalFrontMatterBlock,
  loadStoreNotes,
  type StoreNote,
} from "./notes.ts";
import { skipUnlessStorePresent } from "./paths.ts";

const ROW = matrixRow("store.frontmatter");

export const frontmatterCheck: CheckDeclaration = {
  id: ROW.id,
  category: ROW.category,
  severity: ROW.severity,
  fixKind: ROW.fixKind,
  run: async ({ env }): Promise<CheckResult> => {
    const gate = await skipUnlessStorePresent(env);
    if (gate !== null) return gate;

    const { notes, unreadable } = await loadStoreNotes(env);
    return {
      findings: [
        ...unreadable.map((note) => unreadableFinding(note.displayPath)),
        ...notes.flatMap((note) => noteFindings(note)),
      ],
    };
  },
};

function noteFindings(note: StoreNote): Finding[] {
  if (note.frontMatter === null) {
    // Fix content derives from the stem, per the spec ("title from filename
    // stem, kebab permalink") — byte-for-byte what the check will prepend.
    return [
      {
        checkId: ROW.id,
        severity: ROW.severity,
        title: ROW.title,
        explanation:
          "basic-memory reads titles, permalinks, and tags from front matter — without a block the note indexes under defaults and links to it are unreliable.",
        evidence: { path: note.displayPath, line: 1, problem: "missing front-matter block" },
        fix: {
          kind: "auto" as const,
          description: `Prepend canonical front matter to ${note.displayPath} (title from filename stem; body untouched)`,
          fileEdit: {
            path: note.absPath,
            kind: "prepend" as const,
            content: canonicalFrontMatterBlock(note.stem),
          },
        },
      },
    ];
  }
  if ((note.frontMatter.fields.get("title") ?? "") === "") {
    return [
      {
        checkId: ROW.id,
        severity: ROW.severity,
        title: ROW.title,
        explanation:
          "A front-matter block exists but names no title, so the note indexes under its filename — links written for the real title will not resolve.",
        evidence: { path: note.displayPath, line: note.frontMatter.startLine, problem: "front-matter block has no title" },
        fix: {
          kind: "manual" as const,
          description: `Add 'title: ${note.stem}' to the front matter of ${note.displayPath} (inside the existing block — the doctor never edits note content)`,
        },
      },
    ];
  }
  return [];
}

function unreadableFinding(displayPath: string): Finding {
  return {
    checkId: ROW.id,
    severity: ROW.severity,
    title: ROW.title,
    explanation:
      "The file could not be read, so its front matter cannot be verified — unreadable notes are invisible to every store check.",
    evidence: { path: displayPath, line: 1, problem: "unreadable" },
    fix: {
      kind: "manual" as const,
      description: `Check file permissions on ${displayPath} (e.g. chmod u+rw) — the doctor never edits note content`,
    },
  };
}
