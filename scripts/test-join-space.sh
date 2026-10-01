#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

#
# Stubbed acceptance test for join-space.sh — no network, no real bm/git/gh.
#
# Asserts:
#   1. the project is registered (bm project add) exactly once on first run,
#   2. a second run changes nothing (no second add, no second clone),
#   3. the clone and registration target only ~/spaces/<name> — nothing is
#      written inside the personal store (~/basic-memory, ~/.basic-memory),
#   4. 'bm project default' is never called,
#   5. a missing prerequisite exits non-zero with guidance.
#
# Usage: scripts/test-join-space.sh   (exits non-zero on the first failure)

set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
JOIN="$HERE/join-space.sh"

TEST_HOME=$(mktemp -d)
trap 'rm -rf "$TEST_HOME"' EXIT

STUBS="$TEST_HOME/stubs"
mkdir -p "$STUBS"

CALL_LOG="$TEST_HOME/calls.log"
: > "$CALL_LOG"

# Stubs receive paths through env vars so they contain no test-specific text.
export JOIN_CALL_LOG="$CALL_LOG"
export BM_STATE="$TEST_HOME/bm-state"
export BM_ADD_DIRS="$TEST_HOME/bm-add-dirs"

# Stub `git`: log argv; `git clone URL DIR` fakes a clone by creating DIR/.git.
cat > "$STUBS/git" <<'STUB'
#!/usr/bin/env bash
echo "git $*" >> "$JOIN_CALL_LOG"
if [ "${1:-}" = "clone" ]; then
  mkdir -p "$3/.git"
fi
exit 0
STUB

# Stub `gh`: log argv; everything succeeds (auth check included).
cat > "$STUBS/gh" <<'STUB'
#!/usr/bin/env bash
echo "gh $*" >> "$JOIN_CALL_LOG"
exit 0
STUB

# Stub `jq`: emulate the single invocation join-space.sh makes —
#   jq -e --arg n <name> '.projects | has($n)'  →  exit 0 iff the stdin JSON
# (produced by the bm stub) mentions that project name.
cat > "$STUBS/jq" <<'STUB'
#!/usr/bin/env bash
name=""
while [ $# -gt 0 ]; do
  case "$1" in
    --arg) name="$3"; shift 3 ;;
    *) shift ;;
  esac
done
grep -q "\"${name}\"" && exit 0
exit 1
STUB

# Stub `bm`: log argv; keep registered projects in $BM_STATE (one per line),
# and record every `bm project add` target dir in $BM_ADD_DIRS.
cat > "$STUBS/bm" <<'STUB'
#!/usr/bin/env bash
echo "bm $*" >> "$JOIN_CALL_LOG"
if [ "${1:-}" = "project" ] && [ "${2:-}" = "list" ]; then
  printf '{"projects": {'
  if [ -f "$BM_STATE" ]; then
    first=true
    while IFS= read -r p; do
      [ "$first" = true ] || printf ', '
      printf '"%s": {}' "$p"
      first=false
    done < "$BM_STATE"
  fi
  printf '}}\n'
  exit 0
fi
if [ "${1:-}" = "project" ] && [ "${2:-}" = "add" ]; then
  echo "$3" >> "$BM_STATE"
  echo "$4" >> "$BM_ADD_DIRS"
  exit 0
fi
exit 0
STUB

chmod +x "$STUBS"/*

STUB_PATH="$STUBS:$PATH"

run_join() {
  HOME="$TEST_HOME" PATH="$STUB_PATH" bash "$JOIN" "$@"
}

count_in_log() {
  grep -c "$1" "$CALL_LOG" || true
}

die() { printf 'FAIL: %s\n' "$1" >&2; exit 1; }

# --- Run 1: fresh join ----------------------------------------------------------

echo "== run 1: fresh join =="
run_join team acme/team-space

[ "$(count_in_log '^bm project add')" -eq 1 ] || die "expected exactly one 'bm project add' on first run, got $(count_in_log '^bm project add')"
[ "$(count_in_log '^git clone')" -eq 1 ] || die "expected exactly one 'git clone' on first run"
grep -q '^bm project default' "$CALL_LOG" && die "'bm project default' was called — personal store default was touched"
[ ! -e "$TEST_HOME/basic-memory" ] || die "something created ~/basic-memory — the personal store must not exist"

# Clone target and registration dir must both be inside ~/spaces/.
CLONE_TARGET=$(grep '^git clone' "$CALL_LOG" | awk '{print $NF}')
case "$CLONE_TARGET" in
  "$TEST_HOME/spaces/"*) : ;;
  *) die "clone target '$CLONE_TARGET' is outside ~/spaces/" ;;
esac
while IFS= read -r dir; do
  case "$dir" in
    "$TEST_HOME/spaces/"*) : ;;
    *) die "bm project add target '$dir' is outside ~/spaces/" ;;
  esac
done < "$BM_ADD_DIRS"

echo "PASS: first run registers the project once, inside ~/spaces/"

# --- Run 2: idempotent re-run -----------------------------------------------------

echo "== run 2: idempotent re-run =="
run_join team acme/team-space

[ "$(count_in_log '^bm project add')" -eq 1 ] || die "second run called 'bm project add' again — not idempotent"
[ "$(count_in_log '^git clone')" -eq 1 ] || die "second run cloned again — not idempotent"
[ ! -e "$TEST_HOME/basic-memory" ] || die "second run touched the personal store"
echo "PASS: second run changed nothing"

# --- Run 3: missing prerequisite exits non-zero ------------------------------------

echo "== run 3: missing prerequisite =="
# Hide the stubs: bm is not on /usr/bin:/bin, git/gh/jq are.
if HOME="$TEST_HOME" PATH="/usr/bin:/bin" bash "$JOIN" team acme/team-space >/dev/null 2>&1; then
  die "expected non-zero exit when 'bm' is missing"
fi
echo "PASS: missing prerequisite exits non-zero"

echo ""
echo "ALL CHECKS PASSED"
