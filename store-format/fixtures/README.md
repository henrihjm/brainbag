# store-format fixtures

The language-neutral conformance corpus for the brainbag store format, version 1.
Fixtures are plain Markdown with YAML front matter and contain no runner logic:
the Rust conformance suite (the `cli/` crate, a later subtask) asserts engine
behavior against the expectations indexed here, and any future runner in another
language consumes the same data untouched. The normative source for every rule
and severity is the approved store-format spec; `store-format/SPEC.md` lands in
a later subtask and supersedes this pointer.

## Layout

```text
store-format/fixtures/
|-- README.md
|-- check_index.py
|-- valid/
|   |-- minimal-v1.md
|   |-- full-v1.md
|   |-- nested/
|   |   `-- full-v1-nested.md
|   `-- grandfathered-v0.md
|-- invalid/
|   |-- frontmatter-parse.md
|   |-- missing-title.md
|   |-- missing-permalink.md
|   |-- duplicate-permalink-a.md
|   |-- duplicate-permalink-b.md
|   |-- bad-permalink-shape.md
|   |-- missing-type.md
|   |-- modified-before-created.md
|   |-- dangling-link.md
|   |-- future-version.md
|   `-- naming/
|       `-- filename-divergence.md
`-- migrations/
    `-- v0-to-v1/
        |-- before.md
        `-- after.md
```

## How the corpus is consumed

- The `valid/` tree lints as a single store and must exit clean at
  `--error-on=info`, except where a fixture's entry below declares an expected
  finding (the grandfathered v0 note).
- Each `invalid/` fixture is linted in isolation - the duplicate-permalink pair
  together, since the rule is store-wide - and must produce exactly the
  findings declared below, no more and no fewer. A regression names itself.
- `migrations/v0-to-v1/` is the byte-exact before/after pair for
  `brainbag migrate --to=1`.

## Index

### valid/

| Fixture | Expected findings |
| --- | --- |
| `valid/minimal-v1.md` | none - clean at `--error-on=info` |
| `valid/full-v1.md` | none - clean at `--error-on=info`; its relations resolve inside the `valid/` store (`[[minimal-v1]]` by exact permalink, `[[Full V1 Nested]]` by exact title) |
| `valid/nested/full-v1-nested.md` | none - clean at `--error-on=info` |
| `valid/grandfathered-v0.md` | exactly `note.version-missing` (warning); nothing at error level |

### invalid/

| Fixture | Expected findings |
| --- | --- |
| `invalid/frontmatter-parse.md` | `frontmatter.parse` (error) - no other rule can evaluate unparseable front matter |
| `invalid/missing-title.md` | `title.required` (error) |
| `invalid/missing-permalink.md` | `permalink.required` (error) |
| `invalid/duplicate-permalink-a.md` | `permalink.duplicate` (error); also `folder.filename-divergence` (info), see note 1 |
| `invalid/duplicate-permalink-b.md` | `permalink.duplicate` (error); also `folder.filename-divergence` (info), see note 1 |
| `invalid/bad-permalink-shape.md` | `permalink.shape` (warning) |
| `invalid/missing-type.md` | `type.required` (error) |
| `invalid/modified-before-created.md` | `timestamps.order` (warning) |
| `invalid/dangling-link.md` | `link.dangling` (warning) |
| `invalid/future-version.md` | `version.unknown-future` (error) |
| `invalid/naming/filename-divergence.md` | `folder.filename-divergence` (info) |

### migrations/v0-to-v1/

| Fixture | Role |
| --- | --- |
| `migrations/v0-to-v1/before.md` | v0 input: `title`, `tags`, and engine-owned timestamps present; no `type`, no `permalink`, no `format_version` |
| `migrations/v0-to-v1/after.md` | byte-exact expected output of `brainbag migrate --to=1` on `migrations/v0-to-v1/before.md` |

## Notes for the suite author

1. **Duplicate-permalink pair.** Both files carry the same permalink, so both
   are flagged. Because the two filenames must differ while the shared permalink
   is identical, each file's stem (`duplicate-permalink-a`, `duplicate-permalink-b`)
   also diverges from the permalink beyond case/dash normalization, so the
   catalog's `folder.filename-divergence` (info) fires on both files as well.
   That second finding is inherent to the pair shape, not a fixture bug; the
   conformance suite should expect it.
2. **`note.version-missing` severity.** The spec's rule catalog grades this rule
   warning (v0), and this index follows the spec. Severity words used here are
   exactly `error`, `warning`, and `info`.
3. **Migration output shape.** `migrations/v0-to-v1/after.md` keeps every
   existing key in its original order and appends the three added keys in the
   schema-table order: `permalink`, `type`, `format_version`. The permalink is
   the kebab-case derivation of the title (`Field Notes from the Garden`
   becomes `field-notes-from-the-garden`); a collision-safe suffix (`-2`, `-3`,
   and so on) applies only when the derived permalink is already taken. Bodies
   are byte-identical, and the engine-owned `created`/`modified` values are
   untouched. Because the permalink derives from the title, the `after.md`
   filename stem (`after`) intentionally diverges from it - the normal
   post-migration shape; the migrations pair is migrate-test data and sits
   outside the lint-scope assertions above.
4. **Conventions.** ASCII only, LF line endings, kebab-case filenames, and a
   trailing newline on every file. `check_index.py` (stdlib only) asserts that
   this README covers every fixture file and that all eleven rule IDs appear:
   `frontmatter.parse`, `title.required`, `permalink.required`,
   `permalink.duplicate`, `permalink.shape`, `type.required`,
   `timestamps.order`, `link.dangling`, `note.version-missing`,
   `version.unknown-future`, `folder.filename-divergence`.
