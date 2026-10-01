#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

"""Execute the ```bash exec examples in docs/*.md and assert their expect blocks.

A fenced block tagged ```bash exec is a live example: it runs in a scratch
environment against a fixture basic-memory store (two seeded .md notes, no
daemon). A paired ```expect block asserts exit code and output substrings:

    ```bash exec
    basic-memory status
    ```
    ```expect
    exit: 0
    contains: project
    ```

An exec block with no expect block defaults to asserting exit 0. Examples run
in document order; HOME is redirected into the scratch dir so the store lives
at $DOC_EXAMPLES_STORE and a real ~/basic-memory is never touched. Semantic
search and the reranker are disabled so first use triggers no model downloads.

Docs fail closed: any exit mismatch, missing substring, timeout, or extraction
problem fails the run. Exit 0 = every example passed; non-zero otherwise.
"""
import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
DEFAULT_DOCS_DIR = "docs"
DEFAULT_TIMEOUT_SECONDS = 120.0
STORE_DIRNAME = "basic-memory"

EXEC_FENCE_RE = re.compile(r"^```\s*bash\s+exec\s*$")
EXPECT_FENCE_RE = re.compile(r"^```\s*expect\s*$")
FENCE_CLOSE_RE = re.compile(r"^```\s*$")
EXIT_RE = re.compile(r"^exit:\s*(-?\d+)$")
CONTAINS_RE = re.compile(r"^contains:\s*(.+)$")

# Two seeded notes give examples stable content to read and search (AGENTS.md
# style: noun titles, kebab permalinks, [category] observations, wikilinks).
FIXTURE_NOTES = {
    "welcome.md": (
        "---\n"
        "title: Welcome\n"
        "type: note\n"
        "permalink: welcome\n"
        "---\n"
        "\n"
        "Fixture note seeded by run_doc_examples.py so doc examples have\n"
        "stable content to read and search.\n"
        "\n"
        "- [context] Seeded fixture note for CI doc examples\n"
    ),
    "meeting-notes.md": (
        "---\n"
        "title: Meeting Notes\n"
        "type: note\n"
        "permalink: meeting-notes\n"
        "---\n"
        "\n"
        "Fixture note with a relation back to [[welcome]].\n"
        "\n"
        "- [decision] Fixture content for doc examples, not real notes\n"
    ),
}


@dataclass
class Example:
    doc: Path  # file the example was extracted from
    line: int  # 1-indexed line of the ```bash exec fence — the CI annotation origin
    cmd: str  # command(s) to run, verbatim from the fence body
    expect_exit: int = 0
    expect_contains: list[str] = field(default_factory=list)


@dataclass
class Issue:
    doc: Path
    line: int
    message: str


@dataclass
class ExampleResult:
    example: Example
    ok: bool
    kind: str  # "pass" | "exit" | "contains" | "timeout"
    detail: str
    output: str = ""


class FenceError(Exception):
    def __init__(self, line: int, message: str):
        super().__init__(message)
        self.line = line
        self.message = message


def read_fence_body(lines: list[str], body_start: int, open_line: int) -> tuple[str, int]:
    """Read a fenced body from body_start until the closing fence.

    Returns the body text and the index just past the closing fence; raises
    FenceError at open_line if the fence is never closed.
    """
    body: list[str] = []
    i = body_start
    while i < len(lines) and not FENCE_CLOSE_RE.match(lines[i]):
        body.append(lines[i])
        i += 1
    if i >= len(lines):
        raise FenceError(open_line, "fence opened on this line is never closed")
    return "\n".join(body), i + 1


