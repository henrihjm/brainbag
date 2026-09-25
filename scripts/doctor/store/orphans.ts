// store.orphans — notes isolated in the link graph (matrix/spec A2: zero
// inbound AND zero outbound links). An outbound link counts even when its
// target is broken — the intent to link is there; brokenness is store.links'
// finding. Info severity with no repair: the doctor never writes store
// content outside --fix's additive plans, and only the author knows which
// neighbors belong.

import { matrixRow } from "../matrix.ts";
import type { CheckDeclaration } from "../registry.ts";
import type { CheckResult } from "../types.ts";
import { loadStoreNotes } from "./notes.ts";
import { skipUnlessStorePresent } from "./paths.ts";
import {
  buildLinkIndex,
  extractWikilinks,
  resolveWikilink,
} from "./wikilinks.ts";

const ROW = matrixRow("store.orphans");

export const orphansCheck: CheckDeclaration = {
  id: ROW.id,
  category: ROW.category,
  severity: ROW.severity,
  fixKind: ROW.fixKind,
  run: async ({ env }): Promise<CheckResult> => {
    const gate = await skipUnlessStorePresent(env);
    if (gate !== null) return gate;

    const { notes } = await loadStoreNotes(env);
    const index = buildLinkIndex(notes);

    const hasOutbound = new Set<string>();
    const hasInbound = new Set<string>();
    for (const note of notes) {
      for (const link of extractWikilinks(note.lines)) {
        hasOutbound.add(note.relPath);
        const resolution = resolveWikilink(link.target, index);
        // Only a link that lands somewhere creates an inbound edge — a
        // broken link to nowhere cannot make its target less orphaned.
        if (resolution !== null) hasInbound.add(resolution.identity.note.relPath);
      }
    }

    return {
      findings: notes
        .filter((note) => !hasOutbound.has(note.relPath) && !hasInbound.has(note.relPath))
        .map((note) => ({
          checkId: ROW.id,
          severity: ROW.severity,
          title: ROW.title,
          explanation:
            "Nothing links here and this note links nowhere — search ranks it lower and it never surfaces in related notes, so the knowledge stays hidden.",
          evidence: { path: note.displayPath, line: 1 },
          fix: {
            kind: "none" as const,
            description:
              "No repair — add [[wikilinks]] connecting this note to related notes (the doctor never edits store content)",
          },
        })),
    };
  },
};
