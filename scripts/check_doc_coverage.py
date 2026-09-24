#!/usr/bin/env python3
"""Diff the documented surface in docs/ against the live one, both directions.

The manifest is derived live, never frozen, so it cannot go stale silently:

  reality -> docs (every critical entry point must be documented)
    - all MCP tool names, from a live ``tools/list`` handshake against the
      installed basic-memory (CI pins ==0.23.2)
    - kit-referenced CLI commands, extracted from install.sh (non-comment
      lines) and README.md (backtick spans) -- the kit layer's own references
    - in-repo entry points: install.sh, bin/*, scripts/*.{sh,py}, space/*.sh

  docs -> reality (every documented command must exist)
    - basic-memory/bm invocations in docs/*.md (backtick spans and fenced
      blocks) are validated against the installed CLI's help tree.

  Both directions fail closed: an upstream tool with no docs page, a kit
  command no page mentions, or a documented command the installed CLI lacks
  all turn this job red.

  Known exceptions, explicit and commented (never silent):
    - bin/brainbag: the launcher is not yet named in the reference pages;
      excluded until a docs page covers it (tracked for the docs suite).
    - ("install", "claude-code"): documented deliberately as NON-existent in
      0.23.2 (the warning in docs/reference/mcp-tools.md is the contract).

Exit 0 = coverage holds; non-zero with a failure report otherwise. Requires
basic-memory on PATH (the CI doc-examples/coverage jobs install it pinned).
"""
import json
import os
import re
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
DOCS_DIR = REPO / "docs"
HANDSHAKE_TIMEOUT = 60.0
HELP_TIMEOUT = 30.0

# Entry-point globs. tests/ is CI-internal harness (run by .github/workflows),
# not a user- or dev-facing entry point; everything else executable in the kit
# must be findable by a docs reader.
ENTRY_POINT_GLOBS = ["install.sh", "bin/*", "scripts/*.sh", "scripts/*.py", "space/*.sh"]

# basename -> why. Excluded from the entry-point manifest, each with a reason.
ENTRY_POINT_EXCEPTIONS = {
    "brainbag": "bin/brainbag launcher not yet named in the reference pages; "
    "add it to a docs page and remove this exception (its CI lives in tests/test-demo.sh)",
    "check-topic-coverage.sh": "space/ coverage guard not yet named in the reference "
    "pages; add it to a docs page and remove this exception",
    "check_doc_coverage.py": "this checker itself — dev-commands.md's CI table predates "
    "the docs workflow; its docs row lands with the docs-suite content PRs",
}

# (cmd, sub) documented as non-existent on purpose — the warning is the contract.
NONEXISTENT_COMMAND_EXCEPTIONS = {
    ("install", "claude-code"): "docs/reference/mcp-tools.md warns this subcommand "
    "does not exist in 0.23.2; the docs mention is deliberate",
}


@dataclass
class Failure:
    message: str


@dataclass
class CoverageReport:
    failures: list[Failure] = field(default_factory=list)
    live_tools: list[str] = field(default_factory=list)
    kit_refs: list[str] = field(default_factory=list)
    entry_points: list[str] = field(default_factory=list)
    checked_commands: int = 0


# ---------------------------------------------------------------- live MCP tools


def _fixture_store(store: Path) -> None:
    """Same two notes run_doc_examples.py seeds, so the server has stable content."""
    store.mkdir(parents=True, exist_ok=True)
    (store / "welcome.md").write_text(
        "---\ntitle: Welcome\ntype: note\npermalink: welcome\n---\n\n"
        "Fixture note seeded by check_doc_coverage.py.\n\n"
        "- [context] Seeded fixture note for CI coverage checks\n"
    )
    (store / "meeting-notes.md").write_text(
        "---\ntitle: Meeting Notes\ntype: note\npermalink: meeting-notes\n---\n\n"
        "Fixture note with a relation back to [[welcome]].\n\n"
        "- [decision] Fixture content for coverage checks, not real notes\n"
    )


