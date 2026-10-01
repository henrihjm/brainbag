#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

#
# Acceptance tests for `brainbag demo` — the spec's Verification table as
# runnable POSIX-style asserts. No test framework, no new dependencies:
# coreutils + bash only. Run: bash tests/test-demo.sh
#
# Covers: corpus invariants (frontmatter fields, unique kebab-case permalinks,
# minimum counts, every wikilink resolves, index completeness), byte-identical
# double seeding, real-store quarantine under a temp HOME, the non-empty
# destination overwrite guard, explicit --dest, and the CLI surface
# (help/version/usage-error exit codes).

set -u
export LC_ALL=C

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
launcher="$repo_root/bin/brainbag"
corpus="$repo_root/demo/corpus"

pass=0
fail=0
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT

ok() { pass=$((pass + 1)); printf 'ok   %s\n' "$1"; }
bad() { fail=$((fail + 1)); printf 'FAIL %s\n' "$1"; }

assert_eq() { # label expected actual
  if [ "$2" = "$3" ]; then
    ok "$1"
  else
    bad "$1 (expected: $2, got: $3)"
  fi
}

assert_ge() { # label min actual
  if [ "$3" -ge "$2" ]; then
    ok "$1"
  else
    bad "$1 (wanted >=$2, got $3)"
  fi
}

assert_file() { # label path
  if [ -f "$2" ]; then
    ok "$1"
  else
    bad "$1 ($2 missing)"
  fi
}

assert_rc() { # label expected_rc actual_rc
  if [ "$2" -eq "$3" ]; then
    ok "$1"
  else
    bad "$1 (wanted exit $2, got $3)"
  fi
}

assert_contains() { # label haystack needle
  if printf '%s\n' "$2" | grep -qF -- "$3"; then
    ok "$1"
  else
    bad "$1 (output missing: $3)"
  fi
}

# Print the YAML frontmatter block of a note (between the first two '---').
frontmatter() {
  awk 'NR==1 && $0=="---" {infm=1; next} infm && $0=="---" {exit} infm {print}' "$1"
}

