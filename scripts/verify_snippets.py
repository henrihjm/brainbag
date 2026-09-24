#!/usr/bin/env python3
"""Verify configs/ snippets and README claims.

Two contracts:

- basic-memory snippets are diffed against the upstream README (fetched from
  raw GitHub): every checked snippet in configs/ must appear verbatim among
  upstream's fenced code blocks, plus a few verbatim claims in README.md.
- brainbag snippets are OURS (upstream does not know this server), so the
  contract runs the other way: every snippet in configs/brainbag-*.md must
  appear verbatim in OUR README's wiring section, and every fenced json/toml
  block in the brainbag templates (and README) must parse.

Exit 0 = all clean; non-zero with a diff report otherwise.
"""
import json
import re
import subprocess
import sys
import tomllib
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

# --- brainbag snippets: self-checked against our own README -----------------
# Keep in lockstep with configs/brainbag-*.md and the README wiring section.
BRAINBAG_ENTRY = "<repo>/brainbag-mcp/dist/index.js"
BOTH_SERVERS_JSON = """{
  "mcpServers": {
    "basic-memory": {
      "command": "uvx",
      "args": ["--prerelease=allow", "basic-memory", "mcp"]
    },
    "brainbag": {
      "command": "node",
      "args": ["<repo>/brainbag-mcp/dist/index.js"]
    }
  }
}"""
VSCODE_JSON = """{
  "mcp": {
    "servers": {
      "basic-memory": {
        "command": "uvx",
        "args": ["--prerelease=allow", "basic-memory", "mcp"]
      },
      "brainbag": {
        "command": "node",
        "args": ["<repo>/brainbag-mcp/dist/index.js"]
      }
    }
  }
}"""
CODEX_TOML = """[mcp_servers.basic-memory]
command = "uvx"
args = ["--prerelease=allow", "basic-memory", "mcp"]

[mcp_servers.brainbag]
command = "node"
args = ["<repo>/brainbag-mcp/dist/index.js"]"""
CODEX_TOML_APPROVAL = """[mcp_servers.brainbag]
command = "node"
args = ["<repo>/brainbag-mcp/dist/index.js"]
default_tools_approval_mode = "approve"
"""

BRAINBAG_CHECKS = [
    ("configs/brainbag-claude-code.md", "claude mcp add command",
     "claude mcp add brainbag -- node <repo>/brainbag-mcp/dist/index.js"),
    ("configs/brainbag-claude-desktop.md", "Claude Desktop JSON (both servers)",
     BOTH_SERVERS_JSON),
    ("configs/brainbag-cursor.md", "Cursor JSON (both servers)",
     BOTH_SERVERS_JSON),
    ("configs/brainbag-vscode.md", "VS Code JSON (both servers)",
     VSCODE_JSON),
    ("configs/brainbag-codex.md", "Codex TOML (both servers)",
     CODEX_TOML),
    ("configs/brainbag-codex.md", "Codex TOML + approval", CODEX_TOML_APPROVAL),
]

brainbag_files = sorted((REPO / "configs").glob("brainbag-*.md"))
if len(brainbag_files) != 5:
    failures.append(
        f"expected 5 configs/brainbag-*.md templates, found {len(brainbag_files)}"
    )

for rel, desc, snippet in BRAINBAG_CHECKS:
    snippet = snippet.strip()
    if snippet not in readme:
        failures.append(f"{rel} [{desc}]: not found verbatim in our README wiring section")
    local = (REPO / rel).read_text()
    if snippet not in local:
        failures.append(f"{rel} [{desc}]: snippet drifted from what is checked in this script")


# A snippet that cannot parse cannot be pasted: validate every fenced
# json/toml block in the brainbag templates and the README. The `<repo>`
# placeholder sits inside string values, so blocks parse as written.
def fenced(text: str, lang: str) -> list[str]:
    return re.findall(rf"```{lang}\n(.*?)```", text, re.S)


for path in brainbag_files:
    rel = str(path.relative_to(REPO))
    text = path.read_text()
    if BRAINBAG_ENTRY not in text:
        failures.append(f"{rel}: run-from-checkout entry path ({BRAINBAG_ENTRY}) missing")
    for block in fenced(text, "json"):
        try:
            json.loads(block)
        except json.JSONDecodeError as exc:
            failures.append(f"{rel} [json]: block does not parse ({exc})")
    for block in fenced(text, "toml"):
        try:
            tomllib.loads(block)
        except tomllib.TOMLDecodeError as exc:
            failures.append(f"{rel} [toml]: block does not parse ({exc})")

for block in fenced(readme, "json"):
    try:
        json.loads(block)
    except json.JSONDecodeError as exc:
        failures.append(f"README.md [json]: block does not parse ({exc})")
for block in fenced(readme, "toml"):
    try:
        tomllib.loads(block)
    except tomllib.TOMLDecodeError as exc:
        failures.append(f"README.md [toml]: block does not parse ({exc})")

if failures:
    print("SNIPPET VERIFICATION FAILED:")
    for f in failures:
        print(f"  - {f}")
    sys.exit(1)

print(f"OK: {len(CHECKS)} upstream snippets diff clean ({len(UPSTREAM_BLOCKS)} code blocks "
      f"fetched); {len(BRAINBAG_CHECKS)} brainbag snippets self-checked against README "
      f"(+ json/toml parse checks); {len(CLAIMS)} README claims verified.")
