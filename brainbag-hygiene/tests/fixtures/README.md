Committed fixture stores for the hygiene engine tests. Never a live store —
tests run against these only.

- `wellformed/` — three fully-formed notes with complete frontmatter,
  observation lines, and cross-links (permalink-form and title-form).
- `malformed/` — unparseable notes (broken YAML, non-mapping frontmatter,
  unclosed fence) plus one valid note; every scan must collect the errors
  and keep going.
- `lenient-dates/` — the `updated` deprecated alias (alone and alongside
  `modified`), a note with no dates, and a plain note with no frontmatter.
- `pools/` — one active note alongside archived, merged, and `type: report`
  notes; scoring pools must keep only the active one.
