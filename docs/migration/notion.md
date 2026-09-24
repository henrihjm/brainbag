# Notion AI

**What moves:** workspace content only — Notion AI keeps no user-facing
memory to migrate. Pages come over as Markdown by hand; there is no
importer.

## Export from Notion

There is no AI layer to export: Notion's AI answers questions over workspace
content at runtime, and Q&A history, typed prompts, and rejected drafts are
not saved anywhere (verified against Notion's export help pages and
third-party reporting, 2026-09-24). What you can migrate is the content
itself.

- **One page or database:** `•••` → **Export** → format **Markdown & CSV**,
  optionally **Include subpages**.
- **Whole workspace:** Settings (sidebar) → Workspace → General → **Export
  all workspace content**. Notion emails a link that expires after 7 days;
  exports can take up to 30 hours; desktop or web only.

The Markdown & CSV export carries: non-database pages as Markdown, full-page
databases as CSV (plus a Markdown file per row-subpage), uploaded files, and
an `index.html` sitemap. Callout blocks become HTML — Markdown has no
equivalent. Comments are **only in HTML exports**. Workspace owners can
disable member export entirely; guests need Full access to export a page.

**Unverified:** whether backlinks survive the Markdown export — Notion's docs
never mention them; check your own export before assuming the link graph
carried over.

## Import path today

No importer exists upstream — basic-memory 0.23.2's four import commands
cover ChatGPT/Claude exports and JSONL graphs only. Manual procedure:

1. Export the pages you actually want. A workspace-wide export is noisy;
   selective exports are faster to distill.
2. Copy the Markdown files into `~/basic-memory` (or any project folder).
3. Fix what the format dropped: callouts are HTML — convert them to Markdown
   text; databases are CSV — promote the rows that deserve to be notes;
   re-create the comments you care about from an HTML export, or let them go.
4. Re-point links: Notion's internal page links won't resolve here — rewrite
   them as `[[wikilinks]]` to the new note titles.
5. Index:

```bash
bm reindex --search
```

6. Distill: exported pages are documents, not knowledge. Per AGENTS.md, pull
   decisions and learnings into proper notes with `[category]` observations
   and `[[wikilinks]]`, preferring update-over-duplicate.

## What does not migrate

- **Notion AI Q&A history, prompts, rejected drafts** — not saved by Notion
  at all. Reason: no such data exists to export.
- **Comments** — dropped by the Markdown & CSV export; present only in HTML
  exports. Reason: Notion's format limitation.
- **Database structure** — becomes flat CSV rows. Reason: format loss.
- **Callouts** — land as HTML. Reason: no Markdown equivalent.
- **Backlinks** — undocumented, presumed absent; verify against your export.
- **Teamspace permissions, automations, Form views** — not part of content
  exports (Form views are not exportable at all).

## Tradeoffs

You gain: your Notion content as local Markdown that every MCP client can
search and build on.

You give up: the runtime AI layer — Notion recomputes it from content, and
the store's own semantic search replaces it — plus comments (unless you fetch
them from an HTML export) and database structure. Note the tension: even
Obsidian's own Notion importer recommends HTML export for fidelity, but
basic-memory is Markdown-native, so HTML means converting it yourself.

**When not to bother:** if what you want from Notion is answers rather than
content, there is nothing to migrate — write the answers into the store as
you learn them. Migrate the pages you'd grieve losing, not the whole
workspace.

## Automated import (epic 16) — planned

Nothing below is runnable today. The planned brainbag importer must:

- **Input:** a Notion Markdown & CSV export (unzipped workspace export or
  per-page exports).
- **Map:** Markdown pages → notes; CSV database rows → notes with columns as
  observations (or a configurable row→note rule); HTML callouts → Markdown;
  report every dropped element (comments, backlinks, views) per file.
- **Report:** per-note manifest and a dry-run — upstream has neither.
- **Still lose:** comments (unless sourced from the HTML export), database
  views, backlinks if absent from the source.

---
Import behavior verified against basic-memory 0.23.2 · 2026-09-24
Sources: findings-repo §2 (probe-verified import surface), findings-sources
§3 (Notion export realities) · retrieved 2026-09-24