def live_mcp_tool_names() -> list[str]:
    """All tool names from a live stdio handshake with the installed basic-memory."""
    setup_problem = (
        "basic-memory is not on PATH or not runnable — the coverage check needs the "
        "pinned engine (CI: uv tool install basic-memory==0.23.2 --prerelease=allow)"
    )
    try:
        version = subprocess.run(
            ["basic-memory", "--version"], capture_output=True, text=True, timeout=HELP_TIMEOUT
        )
    except FileNotFoundError as error:
        raise SystemExit(f"DOC COVERAGE SETUP FAILED: {setup_problem}") from error
    if version.returncode != 0:
        raise SystemExit(f"DOC COVERAGE SETUP FAILED: {setup_problem} ({version.stderr.strip()})")

    with tempfile.TemporaryDirectory(prefix="doc-coverage-") as scratch:
        scratch_home = Path(scratch)
        _fixture_store(scratch_home / "basic-memory")
        env = dict(os.environ, HOME=str(scratch_home), BASIC_MEMORY_SEMANTIC_SEARCH_ENABLED="false")
        handshake = (
            '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":'
            '"2024-11-05","capabilities":{},"clientInfo":{"name":"docs-coverage","version":"0.0.0"}}}\n'
            '{"jsonrpc":"2.0","method":"notifications/initialized"}\n'
            '{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n'
        )
        # One retry: a cold server start has been observed to drop the first
        # handshake under load; a second attempt costs seconds, a false red
        # costs a CI cycle.
        for _attempt in range(2):
            proc = subprocess.run(
                ["basic-memory", "mcp"],
                input=handshake,
                capture_output=True,
                text=True,
                timeout=HANDSHAKE_TIMEOUT,
                env=env,
            )
            for line in proc.stdout.splitlines():
                line = line.strip()
                if not line:
                    continue
                try:
                    payload = json.loads(line)
                except ValueError:
                    continue
                if isinstance(payload, dict) and payload.get("id") == 2 and "result" in payload:
                    return [tool["name"] for tool in payload["result"]["tools"]]
    raise SystemExit(
        "DOC COVERAGE SETUP FAILED: tools/list returned no parseable response "
        "(2 attempts); the handshake output changed upstream — update "
        "check_doc_coverage.py"
    )


# ------------------------------------------------------- CLI help tree (rich boxes)


class HelpError(Exception):
    pass


def _rich_command_rows(help_text: str) -> set[str]:
    """Command names from the Commands box of a rich-rendered --help panel.

    Only the box titled ``Commands`` counts: command rows look like
    ``│ status     Show current ...``, while wrapped description rows start
    with padding and Arguments/Options panels list non-command names. A help
    page with no Commands box is a leaf command (empty set).
    """
    names: set[str] = set()
    in_commands_box = False
    for raw in help_text.splitlines():
        if "─ Commands " in raw or "─ Commands─" in raw:
            in_commands_box = True
            continue
        if in_commands_box and raw.lstrip().startswith("╰"):
            in_commands_box = False
            continue
        if not in_commands_box or not raw.lstrip().startswith("│"):
            continue
        body = raw.strip().lstrip("│").strip()
        match = re.match(r"([a-z][a-z0-9-]*)(\s{2,}\S)", body)
        if match:
            names.add(match.group(1))
    return names


class CliTree:
    """Lazily-built view of the installed CLI's command tree."""

    def __init__(self) -> None:
        self._subs: dict[tuple[str, ...], set[str]] = {}

    def help_page(self, path: tuple[str, ...]) -> str:
        proc = subprocess.run(
            ["basic-memory", *path, "--help"], capture_output=True, text=True, timeout=HELP_TIMEOUT
        )
        if proc.returncode != 0:
            raise HelpError(f"basic-memory {' '.join(path)}: --help failed ({proc.stderr.strip()})")
        # CI runners force ANSI styling (FORCE_COLOR) even into captured pipes;
        # strip it so the box parser sees plain text on every platform.
        return re.sub(r"\x1b\[[0-9;:?]*[a-zA-Z]", "", proc.stdout)

    def subcommands(self, path: tuple[str, ...]) -> set[str]:
        if path not in self._subs:
            self._subs[path] = _rich_command_rows(self.help_page(path))
        return self._subs[path]


