# Claude memory

**What moves:** conversations and project docs via the upstream importers;
memory data is in the official export but only as copyable text — distill it
by hand.

## Export from Claude

Click your initials (lower-left) → **Settings** → **Privacy** → **Export
data**. Anthropic emails a download link that expires in 24 hours; download
while signed in — this is not possible from the mobile apps (verified against
Anthropic's privacy pages, 2026-09-24).

Officially: "An export contains your own conversations, projects, and memory"
and "All memory data is included in data exports" (Anthropic help pages,
2026-09-24). The exact file names inside the ZIP are **unverified** —
Anthropic's pages don't enumerate them; open yours and look for a
`conversations.json` / `projects.json` pair before running the importers.

Memory is also viewable directly: Settings → Capabilities → "View and edit
your memory", or ask Claude to write out your memories verbatim and paste the
result into a file. Memory is off by default on Team/Enterprise plans;
memories on sensitive topics (health, politics, and similar) are never saved
by design, and some categories (government IDs, financial accounts) are never
saved at all.

Team/Enterprise: member self-export is off by default — an owner must enable
it under Settings → Organization → Data and privacy.

## Import path today

Unzip the export, then from the folder holding the JSON files:

```bash
bm import claude conversations [conversations.json] [--folder FOLDER]
bm import claude projects [projects.json] [--base-folder BASE_FOLDER]
```

Defaults: `conversations.json` / `projects.json` from the current directory;
conversations land in `conversations/`, projects in `projects/<project>/` (a
`prompt-template.md` per project plus its docs). One Markdown note per
conversation; project docs keep their filenames. Attachments that carry
extracted text are inlined in code fences; binaries never transfer.

Same constraints as every upstream import: no `--project` flag — imports land
in the current **default project**. To stage into a separate project first:

```bash
bm project add staging <path>
bm project default staging
# ... run the imports ...
bm project default <your-previous-default>
```

Aggregate counts only — no dry-run, no per-note manifest. Re-running is safe
but silent: same conversation, same filename, overwritten in place.

Then index:

```bash
bm reindex --search
```

**Memory entries:** the export includes memory data, but as text, not a
structured file — and no importer reads it. Open the memory portion of your
export (or use the view-and-copy flow above) and distill: one note per topic,
entry text as a `[category]` observation, per-project memories as notes with
a `relates_to [[wikilink]]` to the project — update existing notes rather
than duplicating (see AGENTS.md).

## What does not migrate

- **Memory structure** — per-topic and per-project groupings, per-entry
  dates. Reason: the export exposes memory as copyable text, not structured
  data.
- **Sensitive-topic memories** — never saved by Anthropic's design; absent
  from any export.
- **Uploaded files / attachment bytes** — the sign-in-based export path
  carries chats and projects only; use the download-the-ZIP-yourself path for
  files. Third-party reporting says project *knowledge files* still don't
  come along — **unverified**, check your own export.
- **Conversation attachments in the importer** — only those with extracted
  text are inlined; binaries never transfer.
- **Conversation images** — the conversations importer renders text only.

## Tradeoffs

You gain: your full Claude history and project docs as local Markdown, and
memory content — which Anthropic does export — captured as notes you own.

You give up: memory's structure (irrecoverable — re-derive topics by hand),
attachment binaries on some paths, and the never-saved sensitive topics
(absent at the source).

**When not to bother:** if memory is all you're after and you can view it in
Settings anyway, skip the export — copy the memory text straight into notes.
Run the conversation import when you actually want the history searchable.

## Automated import (epic 16) — planned

Nothing below is runnable today. The planned brainbag importer must:

- **Input:** the export's memory data — text or JSON, whichever the export
  actually carries (see the unverified file-names note above).
- **Map:** memory topics → entity notes; per-project memory → notes related
  to the project note; whatever timestamps the format carries → note dates.
- **Report:** per-note manifest and a dry-run — upstream has neither.
- **Still lose:** never-saved sensitive topics (absent at the source),
  attachment binaries, any structure beyond what the export text carries.

---
Import behavior verified against basic-memory 0.23.2 · 2026-09-24
Sources: findings-repo §2 (probe-verified import surface), findings-sources
§2 (Claude export realities) · retrieved 2026-09-24
