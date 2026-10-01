#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

#
# Fails when a topic folder has no owning line in .github/CODEOWNERS, or when
# the /topics/** catch-all is missing. Runs in this space repo's own CI.
#
# Why: CODEOWNERS last matching line wins, and an unowned path silently needs
# NO code-owner review — a missing catch-all or topic line is a real ACL gap,
# not a style issue.

set -euo pipefail

say()  { printf '%s\n' "$1"; }
fail() { printf 'error: %s\n' "$1" >&2; exit 1; }

CODEOWNERS=".github/CODEOWNERS"

[ -f "$CODEOWNERS" ] || fail "$CODEOWNERS not found — it is the topic ACL; seed it from the template"

# Non-comment, non-blank lines are the effective policy.
effective_lines() { grep -Ev '^[[:space:]]*(#|$)' "$CODEOWNERS" || true; }

# 1. Catch-all: a line that matches everything under topics/ must exist.
if ! effective_lines | grep -Eq '^[[:space:]]*/topics/\*\*'; then
  fail "catch-all missing — add a '/topics/** @owner' line so nothing under topics/ is unowned"
fi

# 2. Per-topic ownership: every topics/<name>/ directory needs an owning line
#    that names it. The catch-all alone would put every topic on one owner,
#    which defeats topic scoping.
missing=0
while IFS= read -r dir; do
  topic=${dir#topics/}
  if ! effective_lines | grep -Eq "topics/${topic}(/|[[:space:]]|$)"; then
    say "UNOWNED: topics/${topic}/ — no CODEOWNERS line names it"
    missing=1
  fi
done < <(find topics -mindepth 1 -maxdepth 1 -type d 2>/dev/null | sort)

if [ "$missing" -ne 0 ]; then
  fail "unowned topic folders — add '/topics/<topic>/** @owner' lines to $CODEOWNERS"
fi

say "topic coverage OK: catch-all present, every topic folder owned"