# ------------------------------------------------------------ corpus extraction

BACKTICK_SPAN_RE = re.compile(r"`([^`\n]+)`")
# A command mention, not a path or a word that merely contains the binary name:
# "~/basic-memory/about.md" and "bin/basic-memory" are locations, not invocations.
BINARY_RE = re.compile(r"(?<![\w~/.@+])(basic-memory|bm)[ \t]+(.+)$")
TOKEN_RE = re.compile(r"[a-z][a-z0-9-]*")
PLACEHOLDER_PREFIXES = ("<", "[", "-", "$", "~", "{", "@")
SKIPPED_WORDS = {"and", "or", "the", "to", "a", "in", "on", "for", "with"}
# A tail containing one of these reads as an English clause about the tool
# ("basic-memory over the official MCP memory server"), not a command line.
PROSE_MARKERS = {
    "the", "a", "an", "over", "into", "from", "your", "its", "their",
    "that", "this", "those", "these", "which", "when", "while", "after",
    "before", "but", "via", "per",
}
ALTERNATION_SEP = "\\|"

# Wiring commands REFERENCE the server command rather than invoke a subcommand
# ("claude mcp add basic-memory -- uvx --prerelease=allow basic-memory mcp").
# Normalize both canonical forms to "basic-memory ..." so the tree-walk sees
# the referenced subcommand, not pipeline plumbing like "uvx".
CLAUDE_WIRING_RE = re.compile(r"\bclaude\s+mcp\s+add\s+basic-memory\s+--\s+")
UVX_WRAPPER_RE = re.compile(r"\buvx\s+(?:--\S+\s+)*basic-memory\b")


def command_tokens(text: str) -> list[list[str]]:
    """Extract command-token lists from one backtick span or fence body.

    Line-scoped: an invocation continued onto the next line is left to the
    table rows that document it, keeping the extractor free of false
    positives. ``\\|`` alternations survive as one token; the validator splits
    them into siblings. Tokens that are flags, placeholders, or prose words
    are dropped.
    """
    invocations: list[list[str]] = []
    for line in text.splitlines():
        normalized = UVX_WRAPPER_RE.sub(
            "basic-memory", CLAUDE_WIRING_RE.sub("", line)
        )
        match = BINARY_RE.search(normalized)
        if not match:
            continue
        raws = match.group(2).split()
        # A tail with determiners/prepositions is an English clause about the
        # tool ("basic-memory over the official MCP memory server"), not a
        # command line — skip the whole invocation.
        if any(raw.strip(".,;:!?()':;,").lower() in PROSE_MARKERS for raw in raws):
            continue
        tokens: list[str] = []
        for raw in raws:
            if raw.startswith(PLACEHOLDER_PREFIXES):
                continue
            token = raw.rstrip("….)").rstrip(".") if raw.endswith(("…", ".", ")")) else raw
            if ALTERNATION_SEP in token:
                parts = [part for part in token.split(ALTERNATION_SEP) if TOKEN_RE.fullmatch(part)]
                if parts:
                    tokens.append(ALTERNATION_SEP.join(parts))
                continue
            if not TOKEN_RE.fullmatch(token) or token in SKIPPED_WORDS:
                continue
            tokens.append(token)
        if tokens:
            invocations.append(tokens)
    return invocations


def iter_spans_and_fences(text: str) -> list[str]:
    """Backtick spans plus fenced-block bodies — the places commands are documented."""
    # Inline spans are single-backtick delimited; runs of 2+ are fence markers
    # (e.g. ```` ```bash exec ````), whose leftovers would otherwise pair up and
    # swallow prose into phantom spans. Sanitize them out of the span pass only.
    span_text = re.sub(r"`{2,}", "\x00", text)
    chunks = [match.group(1) for match in BACKTICK_SPAN_RE.finditer(span_text)]
    for match in re.finditer(r"^```[^\n]*\n(.*?)^```", text, re.S | re.M):
        chunks.append(match.group(1))
    return chunks


# ------------------------------------------------------------------- checks


