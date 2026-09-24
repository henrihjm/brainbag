# Fixture corpus and gold labels

The precision bar for the graph engine: a synthetic, fully committed Markdown
store plus hand-derived gold labels, compared against the real pipeline
(extractors → `SqliteGraphStore.build`) by `brainbag graph eval`.

- `corpus/` — 32 synthetic notes modeling the conventions documented in the
  repo root `AGENTS.md`, plus the edge cases a deterministic extractor must
  survive. Nothing here is a real note; the directory is safe to commit.
- `gold.json` — expected entities, mentions, and relations per note, derived
  by hand from the corpus content (not from the extractor's output).

## What the corpus covers

| Fixture(s) | Exercises |
| --- | --- |
| `Index.md` | wikilink-only hub note (no frontmatter); every target real or phantom |
| `people/Mira Chen.md` | frontmatter `type: person`, block-list `tags`, `created` + `modified`, known-category observations, relation lines, a prose ISO date that must NOT be extracted |
| `people/Jonas Weber.md` | frontmatter without `type` (no self-mention; aliases from bare `tags`); typed only by another note's `[person]` observation |
| `people/Priya Natarajan.md` | flow-list `tags`, `[date]` observation (backed, confidence 1.0), lowercase-verb relation |
| `people/Tomas Ruiz.md` | no frontmatter at all; unknown `[question]` category yields an untyped mention; `[mood]` with no nameable tokens yields nothing |
| `tools/*` | frontmatter-typed tools; a phantom typed `tool` by observation (`Logseq`, `git`); a `[decision]` observation pointing at a real decision note; an underscore file stem (`Graph_Sync.md`) slugifying to the same id its wikilinks produce |
| `projects/*` | frontmatter-typed projects; pipe-alias relations; a phantom typed `project` (`Dashboard Graph View`); a prose wikilink plus a relation to the same target (`2026 Roadmap`) producing two different mention signals |
| `meetings/*` | stem-derived permalinks with leading digits (`2026-09-24-kickoff`); frontmatter `permalink` overriding a date-like stem; an unrecognized frontmatter `type: standard` (stays untyped, no self-mention); an implausible `created: 2026-13-45` (yields nothing); date look-alikes inside an observation (`2026-09-285`, `id-2026-09-28`) rejected while the clean date is kept |
| `decisions/*` | typed decisions; a relation-like line with trailing text and a capitalized verb (`Relates_to`) that must fall back to plain wikilinks, producing no relation |
| `concepts/*` | degenerate link targets (`[[|x]]`, `[[ ]]`, `[[[]]]`) producing nothing; case/underscore-insensitive link spellings collapsing to one id; near-miss names never colliding (`Graph Engine` vs `Knowledge Graph Engine`, `Mira Chen` vs `Mira Chen Jacobs`); aliases unioned across a line; links in emphasis and headings; a link inside a code span is out of scope for v1 and avoided |
| `.graph/keep.md` | hidden directories (the index's own home) are skipped by the walker |
| `attachments/scratch.txt` | non-Markdown files are ignored |

## Labeling rules (how gold was derived)

Gold describes the **correct final index** — what the graph should contain
after `build` runs the identity pass, every extractor, and the store merge —
not what any single extractor returns:

1. **Entity type** is the single most specific claim consistent across the
   whole corpus: frontmatter `type` and known `[category]` observations are
   specific; plain wikilinks, relation targets, and unknown categories only
   ever claim untyped `note`. The corpus deliberately contains no
   specific-vs-specific conflicts (e.g. one note calling `[[X]]` a `[tool]`
   and another a `[person]`) — `eval` would not detect order-dependent
   merging of that kind, so the corpus avoids depending on it.
2. **Mentions** compare as `(note, entity, signal)` sets. Observation-sourced
   wikilinks carry signal `observation` (the category typed the line — they
   are not double-labeled as `wikilink`); relation-line targets carry
   `relation`; a recognized frontmatter `type` produces one self-mention with
   signal `frontmatter`; `created`/`modified` and non-`[date]`-category ISO
   dates carry `date-pattern`; a `[date]` observation's date carries
   `observation` (backed, confidence 1.0 vs the pattern's 0.9).
3. **Line numbers and confidence are provenance, not labels** — gold pins
   what was extracted, not where in the file or at what score.
4. **Relations** come only from `- verb [[Target]]` lines; the subject is
   always the note's own permalink. The predicate vocabulary is open;
   `gold.json` pins the verbs the corpus uses.
5. **Phantom targets** (no file in the corpus) are still entities, typed by
   whatever observation convention referenced them.

Corpus/gold parity is checked by the eval: every walked note must have a gold
entry and every gold entry must match a walked note, so a fixture added
without labels (or a relabeled fixture) fails loudly instead of silently
shrinking the comparison set.
