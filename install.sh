#!/usr/bin/env bash
#
# brainbag — portable knowledge layer installer.
#
# Bootstraps the basic-memory knowledge store (plain Markdown in
# ~/basic-memory) at the tested version, installs the brainbag CLI, wires the
# store into Claude Code over MCP, and prints copy-paste pointers for the
# remaining clients. Full templates live in configs/; conventions in
# AGENTS.md; operating manual in README.md.
#
# Division of labor: this script bootstraps — brainbag owns versions from the
# first run on (`brainbag upgrade` to update, `brainbag rollback` to undo).
#
# Idempotent: every step checks before acting, so re-running is a no-op.
# Scope: macOS/Linux. Windows is a documented limitation (see README).

set -euo pipefail

# The basic-memory version brainbag holds the store at: the release the MCP
# handshake was validated against. Keep in sync with internal/wiring (the Go
# constant uses the same literal) — `brainbag upgrade` rewrites managed wiring
# whenever the pin moves; this script only bootstraps it.
BASIC_MEMORY_VERSION="0.23.2"

# --prerelease=allow is required on EVERY uv/uvx command that touches
# basic-memory: it depends on a FastMCP 4 pre-release, and without the flag
# dependency resolution fails. The --from pin is what makes the version real
# for every client — uvx resolves exactly this version at launch (the argv
# internal/wiring.ServerCommand builds).
MCP_SERVER_CMD=(uvx --from "basic-memory==$BASIC_MEMORY_VERSION" --prerelease=allow basic-memory mcp)

step() { printf '\n==> %s\n' "$1"; }
say()  { printf '    %s\n' "$1"; }

# sha256 over the given files, portable across the installer's platforms:
# GNU coreutils on Linux, the Perl shasum on macOS.
sha256_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$@"
  else
    shasum -a 256 "$@"
  fi
}

# install_brainbag fetches the latest release tarball for this platform from
# GitHub Releases, verifies its sha256 against the release's checksums.txt,
# and installs the binary to ~/.local/bin. Bootstrapping only: re-runs skip
# when a brainbag is already on PATH — updates belong to `brainbag upgrade`.
install_brainbag() {
  local os arch tag asset url tmp expected actual
  case "$(uname -s)" in
    Darwin) os=darwin ;;
    Linux)  os=linux ;;
    *) say "Unsupported OS ($(uname -s)) — skipping brainbag install"; return 0 ;;
  esac
  case "$(uname -m)" in
    x86_64)        arch=amd64 ;;
    arm64|aarch64) arch=arm64 ;;
    *) say "Unsupported architecture ($(uname -m)) — skipping brainbag install"; return 0 ;;
  esac
  if ! command -v sha256sum >/dev/null 2>&1 && ! command -v shasum >/dev/null 2>&1; then
    say "No sha256 tool found — skipping brainbag install (refusing to install unverified)"
    return 0
  fi

  # Resolve the latest release tag from the releases/latest redirect — no API
  # call, no jq dependency. With no releases yet, GitHub redirects to the
  # releases index (no /tag/ segment): the graceful-skip case, because
  # bootstrap may run before the first git tag.
  if ! url=$(curl -fsSL -o /dev/null -w '%{url_effective}' \
        https://github.com/henrihjm/brainbag/releases/latest); then
    say "Could not reach GitHub Releases — skipping brainbag install"
    return 0
  fi
  case "$url" in
    */tag/*) tag=${url##*/tag/} ;;
    *) say "No brainbag release published yet — skipping (install.sh will pick it up on re-run after the first tag)"
       return 0 ;;
  esac

  asset="brainbag_${tag#v}_${os}_${arch}.tar.gz"
  tmp=$(mktemp -d)
  curl -fsSL -o "$tmp/$asset" "https://github.com/henrihjm/brainbag/releases/download/$tag/$asset"
  curl -fsSL -o "$tmp/checksums.txt" "https://github.com/henrihjm/brainbag/releases/download/$tag/checksums.txt"

  # checksums.txt lines are "<sha256>  <name>" (sha256sum -c format).
  expected=$(awk -v f="$asset" '$2 == f || $2 == "*" f { print $1; exit }' "$tmp/checksums.txt")
  if [ -z "$expected" ]; then
    echo "error: $asset is not listed in the release checksums.txt" >&2
    rm -rf "$tmp"
    return 1
  fi
  actual=$(sha256_file "$tmp/$asset" | awk '{ print $1 }')
  if [ "$actual" != "$expected" ]; then
    echo "error: sha256 mismatch for $asset (expected $expected, got $actual)" >&2
    rm -rf "$tmp"
    return 1
  fi

  tar -xzf "$tmp/$asset" -C "$tmp"
  mkdir -p "$HOME/.local/bin"
  install -m 0755 "$tmp/brainbag" "$HOME/.local/bin/brainbag"
  rm -rf "$tmp"
  say "Installed brainbag $tag: $HOME/.local/bin/brainbag"
}

# --- [1/5] uv ---------------------------------------------------------------

step "[1/7] Checking for uv"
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

step "[2/7] Installing basic-memory $BASIC_MEMORY_VERSION (uv tool, pinned)"
if uv tool list 2>/dev/null | grep -q '^basic-memory'; then
  say "Already installed — skipping (versions are owned by brainbag: run 'brainbag upgrade' to change)"
else
  uv tool install "basic-memory==$BASIC_MEMORY_VERSION" --prerelease=allow
  say "Installed: $HOME/.local/bin/basic-memory"
fi

# --- [3/7] brainbag binary ----------------------------------------------------

step "[3/7] Installing the brainbag CLI"
if command -v brainbag >/dev/null 2>&1; then
  say "Already installed — skipping; updates are owned by brainbag from here on:"
  say "  brainbag upgrade"
else
  install_brainbag
fi

# --- [4/7] Claude Code --------------------------------------------------------

step "[4/7] Wiring Claude Code (MCP stdio)"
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

# --- [5/7] Remaining clients --------------------------------------------------

step "[5/7] Remaining clients — copy-paste wiring"
cat <<'EOF'
    Ready-to-paste templates live in configs/ in this repo (each file's header
    says where it lands on disk):

      Claude Desktop  ->  claude_desktop_config.json
      Cursor          ->  .cursor/mcp.json (project) or ~/.cursor/mcp.json (global)
      Codex CLI       ->  ~/.codex/config.toml
      VS Code         ->  mcp.json (the "servers" key)
      ChatGPT         ->  Custom GPT action — cloud path recommended; fully
                          local needs a publicly reachable endpoint (tunnel)

    Every template starts the same pinned server:
      uvx --from basic-memory==0.23.2 --prerelease=allow basic-memory mcp
EOF

# --- [6/7] Starter note -------------------------------------------------------

step "[6/7] Seed your first note"
cat <<'EOF'
    The store is plain Markdown in ~/basic-memory — read, edit, and git-sync it
    like any notes folder. Seed it so your tools have something to recall:

      mkdir -p ~/basic-memory
      $EDITOR ~/basic-memory/about-me.md

    A few lines is enough: who you are, current projects, preferences.
    Then open Claude Code and ask: "what do you know about me?"

Setup complete. Newly installed commands live in ~/.local/bin — make sure it
is on your PATH (re-open your shell if unsure). From here on, versions are
owned by brainbag: 'brainbag upgrade' to update, 'brainbag rollback' to undo.
EOF

# --- [7/7] Team space (optional) -------------------------------------------------
# Pointer only: the installer itself stays personal-scoped.

step "[7/7] Team space (optional)"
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
