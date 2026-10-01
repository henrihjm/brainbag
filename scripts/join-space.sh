#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

#
# Join a team memory space: clone the shared repo next to your personal store
# and register it as a second basic-memory project.
#
# Usage: scripts/join-space.sh <space-name> <owner/repo-or-git-url>
#
# Idempotent, like install.sh: every step checks before acting, so re-running
# is a no-op. Your personal store stays the default project — this script
# never calls 'bm project default'.

set -euo pipefail

step() { printf '\n==> %s\n' "$1"; }
say()  { printf '    %s\n' "$1"; }
fail() { printf 'error: %s\n' "$1" >&2; exit 1; }

[ $# -eq 2 ] || fail "usage: $0 <space-name> <owner/repo-or-git-url>"
SPACE_NAME=$1
SPACE_REPO=$2

# The name becomes a folder name under ~/spaces — lock it to a safe charset.
# Rejecting '..' and '/' here is what guarantees the clone cannot escape
# ~/spaces (and land inside the personal store) below.
if [[ ! "$SPACE_NAME" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || [ "$SPACE_NAME" = ".." ]; then
  fail "invalid space name '$SPACE_NAME' — use letters, digits, dots, dashes (not '..', no '/')"
fi

# Normalize owner/repo to a clone URL; leave full URLs alone.
case "$SPACE_REPO" in
  https://*|git@*) SPACE_URL="$SPACE_REPO" ;;
  */*)             SPACE_URL="https://github.com/${SPACE_REPO}.git" ;;
  *)               fail "'$SPACE_REPO' doesn't look like owner/repo or a git URL" ;;
esac

# --- [1/4] Prerequisites ------------------------------------------------------

step "[1/4] Checking prerequisites"
for cmd in git gh bm jq; do
  if command -v "$cmd" >/dev/null 2>&1; then
    say "Found: $cmd"
  else
    fail "'$cmd' is required but not installed. bm comes with the kit's install.sh; jq with your package manager. Install it, then re-run."
  fi
done

# Private space repos clone over gh's git credential helper, so gh must be
# logged in. A public space works without it — warn, don't block.
if ! gh auth status >/dev/null 2>&1; then
  say "gh is not authenticated — cloning a PRIVATE space will fail. Public spaces are fine. Fix with: gh auth login"
fi

# --- [2/4] Clone or reuse -------------------------------------------------------

step "[2/4] Cloning (or reusing) the space repo"
SPACE_DIR="$HOME/spaces/$SPACE_NAME"

# The clone must live outside the personal store: a folder inside
# ~/basic-memory is not a separate project — graph, index, and permalinks
# would mingle with your personal notes. ~/spaces/<name> is outside by
# construction (the name check above rules out '..' and '/').
if [ -d "$SPACE_DIR/.git" ]; then
  say "Space repo already cloned — reusing $SPACE_DIR"
elif [ -e "$SPACE_DIR" ]; then
  fail "$SPACE_DIR exists but is not a git clone — move it away or remove it, then re-run"
else
  git clone "$SPACE_URL" "$SPACE_DIR"
  say "Cloned into $SPACE_DIR"
fi

# --- [3/4] Register the basic-memory project ------------------------------------

step "[3/4] Registering the basic-memory project"
if bm project list --json | jq -e --arg n "$SPACE_NAME" '.projects | has($n)' >/dev/null; then
  say "project '$SPACE_NAME' already registered — skipping"
else
  bm project add "$SPACE_NAME" "$SPACE_DIR"
  say "Registered. Note: your personal store remains the DEFAULT project —"
  say "this flow never calls 'bm project default'."
fi

# --- [4/4] Client wiring — copy-paste --------------------------------------------

step "[4/4] Client wiring — copy-paste"
cat <<EOF

    No new config is needed for clients already wired to basic-memory: address
    the space with the tools' 'project' parameter (project: $SPACE_NAME), or
    search across all stores with all_projects.

    Optional — a locked MCP server entry, for clients that want the team store
    as its own brain (Claude Desktop, Cursor, VS Code):

      {
        "mcpServers": {
          "basic-memory-$SPACE_NAME": {
            "command": "uvx",
            "args": ["--prerelease=allow", "basic-memory", "mcp", "--project", "$SPACE_NAME"]
          }
        }
      }

    Claude Code:
      claude mcp add basic-memory-$SPACE_NAME -- uvx --prerelease=allow basic-memory mcp --project $SPACE_NAME

Setup complete. The space lives in $SPACE_DIR — changes reach the team only
as commit -> push branch -> pull request; never push directly to main. Topic
owners review changes (see the space's CODEOWNERS and the kit's TRUST-MODEL.md).
EOF
