// store.schema — front-matter conventions the docs define and links depend
// on (matrix: duplicate permalinks warn; non-kebab permalinks and unknown
// front-matter fields are info).
//
// Renames ripple into inbound links, so the doctor NEVER rewrites permalinks
// (spec D2) — every finding here is manual, naming the exact safe edit.

import { matrixRow } from "../matrix.ts";
import type { CheckDeclaration } from "../registry.ts";
import type { CheckResult, Finding } from "../types.ts";
import { buildIdentity, type NoteIdentity } from "./wikilinks.ts";
import {
  KNOWN_FRONT_MATTER_FIELDS,
  kebabCase,
  loadStoreNotes,
  type StoreNote,
} from "./notes.ts";
import { skipUnlessStorePresent } from "./paths.ts";

const ROW = matrixRow("store.schema");

/** What a declared permalink must look like (docs: "kebab-case from title"). */
const KEBAB_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const schemaCheck: CheckDeclaration = {
  id: ROW.id,
  category: ROW.category,
  severity: ROW.severity,
  fixKind: ROW.fixKind,
  run: async ({ env }): Promise<CheckResult> => {
    const gate = await skipUnlessStorePresent(env);
    if (gate !== null) return gate;

    const { notes } = await loadStoreNotes(env);
    const identities = notes.map(buildIdentity);
    return {
      findings: [
        ...duplicatePermalinkFindings(identities),
        ...nonKebabFindings(identities),
        ...unknownFieldFindings(notes),
      ],
    };
  },
};

/**
 * Two notes sharing an effective permalink (declared, or derived per the
 * docs' default chain) make every link to it ambiguous — one warn per note
 * in the group, each with its own path+line evidence.
 */
function duplicatePermalinkFindings(identities: NoteIdentity[]): Finding[] {
  const groups = new Map<string, NoteIdentity[]>();
  for (const identity of identities) {
    if (identity.permalink === "") continue;
    const group = groups.get(identity.permalink) ?? [];
    group.push(identity);
    groups.set(identity.permalink, group);
  }

  const findings: Finding[] = [];
  for (const [permalink, group] of groups) {
    if (group.length < 2) continue;
    for (const member of group) {
      const others = group
        .filter((other) => other !== member)
        .map((other) => other.note.displayPath);
      const declaredLine = member.note.frontMatter?.fieldLines.get("permalink");
      findings.push({
        checkId: ROW.id,
        severity: "warn",
        title: ROW.title,
        explanation:
          "Two notes claim the same permalink, so links to it are ambiguous — basic-memory picks one and the other is unreachable by permalink.",
        evidence: {
          path: member.note.displayPath,
          line: declaredLine ?? 1,
          permalink,
          alsoIn: others.join(", "),
        },
        fix: {
          kind: "manual",
          description:
            "Give each note a distinct title (or permalink) — the doctor never rewrites permalinks, renames ripple into inbound links",
        },
      });
    }
  }
  return findings;
}

/** A declared permalink that is not kebab-case may not match what links expect (info). */
function nonKebabFindings(identities: NoteIdentity[]): Finding[] {
  const findings: Finding[] = [];
  for (const identity of identities) {
    const declared = identity.note.frontMatter?.fields.get("permalink");
    if (declared === undefined || declared === "" || KEBAB_PATTERN.test(declared)) continue;
    const line = identity.note.frontMatter?.fieldLines.get("permalink") ?? 1;
    findings.push({
      checkId: ROW.id,
      severity: "info",
      title: ROW.title,
      explanation:
        "basic-memory derives kebab-case permalinks — a declared one in another form can drift from what the indexer records, breaking permalink links.",
      evidence: { path: identity.note.displayPath, line, permalink: declared },
      fix: {
        kind: "manual",
        description: `Set the permalink to its kebab-case form '${kebabCase(declared)}' — the doctor never rewrites permalinks, renames ripple into inbound links`,
      },
    });
  }
  return findings;
}

/** Fields outside the documented schema are indexed under defaults or ignored (info). */
function unknownFieldFindings(notes: StoreNote[]): Finding[] {
  const findings: Finding[] = [];
  for (const note of notes) {
    const frontMatter = note.frontMatter;
    if (frontMatter === null) continue; // missing block is store.frontmatter's finding
    const unknown = [...frontMatter.fields.keys()].filter(
      (field) => !KNOWN_FRONT_MATTER_FIELDS.includes(field),
    );
    if (unknown.length === 0) continue;
    const firstLine = Math.min(
      ...unknown.map((field) => frontMatter.fieldLines.get(field) ?? frontMatter.startLine),
    );
    findings.push({
      checkId: ROW.id,
      severity: "info",
      title: ROW.title,
      explanation:
        "The field is not part of the documented front-matter schema (title, type, tags, permalink, created, modified) — basic-memory ignores it when indexing.",
      evidence: { path: note.displayPath, line: firstLine, fields: unknown.join(", ") },
      fix: {
        kind: "manual",
        description:
          "Move the information into the note body or remove the field — the doctor never edits note content",
      },
    });
  }
  return findings;
}