def _mcp_tool_table_tokens() -> set[str]:
    """Backticked snake_case tokens in docs/reference/mcp-tools.md's table rows."""
    page = DOCS_DIR / "reference" / "mcp-tools.md"
    if not page.exists():
        return set()
    table = "\n".join(line for line in page.read_text().splitlines() if line.lstrip().startswith("|"))
    return {
        match.group(1).strip()
        for match in BACKTICK_SPAN_RE.finditer(table)
        if re.fullmatch(r"[a-z][a-z_]+", match.group(1).strip())
    }


def check_tools_bidirectional(report: CoverageReport, docs_text: str) -> None:
    """Live tools/list names <-> the tool table in docs/reference/mcp-tools.md."""
    live = set(report.live_tools)
    documented = _mcp_tool_table_tokens()

    for name in sorted(live - documented):
        if not re.search(rf"\b{re.escape(name)}\b", docs_text):
            report.failures.append(
                Failure(f"reality -> docs: MCP tool {name!r} (live tools/list) is not documented in docs/")
            )
    for name in sorted(documented - live):
        report.failures.append(
            Failure(
                f"docs -> reality: docs/reference/mcp-tools.md documents tool {name!r}, "
                "which the live server does not expose"
            )
        )


def check_kit_references(report: CoverageReport, docs_text: str, top_commands: set[str]) -> None:
    """Commands the kit itself references (install.sh + README) must be documented."""
    refs: set[tuple[str, ...]] = set()
    install_lines = "\n".join(
        line for line in (REPO / "install.sh").read_text().splitlines()
        if not line.lstrip().startswith("#")
    )
    for tokens in command_tokens(install_lines):
        refs.add(("basic-memory", *tokens))
    for span in BACKTICK_SPAN_RE.findall((REPO / "README.md").read_text()):
        for tokens in command_tokens(span):
            refs.add(("basic-memory", *tokens))

    exception_first_tokens = {key[0] for key in NONEXISTENT_COMMAND_EXCEPTIONS}
    for ref in sorted(refs):
        tokens = list(ref[1:])
        # Not every binary mention is a command reference ("basic-memory client",
        # "basic-memory -- uvx ..."): keep refs whose first token the installed
        # CLI actually has, plus the deliberately-nonexistent warnings.
        if tokens[0] not in top_commands and tokens[0] not in exception_first_tokens:
            continue
        phrase = " ".join(tokens)
        report.kit_refs.append(phrase)
        for token in tokens:
            if not re.search(rf"\b{re.escape(token)}\b", docs_text):
                report.failures.append(
                    Failure(
                        f"reality -> docs: the kit references 'basic-memory {phrase}' "
                        f"(install.sh/README) but docs/ never mentions {token!r}"
                    )
                )


def check_documented_commands(report: CoverageReport, tree: CliTree) -> None:
    """Every basic-memory/bm command documented in docs/ must exist in the live tree."""
    for doc in sorted(DOCS_DIR.rglob("*.md")):
        for chunk in iter_spans_and_fences(doc.read_text()):
            for tokens in command_tokens(chunk):
                path: tuple[str, ...] = ()
                for token in tokens:
                    if ALTERNATION_SEP in token:
                        siblings = token.split(ALTERNATION_SEP)
                        if not path:  # alternation of top-level commands
                            subs, parent = set(), ()
                        else:
                            try:
                                subs, parent = tree.subcommands(path), path
                            except HelpError as error:
                                report.failures.append(Failure(f"docs -> reality: {error}"))
                                return
                        for sibling in siblings:
                            if sibling not in subs:
                                report.failures.append(
                                    Failure(
                                        f"docs -> reality: {doc.relative_to(REPO)} documents "
                                        f"'{' '.join(parent)} {sibling}' — not in the installed CLI's "
                                        f"subcommands for '{' '.join(parent)}'"
                                    )
                                )
                            report.checked_commands += 1
                        break  # siblings are alternatives, not a deeper path
                    if not path:  # first token: must be a top-level command
                        try:
                            top = tree.subcommands(())
                        except HelpError as error:
                            report.failures.append(Failure(f"docs -> reality: {error}"))
                            return
                        if token not in top:
                            if not _allowed_nonexistent(token):
                                report.failures.append(
                                    Failure(
                                        f"docs -> reality: {doc.relative_to(REPO)} documents "
                                        f"'{token}' — no such basic-memory command in the installed CLI"
                                    )
                                )
                            break
                        path = (token,)
                        report.checked_commands += 1
                        continue
                    try:
                        subs = tree.subcommands(path)
                    except HelpError as error:
                        report.failures.append(Failure(f"docs -> reality: {error}"))
                        return
                    if not subs:  # leaf command: remaining tokens are arguments
                        break
                    if token not in subs:
                        if not _allowed_nonexistent(token):
                            report.failures.append(
                                Failure(
                                    f"docs -> reality: {doc.relative_to(REPO)} documents "
                                    f"'{' '.join(path)} {token}' — not in the installed CLI's "
                                    f"subcommands for '{' '.join(path)}'"
                                )
                            )
                        break
                    path = (*path, token)
                    report.checked_commands += 1