def parse_expect_block(body: str, doc: Path, line: int) -> tuple[int | None, list[str], list[Issue]]:
    """Parse one ```expect body into (exit code, substrings, issues).

    Blank lines and # comments are ignored; anything that is not an
    'exit: <n>' or 'contains: <text>' directive is an issue, never a guess.
    """
    expect_exit: int | None = None
    contains: list[str] = []
    issues: list[Issue] = []
    for offset, raw in enumerate(body.splitlines(), start=1):
        text = raw.strip()
        if not text or text.startswith("#"):
            continue
        exit_match = EXIT_RE.match(text)
        if exit_match:
            if expect_exit is not None:
                issues.append(Issue(doc, line + offset, "duplicate 'exit:' directive"))
            else:
                expect_exit = int(exit_match.group(1))
            continue
        contains_match = CONTAINS_RE.match(text)
        if contains_match:
            contains.append(contains_match.group(1).strip())
            continue
        issues.append(
            Issue(
                doc,
                line + offset,
                f"unrecognized expect directive: {text!r} (expected 'exit: <n>' or 'contains: <text>')",
            )
        )
    return expect_exit, contains, issues


def extract_examples(text: str, doc: Path) -> tuple[list[Example], list[Issue]]:
    """Extract every ```bash exec block (plus its optional paired expect block)."""
    examples: list[Example] = []
    issues: list[Issue] = []
    lines = text.splitlines()
    i = 0
    while i < len(lines):
        if EXPECT_FENCE_RE.match(lines[i]):
            issues.append(Issue(doc, i + 1, "expect block has no preceding ```bash exec block"))
            i += 1
            continue
        if not EXEC_FENCE_RE.match(lines[i]):
            i += 1
            continue
        open_line = i + 1
        try:
            cmd, after_cmd = read_fence_body(lines, i + 1, open_line)
        except FenceError as error:
            issues.append(Issue(doc, error.line, error.message))
            # An unterminated fence swallows the rest of the file.
            return examples, issues
        cmd = cmd.strip()
        if not cmd:
            issues.append(Issue(doc, open_line, "empty exec block"))
            i = after_cmd
            continue
        # A paired expect block may follow, with only blank lines between the fences.
        j = after_cmd
        while j < len(lines) and not lines[j].strip():
            j += 1
        expect_exit: int | None = None
        expect_contains: list[str] = []
        if j < len(lines) and EXPECT_FENCE_RE.match(lines[j]):
            expect_line = j + 1
            try:
                expect_body, after_expect = read_fence_body(lines, j + 1, expect_line)
            except FenceError as error:
                issues.append(Issue(doc, error.line, error.message))
                return examples, issues
            expect_exit, expect_contains, expect_issues = parse_expect_block(expect_body, doc, expect_line)
            issues.extend(expect_issues)
            i = after_expect
        else:
            i = after_cmd
        examples.append(Example(doc, open_line, cmd, 0 if expect_exit is None else expect_exit, expect_contains))
    return examples, issues


def build_environment(scratch: Path) -> dict[str, str]:
    """Deterministic env for examples: scratch store, no model downloads."""
    env = dict(os.environ)
    # basic-memory's default project lives at ~/basic-memory, so redirecting
    # HOME isolates examples from any real store on the machine.
    env["HOME"] = str(scratch)
    env["DOC_EXAMPLES_STORE"] = str(scratch / STORE_DIRNAME)
    env["BASIC_MEMORY_SEMANTIC_SEARCH_ENABLED"] = "false"
    env["BASIC_MEMORY_RERANKER_ENABLED"] = "false"
    return env


def seed_fixture_store(scratch: Path) -> Path:
    """Create the fixture store: two seeded .md notes, no daemon, no network."""
    store = scratch / STORE_DIRNAME
    store.mkdir(parents=True, exist_ok=True)
    for name, content in FIXTURE_NOTES.items():
        (store / name).write_text(content)
    return store