check_field() { # field regex — every corpus note must match
  local field="$1" regex="$2" bad_notes="" note fm
  for note in "$corpus"/*.md; do
    fm="$(frontmatter "$note")"
    printf '%s\n' "$fm" | grep -Eq "$regex" || bad_notes="$bad_notes $(basename "$note")"
  done
  if [ -z "$bad_notes" ]; then
    ok "every note has a valid '$field'"
  else
    bad "invalid or missing '$field' in:$bad_notes"
  fi
}

count_type() {
  grep -l -- "^type: $1$" "$corpus"/*.md | wc -l
}

echo "== corpus invariants =="

check_field title '^title: .+'
check_field type '^type: (project|person|decision|digest|about)$'
check_field tags '^tags: \[[^]]+\]'
check_field permalink '^permalink: [a-z0-9]+(-[a-z0-9]+)*$'
check_field created '^created: 2026-[0-9][0-9]-[0-9][0-9]$'
check_field modified '^modified: 2026-[0-9][0-9]-[0-9][0-9]$'

grep -h '^permalink: ' "$corpus"/*.md | sed 's/^permalink: *//' | sort -u > "$tmp/permalinks.txt"
duplicates="$(sort "$tmp/permalinks.txt" | uniq -d)"
assert_eq "permalinks are unique" "" "$duplicates"

assert_ge "at least 3 project notes" 3 "$(count_type project)"
assert_ge "at least 4 person notes" 4 "$(count_type person)"
assert_ge "at least 6 decision notes" 6 "$(count_type decision)"
assert_ge "at least 3 digest notes" 3 "$(count_type digest)"
assert_ge "at least 2 about/index notes" 2 "$(count_type about)"

# Every [[wikilink]] must name an existing permalink — the graph compounds or
# the build fails.
grep -ho '\[\[[^]]*\]\]' "$corpus"/*.md | sed -e 's/^\[\[//' -e 's/\]\]$//' | sort -u > "$tmp/links.txt"
dangling="$(comm -23 "$tmp/links.txt" "$tmp/permalinks.txt")"
assert_eq "every wikilink resolves to a permalink" "" "$dangling"

# The index note is a MOC: it must link every other note in the store.
missing_links=""
while IFS= read -r p; do
  [ "$p" = "index" ] && continue
  grep -qF -- "[[$p]]" "$corpus/index.md" || missing_links="$missing_links $p"
done < "$tmp/permalinks.txt"
assert_eq "index links every other note" "" "$missing_links"

echo "== determinism =="

h1="$tmp/h1"
h2="$tmp/h2"
mkdir -p "$h1" "$h2"

HOME="$h1" "$launcher" demo >/dev/null 2>&1
assert_rc "first seed exits 0" 0 $?
HOME="$h2" "$launcher" demo >/dev/null 2>&1
assert_rc "second seed exits 0" 0 $?

if diff -r "$h1/basic-memory-demo" "$h2/basic-memory-demo" >/dev/null 2>&1; then
  ok "two seeds are byte-identical (diff -r)"
else
  bad "two seeds are byte-identical (diff -r showed differences)"
fi

(cd "$h1/basic-memory-demo" && sha256sum -- *.md | sort) > "$tmp/sums1"
(cd "$h2/basic-memory-demo" && sha256sum -- *.md | sort) > "$tmp/sums2"
if diff "$tmp/sums1" "$tmp/sums2" >/dev/null 2>&1; then
  ok "per-file sha256 sums match across seeds"
else
  bad "per-file sha256 sums match across seeds"
fi

if diff -r "$corpus" "$h1/basic-memory-demo" >/dev/null 2>&1; then
  ok "seed is a verbatim copy of the corpus"
else
  bad "seed is a verbatim copy of the corpus"
fi

echo "== quarantine: the real store is never touched =="

h3="$tmp/h3"
mkdir -p "$h3/basic-memory"
printf 'sentinel\n' > "$h3/basic-memory/keep-me.md"
before_sums="$(cd "$h3/basic-memory" && sha256sum -- *.md)"

HOME="$h3" "$launcher" demo >/dev/null 2>&1
assert_rc "seed with temp HOME exits 0" 0 $?
assert_file "demo store created under temp HOME" "$h3/basic-memory-demo/about-me.md"
after_sums="$(cd "$h3/basic-memory" && sha256sum -- *.md)"
assert_eq "sentinel in ~/basic-memory byte-unchanged" "$before_sums" "$after_sums"
assert_eq "no files added to the real store" "keep-me.md" "$(ls -A "$h3/basic-memory")"

h4="$tmp/h4"
mkdir -p "$h4"
HOME="$h4" "$launcher" demo >/dev/null 2>&1
assert_rc "fresh-HOME seed exits 0" 0 $?
if [ ! -e "$h4/basic-memory" ]; then
  ok "default seed never creates ~/basic-memory"
else
  bad "default seed never creates ~/basic-memory (it exists)"
fi

echo "== overwrite guard =="

h5="$tmp/h5"
dest="$h5/basic-memory-demo"
mkdir -p "$dest"
printf 'junk\n' > "$dest/junk.md"

HOME="$h5" "$launcher" demo >/dev/null 2>&1
assert_rc "non-empty destination without --force exits 2" 2 $?
assert_eq "destination unchanged after refusal" "junk.md" "$(ls -A "$dest")"

HOME="$h5" "$launcher" demo --force >/dev/null 2>&1
assert_rc "--force reseed exits 0" 0 $?
if [ ! -e "$dest/junk.md" ]; then
  ok "--force removes the pre-existing file"
else
  bad "--force removes the pre-existing file (junk.md survived)"
fi
if diff -r "$dest" "$h1/basic-memory-demo" >/dev/null 2>&1; then
  ok "forced seed matches a fresh seed exactly"
else
  bad "forced seed matches a fresh seed exactly"
fi

echo "== explicit --dest =="

h6="$tmp/h6"
mkdir -p "$h6"
HOME="$h6" "$launcher" demo --dest "$h6/nested/deeper/store" >/dev/null 2>&1
assert_rc "explicit --dest exits 0" 0 $?
assert_file "explicit --dest seeds a nested path" "$h6/nested/deeper/store/index.md"

echo "== CLI surface =="

out="$("$launcher")"
assert_rc "no arguments prints help (exit 0)" 0 $?
assert_contains "top-level help names commands" "$out" "Commands:"

"$launcher" help >/dev/null 2>&1
assert_rc "'brainbag help' exits 0" 0 $?
"$launcher" --help >/dev/null 2>&1
assert_rc "'brainbag --help' exits 0" 0 $?
"$launcher" -h >/dev/null 2>&1
assert_rc "'brainbag -h' exits 0" 0 $?

version_out="$("$launcher" version)"
assert_rc "'brainbag version' exits 0" 0 $?
if printf '%s\n' "$version_out" | grep -Eq '^brainbag [0-9]+\.[0-9]+\.[0-9]+$'; then
  ok "'brainbag version' prints semver"
else
  bad "'brainbag version' prints semver (got: $version_out)"
fi

"$launcher" demo --help >/dev/null 2>&1
assert_rc "'brainbag demo --help' exits 0" 0 $?

"$launcher" demo --nope >/dev/null 2>&1
assert_rc "unknown demo option exits 1" 1 $?
"$launcher" bogus >/dev/null 2>&1
assert_rc "unknown command exits 1" 1 $?
HOME="$h6" "$launcher" demo --dest >/dev/null 2>&1
assert_rc "'--dest' without a value exits 1" 1 $?

printf '\n%s passed, %s failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