def _allowed_nonexistent(token: str) -> list[tuple[str, str]]:
    """Exception keys whose first element matches token (empty when none)."""
    return [key for key in NONEXISTENT_COMMAND_EXCEPTIONS if key[0] == token]


def check_entry_points(report: CoverageReport, docs_text: str) -> None:
    """Every in-repo entry point must be findable by name in docs/."""
    for pattern in ENTRY_POINT_GLOBS:
        for path in sorted(REPO.glob(pattern)):
            if not path.is_file():
                continue
            name = path.name
            if name in ENTRY_POINT_EXCEPTIONS:
                print(f"doc-coverage: entry point {path.relative_to(REPO)} exempt: {ENTRY_POINT_EXCEPTIONS[name]}")
                continue
            report.entry_points.append(str(path.relative_to(REPO)))
            if not re.search(rf"\b{re.escape(name)}\b", docs_text):
                report.failures.append(
                    Failure(
                        f"reality -> docs: entry point {path.relative_to(REPO)} is not named in docs/ "
                        f"(add it to a page, or justify an exception in check_doc_coverage.py)"
                    )
                )


def main() -> int:
    if not DOCS_DIR.is_dir():
        print("DOC COVERAGE FAILED: docs/ does not exist")
        return 1
    docs_files = sorted(DOCS_DIR.rglob("*.md"))
    docs_text = "\n".join(doc.read_text() for doc in docs_files)

    report = CoverageReport()
    report.live_tools = live_mcp_tool_names()
    print(f"doc-coverage: {len(report.live_tools)} live MCP tools, {len(docs_files)} docs page(s)")

    try:
        top_commands = CliTree().subcommands(())
    except HelpError as error:
        print(f"DOC COVERAGE SETUP FAILED: {error}")
        return 1
    if not top_commands:
        # An empty top-level set means the help output changed shape (renderer,
        # width, version) and the parser matched nothing; checking against it
        # would fail every token with misleading "no such command" messages.
        raw = CliTree().help_page(())
        preview = "\n".join(f"    {line!r}" for line in raw.splitlines()[:20])
        print(
            "DOC COVERAGE SETUP FAILED: the installed CLI's --help has no Commands box; "
            f"update _rich_command_rows. Raw output head:\n{preview}"
        )
        return 1

    check_tools_bidirectional(report, docs_text)
    check_kit_references(report, docs_text, top_commands)
    check_documented_commands(report, CliTree())
    check_entry_points(report, docs_text)

    if report.failures:
        print("DOC COVERAGE FAILED:")
        for failure in report.failures:
            print(f"  - {failure.message}")
        return 1

    documented = _mcp_tool_table_tokens()
    print(
        f"OK: {len(report.live_tools)} live MCP tools all documented, "
        f"{len(documented)} documented tools all exist, "
        f"{len(report.kit_refs)} kit command reference(s) documented, "
        f"{len(report.entry_points)} entry point(s) documented, "
        f"{report.checked_commands} documented command path(s) exist."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
