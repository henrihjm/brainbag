// store.links — every [[wikilink]] resolves to a real note (matrix: fires
// when a target matches nothing by permalink, title, file path, or filename
// stem). One finding per distinct broken target; the first occurrence carries
// the path+line evidence and `occurrences` counts the rest.
//
// The fix is the basic-memory way (spec: "links make notes"): create the
// missing target as a stub note with canonical front matter. Additive only —
// nothing existing is ever rewritten. Unreadable notes are skipped here;
// store.frontmatter already reports them, and their links cannot be read.

import { matrixRow } from "../matrix.ts";
import type { CheckDeclaration } from "../registry.ts";
import type { CheckResult, Finding } from "../types.ts";
import { canonicalFrontMatterBlock, loadStoreNotes, type StoreNote } from "./notes.ts";
import { skipUnlessStorePresent, storeRoot } from "./paths.ts";
import {
  buildLinkIndex,
  extractWikilinks,
  normalizeLinkKey,
  resolveWikilink,
} from "./wikilinks.ts";

const ROW = matrixRow("store.links");

export const linksCheck: CheckDeclaration = {
  id: ROW.id,
  category: ROW.category,
  severity: ROW.severity,
  fixKind: ROW.fixKind,
  run: async ({ env }): Promise<CheckResult> => {
    const gate = await skipUnlessStorePresent(env);
    if (gate !== null) return gate;

    const root = storeRoot(env);
    const { notes } = await loadStoreNotes(env);
    const index = buildLinkIndex(notes);

    // One finding per distinct broken target: the first occurrence carries
    // the path+line evidence, later ones just bump the count.
    interface BrokenTarget {
      target: string;
      source: StoreNote;
      line: number;
      occurrences: number;
    }
    const broken = new Map<string, BrokenTarget>();
    for (const note of notes) {
      for (const link of extractWikilinks(note.lines)) {
        if (resolveWikilink(link.target, index) !== null) continue;
        const key = normalizeLinkKey(link.target);
        const entry = broken.get(key);
        if (entry === undefined) {
          broken.set(key, { target: link.target, source: note, line: link.line, occurrences: 1 });
          continue;
        }
        entry.occurrences += 1;
      }
    }
    return {
      findings: [...broken.values()].map((entry) =>
        brokenLinkFinding(entry.source, entry.target, entry.line, entry.occurrences, root),
      ),
    };
  },
};

/** Stub-note title: the target's last path segment, alias already stripped. */
function targetStem(target: string): string {
  return (target.split("/").pop() ?? target).trim();
}

/** The stub lands at the store root; path separators in the target become hyphens. */
function stubFileName(stem: string): string {
  return `${stem.replace(/[/\\]/g, "-")}.md`;
}

function brokenLinkFinding(
  source: StoreNote,
  target: string,
  line: number,
  occurrences: number,
  root: string,
): Finding {
  const stem = targetStem(target);
  return {
    checkId: ROW.id,
    severity: ROW.severity,
    title: ROW.title,
    explanation:
      "The link points at no note — readers and agents following it land nowhere, so the knowledge it references is effectively lost.",
    evidence: { source: source.displayPath, line, target, occurrences },
    fix: {
      kind: "auto",
      description: `Create stub note '${stem}' with canonical front matter (the basic-memory way: links make notes)`,
      fileEdit: {
        path: `${root}/${stubFileName(stem)}`,
        kind: "create",
        content: `${canonicalFrontMatterBlock(stem)}Created by the doctor as a stub for a broken [[${target}]] link from ${source.relPath}.\n`,
      },
    },
  };
}
