# ChatGPT Memory

**What moves:** conversations via the upstream importer; memory entries only
by hand — no importer reads them.

## Export from ChatGPT

Settings → Data controls → under **Export data** select **Export** →
**Confirm export**. OpenAI emails a download link when the archive is ready —
up to 7 days — and the link expires 24 hours after delivery; download while
signed in to the same account. Self-service export is not available on
Business, Enterprise, or Healthcare workspaces; Edu workspaces need admin
enablement (verified against OpenAI's help pages, 2026-09-24).

The ZIP's file list is not officially documented. Third-party guides agree it
carries `conversations.json` (every conversation, full messages,
timestamps). **Saved-memory entries reportedly land in a top-level
`memory.json`** — reported by three independent third-party sources (2026),
never confirmed by any OpenAI page. **Unverified:** check your own export ZIP
for `memory.json` before counting on it; nothing below depends on it.

## Import path today

Unzip the export, then from the folder holding `conversations.json`:

```bash
bm import chatgpt [conversations.json] [--folder FOLDER]
```

Defaults: reads `conversations.json` from the current directory, writes one
Markdown note per conversation into `conversations/` under the store
(`~/basic-memory` in this kit's setup). There is no `--project` flag —
imports land in the current **default project**. To stage into a separate
project first:

```bash
bm project add staging <path>
bm project default staging
# ... run the import ...
bm project default <your-previous-default>
```

Expect aggregate counts only ("Imported N conversations / M messages") —
no dry-run, no per-note manifest, no preview. Re-running the same import is
safe but silent: filenames derive from date + title, so a re-import
overwrites the same notes rather than duplicating them.

Then index:

```bash
bm reindex --search
```

**Memory entries:** if your export contains `memory.json`, nothing imports
it. Distill by hand — open it (or Settings → Personalization → Memory), and
for each worth-keeping entry write or update a note: entry text as a
`[category]` observation, `[[wikilinks]]` where it connects, update-over-
duplicate when a note already exists (see AGENTS.md). ChatGPT's *memory
summary* is a lossy synthesis; the saved-memories list (or `memory.json`) is
the better source. Saved memories live separately from chat history, so
importing conversations recovers none of them.

## What does not migrate

- **Memory entries** — no importer reads them, and the file itself is
  unconfirmed. Reason: upstream has no memory importer; distill by hand.
- **The memory↔conversation link** — `memory.json` entries carry no pointer
  to the conversation that produced them. Reason: not in the export format.
- **Everything beyond saved memories** — the memory summary is a lossy
  synthesis by design (OpenAI's FAQ concedes it "will not include everything
  that ChatGPT remembers").
- **Images, tool calls, and tool outputs inside conversations** — the
  importer renders only text and code; anything else silently drops.
- **Scheduled tasks and their snapshots** — not included in exports.
- **Connected-app context and chat files** — beyond whatever the archive
  itself carries.

## Tradeoffs

You gain: searchable, locally-owned transcripts of your ChatGPT history, and
hand-curated memory notes any MCP client can recall.

You give up: the memory↔conversation linkage (irrecoverable), non-text
message content (irrecoverable from the export), and recency — the export is
a one-time snapshot, not a sync, and deleted chats cannot be restored from
it.

**When not to bother:** if you used ChatGPT casually, or your memory entries
are few enough to rewrite in ten minutes, skip the conversation import — a
bulk transcript import adds noise the store carries forever. Distill the
memories and move on.

## Automated import (epic 16) — planned

Nothing below is runnable today. The planned brainbag importer must:

- **Input:** the export's `memory.json` (if present) and/or
  `conversations.json`.
- **Map:** each saved memory → an entity note with the entry text as an
  observation; `enabled: false` entries skipped or marked; entry timestamps →
  note dates; surface the memory↔conversation linkage gap in the run report
  rather than guessing links.
- **Report:** per-note manifest and a dry-run — upstream has neither.
- **Still lose:** the linkage (not in the source), the summary's unwritten
  remainder, non-text message content.

---
Import behavior verified against basic-memory 0.23.2 · 2026-09-24
Sources: findings-repo §2 (probe-verified import surface), findings-sources
§1 (ChatGPT export realities) · retrieved 2026-09-24
