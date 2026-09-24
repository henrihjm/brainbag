// @vitest-environment node
// The store's golden snapshot: one fixture store with known breakage
// (spec deliverable "Store integrity engine"), audited by every store
// check at once, compared AS SETS of finding fingerprints (id, severity,
// evidence path/line, target/permalink/fields/problem/source) — ordering
// must never leak into the assertion. The fixture deliberately overlaps
// concerns: a note with missing front matter is ALSO a graph orphan, and
// the snapshot pins that interaction instead of hiding it.

import { describe, expect, it } from "vitest";
import { withHome } from "../testing/withHome.ts";
import { doctorOptions, findingSet } from "./test-support.ts";
import { frontmatterCheck } from "./frontmatter.ts";
import { linksCheck } from "./links.ts";
import { orphansCheck } from "./orphans.ts";
import { schemaCheck } from "./schema.ts";

const options = doctorOptions();

async function goldenSet(fixture: Awaited<ReturnType<typeof withHome>>): Promise<Set<string>> {
  const [frontmatter, links, orphans, schema] = await Promise.all([
    frontmatterCheck.run({ env: fixture.env, options }),
    linksCheck.run({ env: fixture.env, options }),
    orphansCheck.run({ env: fixture.env, options }),
    schemaCheck.run({ env: fixture.env, options }),
  ]);
  return findingSet(frontmatter, links, orphans, schema);
}

describe("store golden snapshot — one fixture, four checks, compared as sets", () => {
  it("produces exactly the expected finding set for a store with known breakage", async () => {
    const fixture = await withHome({
      store: [
        // Healthy: reached by permalink; links out by the other's permalink.
        { path: "in.md", content: "---\ntitle: Inbound\npermalink: in-perm\n---\n\nSee [[out]].\n" },
        { path: "out.md", content: "---\ntitle: Outbound\npermalink: out\n---\n\nBack to [[Inbound]].\n" },
        // Broken link: its target matches nothing (link is on file line 5).
        { path: "linker.md", content: "---\ntitle: Linker\n---\n\npoints at [[Ghost Permalink]].\n" },
        // Graph-isolated: zero inbound and zero outbound links.
        { path: "island.md", content: "---\ntitle: Island\npermalink: island\n---\n\nAlone by choice.\n" },
        // Duplicate declared permalinks; zeta links the pair so neither is an
        // orphan and the links check stays clean (≥1 match resolves).
        { path: "pair-a.md", content: "---\ntitle: Pair A\npermalink: dup-pair\n---\n" },
        { path: "pair-b.md", content: "---\ntitle: Pair B\npermalink: dup-pair\n---\n" },
        { path: "zeta.md", content: "---\ntitle: Zeta\n---\n\n[[dup-pair]].\n" },
        // Declared non-kebab permalink (file line 3); links out to keep the
        // orphan check out of its hair.
        { path: "not-kebab.md", content: "---\ntitle: Not Kebab\npermalink: Not Kebab\n---\n\nSee [[in-perm]].\n" },
        // Missing front matter AND linkless — two findings from one note.
        { path: "bare.md", content: "Just a body.\n" },
        // A block without a title, also linkless.
        { path: "notitle.md", content: "---\npermalink: notitle\n---\n\nBody.\n" },
        // Unknown front-matter field (file line 3), also linkless.
        { path: "custom.md", content: "---\ntitle: Custom\nstatus: draft\n---\n" },
      ],
    });
    try {
      const actual = await goldenSet(fixture);
      const expected = new Set([
        // store.frontmatter: block missing on bare.md; block without title
        // on notitle.md (both at line 1, with the problem named).
        "store.frontmatter|warn|~/basic-memory/bare.md|1|problem=missing front-matter block",
        "store.frontmatter|warn|~/basic-memory/notitle.md|1|problem=front-matter block has no title",
        // store.links: one finding for the broken target — evidence carries
        // the first-occurrence source and line (the `path` slot is empty by
        // design: links evidence keys are source/line/target).
        "store.links|warn||5|target=Ghost Permalink|source=~/basic-memory/linker.md",
        // store.orphans: every linkless note — bare.md, notitle.md, and
        // custom.md are orphans in addition to their other findings, while
        // island.md is the pure case. Notes linked in or out (the pair via
        // zeta, linker, in/out, zeta, not-kebab) are all protected — EXCEPT
        // pair-b: zeta's [[dup-pair]] matches two notes, and resolution
        // lands on one winner, so pair-b has no resolved inbound edge until
        // the duplicate permalink (schema's warning) is fixed. That
        // unreachability is the user-visible cost of the duplication, so
        // the orphan finding is the system working as designed.
        "store.orphans|info|~/basic-memory/bare.md|1",
        "store.orphans|info|~/basic-memory/notitle.md|1",
        "store.orphans|info|~/basic-memory/custom.md|1",
        "store.orphans|info|~/basic-memory/island.md|1",
        "store.orphans|info|~/basic-memory/pair-b.md|1",
        // store.schema: the declared-duplicate pair (both at their permalink
        // line, each pointing at the other), the non-kebab permalink, and
        // the unknown field.
        "store.schema|warn|~/basic-memory/pair-a.md|3|permalink=dup-pair|alsoIn=~/basic-memory/pair-b.md",
        "store.schema|warn|~/basic-memory/pair-b.md|3|permalink=dup-pair|alsoIn=~/basic-memory/pair-a.md",
        "store.schema|info|~/basic-memory/not-kebab.md|3|permalink=Not Kebab",
        "store.schema|info|~/basic-memory/custom.md|3|fields=status",
      ]);
      expect([...actual].sort()).toEqual([...expected].sort());
    } finally {
      await fixture.dispose();
    }
  });

  it("is all-clean on a healthy store — no false positives anywhere", async () => {
    const fixture = await withHome({
      store: [
        { path: "alpha.md", content: "---\ntitle: Alpha\npermalink: alpha\n---\n\nSee [[Beta]].\n" },
        { path: "beta.md", content: "---\ntitle: Beta\npermalink: beta\n---\n\nBack to [[alpha]].\n" },
        { path: "projects/gamma.md", content: "---\ntitle: Gamma\npermalink: gamma\ntype: note\ntags: [x]\n---\n\nLinks to [[alpha]] too.\n" },
      ],
    });
    try {
      const actual = await goldenSet(fixture);
      expect([...actual].sort()).toEqual([]);
    } finally {
      await fixture.dispose();
    }
  });

  it("every store check reports the missing store through one shared skip", async () => {
    const fixture = await withHome({}); // no store directory
    try {
      const [frontmatter, links, orphans, schema] = await Promise.all([
        frontmatterCheck.run({ env: fixture.env, options }),
        linksCheck.run({ env: fixture.env, options }),
        orphansCheck.run({ env: fixture.env, options }),
        schemaCheck.run({ env: fixture.env, options }),
      ]);
      const reasons = [frontmatter, links, orphans, schema].map((result) => result.skipped?.reason ?? "");
      expect(reasons).toHaveLength(4);
      for (const reason of reasons) {
        expect(reason).toMatch(/store|basic-memory/i);
      }
      expect([frontmatter, links, orphans, schema].every((result) => result.findings.length === 0)).toBe(true);
    } finally {
      await fixture.dispose();
    }
  });
});
