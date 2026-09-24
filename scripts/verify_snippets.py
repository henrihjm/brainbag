#!/usr/bin/env python3
"""Verify configs/ snippets and README claims against the official basic-memory README.

Fetches the upstream README (raw GitHub) and checks two things per snippet:

1. The upstream README still shows the unpinned base snippet brainbag adapted
   from — if upstream changes shape, the check fails and the template must be
   re-adapted.
2. The local configs/ file contains exactly the adapted form: the upstream
   snippet with brainbag's version pin inserted at the front of the server
   args, mirroring internal/wiring.ServerCommand's argv
   (uvx --from basic-memory==<pinned> --prerelease=allow basic-memory mcp).

The templates are adapted from the official snippets, not verbatim copies;
this script keeps that adaptation honest as upstream drifts. It also checks a
few verbatim claims in README.md against the fetched text, and guards against
any managed wiring file regressing to the unpinned launch line.

Exit 0 = all clean; non-zero with a diff report otherwise.
"""
import re
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
README_URL = "https://raw.githubusercontent.com/basicmachines-co/basic-memory/main/README.md"
SEMANTIC_DOC_URL = "https://raw.githubusercontent.com/basicmachines-co/basic-memory/main/docs/semantic-search.md"

# The version brainbag holds basic-memory at: the release the MCP handshake
# was validated against (a build constant, initially 0.23.2). Keep in sync
# with install.sh's BASIC_MEMORY_VERSION and internal/wiring.ServerCommand —
# `brainbag upgrade` rewrites managed wiring whenever the pin moves.
BASIC_MEMORY_PIN = "0.23.2"

# The unpinned launch line no managed wiring may show anymore (spec
# verification row 8: "any template still showing the unpinned uvx line" is a
# failure).
UNPINNED_LAUNCH_LINE = "uvx --prerelease=allow basic-memory mcp"

# Managed wiring files: the unpinned launch line must not appear anywhere.
# The line-form files (install.sh, the configs index, Claude Code) must also
# carry the pinned launch line literally; the JSON/TOML templates express the
# same pin in split-line form, which the CHECKS loop verifies per snippet.
MANAGED_FILES = [
    "install.sh",
    "configs/README.md",
    "configs/claude-code.md",
    "configs/claude-desktop.md",
    "configs/cursor.md",
    "configs/codex.md",
    "configs/vscode.md",
]


def with_pin(snippet: str) -> str:
    """Insert brainbag's version pin at the front of the server args.

    Mirrors internal/wiring.ServerCommand across the three shapes the
    templates use: JSON ("args": [...]), TOML (args = [...]), and the bare
    `claude mcp add` command line.
    """
    pin_json = f'"args": ["--from", "basic-memory=={BASIC_MEMORY_PIN}", "--prerelease=allow"'
    pin_toml = f'args = ["--from", "basic-memory=={BASIC_MEMORY_PIN}", "--prerelease=allow"'
    pin_cmd = (
        "claude mcp add basic-memory -- uvx "
        f"--from basic-memory=={BASIC_MEMORY_PIN} --prerelease=allow"
    )
    return (
        snippet.replace('"args": ["--prerelease=allow"', pin_json)
        .replace("args = [\"--prerelease=allow\"", pin_toml)
        .replace("claude mcp add basic-memory -- uvx --prerelease=allow", pin_cmd)
    )


upstream = subprocess.run(
    ["curl", "-LsSf", README_URL], check=True, capture_output=True, text=True
).stdout
semantic_doc = subprocess.run(
    ["curl", "-LsSf", SEMANTIC_DOC_URL], check=True, capture_output=True, text=True
).stdout
Path("/tmp/bm-upstream-README.md").write_text(upstream)
Path("/tmp/bm-upstream-semantic-search.md").write_text(semantic_doc)

# All fenced blocks in the upstream README, stripped of fences and edge whitespace.
UPSTREAM_BLOCKS = [m.group(2).strip() for m in re.finditer(r"```(\w*)\n(.*?)```", upstream, re.S)]

