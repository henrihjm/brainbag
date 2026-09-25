#!/usr/bin/env bash
#
# PT — portable knowledge layer installer.
#
# Sets up the basic-memory knowledge store (plain Markdown in ~/basic-memory),
# wires it into Claude Code over MCP, and prints copy-paste pointers for the
# remaining clients. Full templates live in configs/; conventions in AGENTS.md;
# operating manual in README.md.
#
# Idempotent: every step checks before acting, so re-running is a no-op.
# Scope: macOS/Linux. Windows is a documented limitation (see README).

set -euo pipefail

# --prerelease=allow is required on EVERY uv/uvx command that touches
# basic-memory: it depends on a FastMCP 4 pre-release, and without the flag
# dependency resolution fails.
MCP_SERVER_CMD=(uvx --prerelease=allow basic-memory mcp)

step() { printf '\n==> %s\n' "$1"; }
say()  { printf '    %s\n' "$1"; }

# --- [1/5] uv ---------------------------------------------------------------

step "[1/5] Checking for uv"
if command -v uv >/dev/null 2>&1; then
  say "Found: $(command -v uv)"
else
  say "Not found — running the official installer (https://astral.sh/uv)"
  curl -LsSf https://astral.sh/uv/install.sh | sh
  # Fresh installs land in ~/.local/bin; make them visible to this run (a new
  # shell gets the path from the profile the installer edits).
  export PATH="$HOME/.local/bin:$PATH"
  if ! command -v uv >/dev/null 2>&1; then
    echo "error: the uv installer finished but 'uv' is not on PATH" >&2
    exit 1
  fi
  say "Installed: $(command -v uv)"
fi

# --- [2/5] basic-memory -------------------------------------------------------

step "[2/5] Installing basic-memory (uv tool)"
if uv tool list 2>/dev/null | grep -q '^basic-memory'; then
  say "Already installed — skipping"
else
  uv tool install basic-memory --prerelease=allow
  say "Installed. Binary: $HOME/.local/bin/basic-memory"
fi

# --- [3/5] Claude Code --------------------------------------------------------

step "[3/5] Wiring Claude Code (MCP stdio)"
if command -v claude >/dev/null 2>&1; then
  # Idempotence check: 'claude mcp get <name>' exits non-zero when the server
  # is not registered yet.
  if claude mcp get basic-memory >/dev/null 2>&1; then
    say "basic-memory already registered — skipping"
  else
    claude mcp add basic-memory -- "${MCP_SERVER_CMD[@]}"
    say "Registered. Check with: claude mcp list"
  fi
else
  say "claude CLI not found — after installing Claude Code, paste:"
  say "  claude mcp add basic-memory -- ${MCP_SERVER_CMD[*]}"
fi

# --- [4/5] Remaining clients --------------------------------------------------

step "[4/5] Remaining clients — copy-paste wiring"
cat <<'EOF'
    Ready-to-paste templates live in configs/ in this repo (each file's header
    says where it lands on disk):

      Claude Desktop  ->  claude_desktop_config.json
      Cursor          ->  .cursor/mcp.json (project) or ~/.cursor/mcp.json (global)
      Codex CLI       ->  ~/.codex/config.toml
      VS Code         ->  mcp.json (the "servers" key)
      ChatGPT         ->  Custom GPT action — cloud path recommended; fully
                          local needs a publicly reachable endpoint (tunnel)

    Every template starts the same server:
      uvx --prerelease=allow basic-memory mcp
EOF

# --- [5/5] Starter notes -------------------------------------------------------

step "[5/5] Seeding the vault"
VAULT_DIR="$HOME/basic-memory"
KIT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SEED_NOTE="$KIT_DIR/seed/how-to-use-brainbag.md"
mkdir -p "$VAULT_DIR"
# The built-in manual: a note every connected tool can recall ("how do I use
# brainbag?") and the desktop app lists on first launch. Never overwritten —
# the vault is the user's, and they may have edited it.
if [ -f "$VAULT_DIR/how-to-use-brainbag.md" ]; then
  say "how-to-use-brainbag.md already present — leaving it untouched"
elif [ -f "$SEED_NOTE" ]; then
  cp "$SEED_NOTE" "$VAULT_DIR/how-to-use-brainbag.md"
  say "Wrote $VAULT_DIR/how-to-use-brainbag.md (the built-in manual)"
else
  say "seed/how-to-use-brainbag.md not found next to install.sh — skipping the manual"
fi
cat <<'EOF'
    The store is plain Markdown in ~/basic-memory — read, edit, and git-sync it
    like any notes folder. Add a note about yourself so your tools have
    something to recall:

      $EDITOR ~/basic-memory/about-me.md

    A few lines is enough: who you are, current projects, preferences.
    Then open Claude Code and ask: "what do you know about me?"
    Ask "how do I use brainbag?" and it answers from the seeded manual.

Setup complete. Newly installed commands live in ~/.local/bin — make sure it
is on your PATH (re-open your shell if unsure).
EOF
