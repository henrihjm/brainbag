#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

"""Verify configs/ snippets and README claims against the official basic-memory README.

Fetches the upstream README (raw GitHub), extracts its fenced code blocks, and
asserts every checked snippet in configs/ appears verbatim among them. Also
checks a few verbatim claims in README.md against the fetched text.

Exit 0 = all clean; non-zero with a diff report otherwise.
"""
import re
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
README_URL = "https://raw.githubusercontent.com/basicmachines-co/basic-memory/main/README.md"
SEMANTIC_DOC_URL = "https://raw.githubusercontent.com/basicmachines-co/basic-memory/main/docs/semantic-search.md"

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

# (file, description, snippet) — every snippet must appear verbatim upstream.
CHECKS = [
    ("configs/claude-desktop.md", "Claude Desktop JSON",
     '{\n  "mcpServers": {\n    "basic-memory": {\n      "command": "uvx",\n      "args": ["--prerelease=allow", "basic-memory", "mcp"]\n    }\n  }\n}'),
    ("configs/claude-code.md", "claude mcp add command",
     "claude mcp add basic-memory -- uvx --prerelease=allow basic-memory mcp"),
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
for rel, desc, snippet in CHECKS:
    snippet = snippet.strip()
    if not any(snippet == b or snippet in b for b in UPSTREAM_BLOCKS):
        failures.append(f"{rel} [{desc}]: not found verbatim among upstream README code blocks")
    local = (REPO / rel).read_text()
    if snippet not in local:
        failures.append(f"{rel} [{desc}]: snippet drifted from what is checked in this script")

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

print(f"OK: {len(CHECKS)} snippets diff clean against the upstream README "
      f"({len(UPSTREAM_BLOCKS)} code blocks fetched); {len(CLAIMS)} README claims verified.")
