#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

# License compliance gate: every in-scope source file carries the two-line
# SPDX/copyright header, LICENSE exists, and every manifest declares
# Apache-2.0. Collection is repo-wide by pattern; missing directories are
# tolerated so a surface that does not exist yet is covered the moment it
# lands. Go modules (go.mod) and SwiftPM (Package.swift) support no license
# field — the repo LICENSE is their conveyance
# (docs/decisions/0001-license-strategy.md).
set -u

cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)" || exit 1

# --- collect in-scope source files -----------------------------------------
# TS family: ts/tsx/mjs under source trees, plus root-level config sources.
ts_files="$(find src apps server -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.mjs' \) -not -path '*/node_modules/*' 2>/dev/null
find extensions brainbag-mcp -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.mjs' -o -name '*.js' \) -not -path '*/node_modules/*' 2>/dev/null
find local-api site -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.mjs' -o -name '*.js' \) -not -path '*/node_modules/*' 2>/dev/null
find . -maxdepth 1 -type f \( -name '*.ts' -o -name '*.mjs' -o -name '*.js' \) 2>/dev/null)"
# Rust: both crates, including build.rs and integration tests.
rs_files="$(find src-tauri cli crates -type f -name '*.rs' 2>/dev/null)"
# Go.
go_files="$(find cmd internal -type f -name '*.go' 2>/dev/null)"
# Python.
py_files="$(find scripts tests store-format bench brainbag-hygiene -type f -name '*.py' 2>/dev/null)"
# Shell: extensionless launcher plus every .sh outside lockfile/doc trees.
sh_files="$(find scripts space tests -type f -name '*.sh' 2>/dev/null
printf '%s\n' install.sh bin/brainbag 2>/dev/null)"
# Swift: the package's sources and tests; Package.swift itself is a generated
# toolchain manifest and stays out (same rule as icons and lockfiles).
sw_files="$(find Packages -type f -name '*.swift' -not -name 'Package.swift' 2>/dev/null)"

all_files="$ts_files
$rs_files
$go_files
$py_files
$sh_files
$sw_files"

# --- every in-scope file carries the SPDX header -----------------------------
count=0
missing=""
while IFS= read -r f; do
  [ -f "$f" ] || continue
  count=$((count + 1))
  grep -q 'SPDX-License-Identifier: Apache-2.0' "$f" 2>/dev/null || missing="${missing}  ${f}\n"
done <<EOF
$all_files
EOF

if [ -n "$missing" ]; then
  printf 'license gate: FAIL — missing SPDX header:\n%b' "$missing" >&2
  exit 1
fi

# --- LICENSE present ---------------------------------------------------------
[ -f LICENSE ] || { echo "license gate: FAIL — LICENSE missing" >&2; exit 1; }

# --- manifest license fields -------------------------------------------------
# JSON manifests that exist must declare Apache-2.0.
for m in package.json apps/web/package.json apps/admin/package.json server/package.json \
  brainbag-mcp/package.json extensions/raycast/package.json \
  extensions/alfred/package.json apps/importer-cli/package.json \
  site/package.json local-api/package.json; do
  [ -f "$m" ] || continue
  got="$(jq -r '.license // ""' "$m" 2>/dev/null)"
  [ "$got" = "Apache-2.0" ] || {
    echo "license gate: FAIL — $m license field is '${got:-absent}', want Apache-2.0" >&2
    exit 1
  }
done
# Cargo manifests that exist must declare Apache-2.0. (go.mod carries no
# license field; the repo LICENSE is the conveyance for the Go module.)
for c in src-tauri/Cargo.toml cli/Cargo.toml crates/brief-engine/Cargo.toml; do
  [ -f "$c" ] || continue
  grep -q '^license = "Apache-2.0"' "$c" || {
    echo "license gate: FAIL — $c missing 'license = \"Apache-2.0\"'" >&2
    exit 1
  }
done
# PEP 621 pyprojects that exist must declare the license table.
for p in bench/pyproject.toml brainbag-hygiene/pyproject.toml; do
  [ -f "$p" ] || continue
  grep -q '^license = { text = "Apache-2.0" }' "$p" || {
    echo "license gate: FAIL — $p missing license = { text = \"Apache-2.0\" }" >&2
    exit 1
  }
done

echo "license gate: OK ($count source files checked)"
