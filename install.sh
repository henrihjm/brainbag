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

# --- [5/5] Starter note -------------------------------------------------------

step "[5/5] Seed your first note"
cat <<'EOF'
    The store is plain Markdown in ~/basic-memory — read, edit, and git-sync it
    like any notes folder. Seed it so your tools have something to recall:

      mkdir -p ~/basic-memory
      $EDITOR ~/basic-memory/about-me.md

    A few lines is enough: who you are, current projects, preferences.
    Then open Claude Code and ask: "what do you know about me?"

Setup complete. Newly installed commands live in ~/.local/bin — make sure it
is on your PATH (re-open your shell if unsure).
EOF

# --- [6/6] Team space (optional) -------------------------------------------------
# Numbering note: steps above stay "[n/5]" on purpose — this step is appended
# after the fact, and [1/5]-[5/5] are kept byte-identical so the diff is
# purely additive. Pointer only: the installer itself stays personal-scoped.

step "[6/6] Team space (optional)"
cat <<'EOF'
    Shared knowledge for a team lives in a "space" — a separate git repo with
    per-topic review gates, registered alongside your personal store as its
    own basic-memory project. Your personal store stays the default; nothing
    above touches it.

      Owner (one-time):    seed a repo from space/ in this kit, then run its
                           setup-protection.sh — see space/README.md
      Teammate (minutes):  scripts/join-space.sh <space-name> <owner/repo>

    Docs: README.md ("Team spaces") and TRUST-MODEL.md.
EOF

# --- [7/7] brainbag demo command ---------------------------------------------------
# Numbering note: like [6/6] above, this step is appended after the fact and the
# steps before it stay byte-identical so the diff is purely additive.

step "[7/7] brainbag demo command (optional example store)"
if [ -f bin/brainbag ]; then
  mkdir -p "$HOME/.local/bin" "$HOME/.local/share/brainbag"
  install -m 0755 bin/brainbag "$HOME/.local/bin/brainbag"
  if [ -d demo/corpus ] && [ -n "$(ls demo/corpus 2>/dev/null)" ]; then
    mkdir -p "$HOME/.local/share/brainbag/corpus"
    cp -R demo/corpus/. "$HOME/.local/share/brainbag/corpus/"
  fi
  say "Installed: brainbag"
  say "Try it:    brainbag demo   # seeds an example store in ~/basic-memory-demo"
else
  say "bin/brainbag not found in this checkout — skipping launcher install"
fi

# --- [8/8] brainbag init wizard ----------------------------------------------------
# Same additive pattern: appended after [7/7]. The wizard owns the installed
# `brainbag` entrypoint and delegates every other subcommand (demo, version)
# to the kit launcher, which this step also installs under
# ~/.local/share/brainbag/bin so `brainbag demo` keeps working after install.

step "[8/8] Installing the brainbag init wizard"
SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
SHARE_DIR="$HOME/.local/share/brainbag"
mkdir -p "$HOME/.local/bin" "$SHARE_DIR/bin"
if [ -f "$SCRIPT_DIR/brainbag" ]; then
  install -m 0755 "$SCRIPT_DIR/brainbag" "$HOME/.local/bin/brainbag"
  if [ -f "$SCRIPT_DIR/bin/brainbag" ]; then
    install -m 0755 "$SCRIPT_DIR/bin/brainbag" "$SHARE_DIR/bin/brainbag"
  fi
  printf '%s\n' "$SCRIPT_DIR" > "$SHARE_DIR/kit-dir"
  say "Installed: $HOME/.local/bin/brainbag"
  say "Next: run 'brainbag init' — pick clients, seed your memory, watch it recall."
  say "(Other subcommands — demo, version — delegate to the kit launcher.)"
else
  say "brainbag script not found next to install.sh — skipping (run it from the repo clone: ./brainbag init)"
fi
