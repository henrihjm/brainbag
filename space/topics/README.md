# topics/

One folder per topic. A topic is the unit of ownership: whoever can approve
changes to `topics/<topic>/` is named in `.github/CODEOWNERS`.

- Name topics with plain lowercase words: `topics/product/`, `topics/infra/`.
- One topic per concern; split a topic when it starts serving two audiences.
- Notes are plain Markdown; the kit's `AGENTS.md` conventions apply — short
  noun titles, `[[wikilinks]]` between notes, one topic per note.
- Every folder here must have an owning line in `.github/CODEOWNERS` naming
  it — the `/topics/**` catch-all is a backstop for root-level files, not a
  substitute for per-topic owners. `check-topic-coverage.sh` fails CI when a
  topic folder is unowned or the catch-all is missing.