def run_example(example: Example, env: dict[str, str], timeout: float) -> ExampleResult:
    """Run one example, asserting exit code and output substrings.

    Substrings are matched against stdout + stderr combined.
    """
    try:
        proc = subprocess.run(
            example.cmd,
            shell=True,
            env=env,
            capture_output=True,
            text=True,
            timeout=timeout,
        )
    except subprocess.TimeoutExpired:
        return ExampleResult(example, ok=False, kind="timeout", detail=f"timed out after {timeout:g}s")
    output = proc.stdout + proc.stderr
    if proc.returncode != example.expect_exit:
        detail = f"expected exit {example.expect_exit}, actual {proc.returncode}"
        return ExampleResult(example, ok=False, kind="exit", detail=detail, output=output)
    missing = [needle for needle in example.expect_contains if needle not in output]
    if missing:
        detail = "missing output: " + ", ".join(repr(needle) for needle in missing)
        return ExampleResult(example, ok=False, kind="contains", detail=detail, output=output)
    return ExampleResult(example, ok=True, kind="pass", detail="")


def display_cmd(cmd: str, limit: int = 100) -> str:
    flat = " ".join(cmd.split())
    return flat if len(flat) <= limit else flat[: limit - 3] + "..."


def output_tail(output: str, lines: int = 15) -> str:
    kept = output.rstrip().splitlines()[-lines:]
    if not kept:
        return "    (no output)"
    return "\n".join("    " + line for line in kept)


def print_failure_report(failures: list[ExampleResult], issues: list[Issue]) -> None:
    print("DOC EXAMPLES FAILED:")
    for issue in issues:
        print(f"  - {issue.doc}:{issue.line} [docs]: {issue.message}")
    for result in failures:
        example = result.example
        print(f"  - {example.doc}:{example.line} [{result.kind}]: {result.detail}")
        print(f"    command: {display_cmd(example.cmd)}")
        print("    --- output (last 15 lines) ---")
        print(output_tail(result.output))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Execute ```bash exec examples from docs/*.md and assert their "
        "```expect blocks. Fails closed on any mismatch, timeout, or extraction problem."
    )
    parser.add_argument(
        "paths", nargs="*", help="Markdown files or directories to scan (default: docs/ at the repo root)"
    )
    parser.add_argument(
        "--timeout", type=float, default=DEFAULT_TIMEOUT_SECONDS, help="per-example timeout in seconds"
    )
    parser.add_argument(
        "--scratch",
        type=Path,
        default=None,
        help="fixture store root, reused if it exists (default: a fresh temp dir, removed on success)",
    )
    args = parser.parse_args(argv)

    paths = [Path(p) for p in args.paths] or [REPO / DEFAULT_DOCS_DIR]
    files: list[Path] = []
    for path in paths:
        if not path.exists():
            print("DOC EXAMPLES FAILED:")
            print(f"  - {path}: no such file or directory")
            return 1
        if path.is_dir():
            files.extend(sorted(path.rglob("*.md")))
        else:
            files.append(path)

    examples: list[Example] = []
    issues: list[Issue] = []
    for doc in sorted(set(files)):
        file_examples, file_issues = extract_examples(doc.read_text(), doc)
        examples.extend(file_examples)
        issues.extend(file_issues)

    if not examples and not issues:
        print("DOC EXAMPLES FAILED:")
        print(f"  - no ```bash exec examples found in {', '.join(str(p) for p in paths)}")
        return 1

    owned_scratch = args.scratch is None
    scratch = args.scratch or Path(tempfile.mkdtemp(prefix="doc-examples-"))
    store = seed_fixture_store(scratch)
    env = build_environment(scratch)

    print(f"doc-examples: {len(examples)} example(s), timeout {args.timeout:g}s, store={store}")
    results = [run_example(example, env, args.timeout) for example in examples]
    for result in results:
        example = result.example
        print(f"{'PASS' if result.ok else 'FAIL'} {example.doc}:{example.line}  {display_cmd(example.cmd)}")

    failures = [r for r in results if not r.ok]
    if failures or issues:
        print()
        print_failure_report(failures, issues)
        print(f"\nfixture store kept for inspection: {store}")
        return 1

    if owned_scratch:
        shutil.rmtree(scratch, ignore_errors=True)
    print(f"OK: {len(results)} example(s) passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