# (file, description, upstream snippet) — the UNPINNED upstream text. The
# expected local form is derived from it with with_pin() so the template and
# the upstream shape it came from cannot drift apart silently.
CHECKS = [
    ("configs/claude-desktop.md", "Claude Desktop JSON",
     '{\n  "mcpServers": {\n    "basic-memory": {\n      "command": "uvx",\n      "args": ["--prerelease=allow", "basic-memory", "mcp"]\n    }\n  }\n}'),
    ("configs/claude-code.md", "claude mcp add command",
     "claude mcp add basic-memory -- uvx --prerelease=allow basic-memory mcp"),
    ("configs/claude-code.md", "Claude Code raw JSON",
     '{\n  "mcpServers": {\n    "basic-memory": {\n      "command": "uvx",\n      "args": ["--prerelease=allow", "basic-memory", "mcp"]\n    }\n  }\n}'),
    ("configs/cursor.md", "Cursor JSON",
     '{\n  "mcpServers": {\n    "basic-memory": {\n      "command": "uvx",\n      "args": ["--prerelease=allow", "basic-memory", "mcp"]\n    }\n  }\n}'),
    ("configs/codex.md", "Codex TOML",
     '[mcp_servers.basic-memory]\ncommand = "uvx"\nargs = ["--prerelease=allow", "basic-memory", "mcp"]'),
    ("configs/codex.md", "Codex TOML + approval",
     '[mcp_servers.basic-memory]\ncommand = "uvx"\nargs = ["--prerelease=allow", "basic-memory", "mcp"]\ndefault_tools_approval_mode = "approve"'),
    ("configs/vscode.md", "VS Code JSON",
     '{\n  "mcp": {\n    "servers": {\n      "basic-memory": {\n        "command": "uvx",\n        "args": ["--prerelease=allow", "basic-memory", "mcp"]\n      }\n    }\n  }\n}'),
]

failures = []
verified = 0
for rel, desc, upstream_snippet in CHECKS:
    upstream_snippet = upstream_snippet.strip()
    if not any(upstream_snippet == b or upstream_snippet in b for b in UPSTREAM_BLOCKS):
        failures.append(
            f"{rel} [{desc}]: upstream README no longer shows the base snippet — re-adapt the template"
        )
        continue
    local = (REPO / rel).read_text()
    pinned = with_pin(upstream_snippet)
    if pinned not in local:
        failures.append(
            f"{rel} [{desc}]: template does not contain the pinned form of the upstream snippet\n"
            f"  expected: {pinned}"
        )
        continue
    verified += 1

# Drift guard: every managed wiring file carries the pinned launch line and
# none still shows the unpinned one. install.sh builds the line from
# BASIC_MEMORY_VERSION, so its pinned form is constructed, not literal.
PINNED_LINE = f"uvx --from basic-memory=={BASIC_MEMORY_PIN} --prerelease=allow basic-memory mcp"
for rel in MANAGED_FILES:
    text = (REPO / rel).read_text()
    if UNPINNED_LAUNCH_LINE in text:
        failures.append(f"{rel}: still shows the unpinned launch line — managed wiring must pin the version")
    if rel in ("install.sh", "configs/README.md", "configs/claude-code.md"):
        if rel == "install.sh":
            pinned_here = 'uvx --from "basic-memory==$BASIC_MEMORY_VERSION" --prerelease=allow basic-memory mcp'
        else:
            pinned_here = PINNED_LINE
        if pinned_here not in text:
            failures.append(f"{rel}: pinned launch line missing (expected {pinned_here})")

# README.md claims tied to fetched upstream text; the semantic-search default
# sentence lives in docs/semantic-search.md, not the README.
readme = (REPO / "README.md").read_text()
CLAIMS = [
    ("reranking env vars",
     "export BASIC_MEMORY_SEMANTIC_SEARCH_ENABLED=true\nexport BASIC_MEMORY_RERANKER_ENABLED=true",
     "readme"),
    ("semantic default claim",
     "Semantic search is enabled by default when semantic dependencies are available at runtime",
     "semantic_doc"),
    ("prerelease rationale",
     "--prerelease=allow` is required: Basic Memory 0.23 depends on a FastMCP 4\npre-release",
     "readme"),
    ("reranker model", "jinaai/jina-reranker-v1-tiny-en", "readme"),
]
SOURCES = {"readme": upstream, "semantic_doc": semantic_doc}
for desc, text, source in CLAIMS:
    if text not in SOURCES[source]:
        failures.append(f"README.md claim [{desc}]: text not found in fetched upstream {source}")
    elif desc == "reranking env vars" and text not in readme:
        failures.append(f"README.md claim [{desc}]: env-var block missing from local README")

if failures:
    print("SNIPPET VERIFICATION FAILED:")
    for f in failures:
        print(f"  - {f}")
    sys.exit(1)

print(f"OK: {verified} snippets verified as the upstream shape with brainbag's "
      f"basic-memory=={BASIC_MEMORY_PIN} pin inserted ({len(UPSTREAM_BLOCKS)} upstream code "
      f"blocks fetched); no managed wiring file shows the unpinned launch line; "
      f"{len(CLAIMS)} README claims verified.")
