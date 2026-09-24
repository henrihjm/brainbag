#!/usr/bin/env bash
# License compliance gate.
#
# Fails (non-zero) listing any in-scope source file that is missing the
# two-line SPDX/copyright header, if LICENSE is absent, or if any manifest
# does not declare Apache-2.0. Scope mirrors the decision record
# (docs/decisions/0001-license-strategy.md): src/**/*.{ts,tsx},
# src-tauri/src/**/*.rs, web/**/*.{ts,tsx}, server/**/*.{ts,tsx},
# scripts/*.py, install.sh. Directory globs are repo-wide by pattern, so a
# surface that does not exist yet (web/, server/) is covered the moment it
# lands.
set -euo pipefail

cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)"

failures=0

# 1. LICENSE present at the repo root.
if [[ ! -f LICENSE ]]; then
  echo "FAIL: LICENSE not found at repo root"
  failures=$((failures + 1))
fi

# 2. Collect in-scope files. Missing directories are fine: find reports them
#    on stderr (suppressed) and keeps walking the rest.
mapfile -d '' files < <(
  {
    # `|| true`: a missing directory makes find exit non-zero, which under
    # set -e would silently truncate the remaining categories.
    find src web server -type f \( -name '*.ts' -o -name '*.tsx' \) -print0 2>/dev/null || true
    find src-tauri/src -type f -name '*.rs' -print0 2>/dev/null || true
    find scripts -maxdepth 1 -type f -name '*.py' -print0 2>/dev/null || true
    printf '%s\0' install.sh
  } | sort -z
)

# 3. Every in-scope file carries the SPDX identifier and the copyright line.
for f in "${files[@]}"; do
  if ! grep -q 'SPDX-License-Identifier: Apache-2.0' "$f" ||
    ! grep -q 'Copyright 2026 Henri Makivirta' "$f"; then
    echo "FAIL: missing SPDX/copyright header: $f"
    failures=$((failures + 1))
  fi
done

# 4. Manifest license fields.
for pkg in package.json web/package.json server/package.json; do
  [[ -f $pkg ]] || continue
  lic=$(jq -r '.license // empty' "$pkg")
  if [[ $lic != "Apache-2.0" ]]; then
    echo "FAIL: $pkg license field is '${lic:-missing}' (want Apache-2.0)"
    failures=$((failures + 1))
  fi
done

if ! grep -q '^license = "Apache-2.0"' src-tauri/Cargo.toml; then
  echo 'FAIL: src-tauri/Cargo.toml missing license = "Apache-2.0"'
  failures=$((failures + 1))
fi

if ((failures > 0)); then
  echo "license gate: ${failures} failure(s)"
  exit 1
fi
echo "license gate: OK (${#files[@]} source files checked)"
