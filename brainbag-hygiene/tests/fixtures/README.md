Committed fixture stores for the hygiene engine tests. Never a live store —
tests run against these only.

- `wellformed/` — three fully-formed notes with complete frontmatter,
  observation lines, and cross-links (permalink-form and title-form).
- `malformed/` — unparseable notes (broken YAML, non-mapping frontmatter,
  unclosed fence) plus one valid note; every scan must collect the errors
  and keep going.
- `lenient-dates/` — the `updated` deprecated alias (alone and alongside
  `modified`), a note with no dates, and a plain note with no frontmatter.
- `duplicates/` — one near-identical pair (`api-rate-limits` /
  `rate-limit-policy`), a deliberately different pair (`deploy-runbook` /
  `tea-brewing`), and two rate-limit near-copies excluded from the
  candidate pool (`type: report` and `status: archived`).
