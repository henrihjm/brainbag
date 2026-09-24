# Obsidian + Copilot

**What moves:** nearly everything — the vault is already Markdown with
`[[wikilinks]]`; copy it. Copilot's chat history is vault Markdown too. Only
keys and the embedding index need rebuilding.

## Export from Obsidian + Copilot

There is nothing to export: the vault *is* the data. What matters is knowing
where Copilot keeps its state (verified against the official Copilot docs,
2026-09-24):

- **Chat history** — saved as Markdown in the vault, autosaved by default
  under `<Copilot folder>/copilot-conversations/`, one YAML-frontmatter note
  per conversation. The exact default location of `<Copilot folder>` is
  **unverified** — find yours in Copilot's settings, or search the vault for
  `copilot-conversations`.
- **Settings** — vault-local plugin data.
- **License/API keys** — stored in the device's Obsidian Keychain; they do
  not leave the device.
- **Embedding index** — powered by Miyo (legacy versions:
  `.obsidian/copilot-index-<hash>.json`); rebuildable, never worth copying.

## Import path today

No importer needed — both sides are Markdown. Procedure:

1. Copy the notes you want from the vault into `~/basic-memory` (or any
   project folder). The whole vault is usually overkill: the store is a new
   graph, and every note you bring competes for recall.
2. Convert Copilot chat notes if you want them as knowledge rather than
   transcripts: strip Copilot's frontmatter and pull the substance into
   `[category]` observations on a topic note, preferring update-over-
   duplicate (see AGENTS.md). Left as-is they remain readable transcripts —
   no importer is involved either way; the files are already Markdown.
3. Re-point links that referenced notes you left behind: rewrite them as
   `[[wikilinks]]` to the notes that now hold that content.
4. Index:

```bash
bm reindex --search
```

On the Copilot side (if you are also moving machines): install Copilot
fresh, re-enter your keys, run a full re-index. None of that touches the
store.

## What does not migrate

- **The embedding index** — regenerate by re-indexing on the new side.
  Reason: derived data; Miyo's index and the legacy JSON indexes are
  machine-local.
- **License/API keys** — re-enter them. Reason: device keychain, by design.
- **Copilot settings** — vault-local plugin data; copy it if you want them,
  or reconfigure.
- **Nothing about the notes themselves** — Markdown with wikilinks is
  already the store's format.

## Tradeoffs

You gain: the easiest migration of the five — a file copy — and chat history
that needs no vendor export at all.

You give up: nothing that isn't rebuildable. The real cost is curation: a
vault copied wholesale brings years of accumulated notes into a graph where
every note competes for recall, and Copilot chats left unconverted stay
transcripts instead of becoming knowledge. Bring notes deliberately and
distill as you go.

**When not to bother:** if you use Obsidian *as* your basic-memory folder
(point Copilot at `~/basic-memory`), there is no migration — you're already
done. This guide is for vaults living elsewhere.

## Automated import (epic 16) — planned

Nothing below is runnable today. The planned brainbag converter must:

- **Input:** a vault folder (or its `copilot-conversations/` specifically).
- **Map:** Copilot chat notes → distilled observation notes (frontmatter
  stripped); ordinary notes passed through untouched.
- **Report:** per-note manifest and a dry-run — upstream has neither.
- **Still lose:** nothing in the notes themselves; embedding state is
  rebuilt, not migrated.

---
Import behavior verified against basic-memory 0.23.2 · 2026-09-24
Sources: findings-repo §2 (probe-verified import surface), findings-sources
§4 (Obsidian+Copilot export realities) · retrieved 2026-09-24
