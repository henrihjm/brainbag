# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

"""Unit tests for scripts/run_doc_examples.py.

Stdlib unittest only — this repo has no Python test runner configured.

Run: python3 -m unittest discover -s tests -v
"""
import contextlib
import io
import os
import sys
import tempfile
import unittest
from pathlib import Path

# scripts/ is not a package; put it on sys.path before importing the module.
SCRIPTS = Path(__file__).resolve().parent.parent / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import run_doc_examples as rde

DOC = Path("docs/reference/x.md")


def extract(text: str) -> tuple[list[rde.Example], list[rde.Issue]]:
    return rde.extract_examples(text, DOC)


class TestExtraction(unittest.TestCase):
    def test_simple_pair(self):
        examples, issues = extract(
            "# Reference\n\n```bash exec\nbasic-memory status\n```\n"
            "```expect\nexit: 0\ncontains: project\n```\n"
        )
        self.assertEqual(issues, [])
        self.assertEqual(len(examples), 1)
        example = examples[0]
        self.assertEqual(example.doc, DOC)
        self.assertEqual(example.line, 3)  # the ```bash exec fence line
        self.assertEqual(example.cmd, "basic-memory status")
        self.assertEqual(example.expect_exit, 0)
        self.assertEqual(example.expect_contains, ["project"])

    def test_exec_without_expect_defaults_to_exit_zero(self):
        examples, issues = extract("```bash exec\nbasic-memory status\n```\n")
        self.assertEqual(issues, [])
        self.assertEqual(examples[0].expect_exit, 0)
        self.assertEqual(examples[0].expect_contains, [])

    def test_untagged_bash_block_ignored(self):
        examples, issues = extract("```bash\necho just illustrative\n```\n")
        self.assertEqual((examples, issues), ([], []))

    def test_non_bash_exec_block_ignored(self):
        examples, issues = extract("```python exec\nprint('hi')\n```\n")
        self.assertEqual((examples, issues), ([], []))

    def test_multiline_command_preserved(self):
        body = 'mkdir -p "$DOC_EXAMPLES_STORE"\nbasic-memory status'
        examples, issues = extract(f"```bash exec\n{body}\n```\n")
        self.assertEqual(issues, [])
        self.assertEqual(examples[0].cmd, body)

    def test_multiple_contains_kept_in_order(self):
        examples, issues = extract(
            "```bash exec\nbasic-memory status\n```\n```expect\ncontains: one\ncontains: two\n```\n"
        )
        self.assertEqual(issues, [])
        self.assertEqual(examples[0].expect_contains, ["one", "two"])

    def test_blank_lines_between_fences_still_pair(self):
        examples, issues = extract(
            "```bash exec\nbasic-memory status\n```\n\n\n```expect\nexit: 2\n```\n"
        )
        self.assertEqual(issues, [])
        self.assertEqual(examples[0].expect_exit, 2)

    def test_prose_between_blocks_breaks_pairing(self):
        examples, issues = extract(
            "```bash exec\nbasic-memory status\n```\nSome prose.\n```expect\nexit: 2\n```\n"
        )
        self.assertEqual(len(examples), 1)
        self.assertEqual(examples[0].expect_exit, 0)  # orphaned expect is not silently adopted
        self.assertEqual(len(issues), 1)
        self.assertIn("no preceding", issues[0].message)

    def test_unterminated_exec_block(self):
        examples, issues = extract("```bash exec\nbasic-memory status\n")
        self.assertEqual(examples, [])
        self.assertEqual(len(issues), 1)
        self.assertEqual(issues[0].line, 1)
        self.assertIn("never closed", issues[0].message)

    def test_unterminated_expect_block(self):
        examples, issues = extract("```bash exec\nbasic-memory status\n```\n```expect\nexit: 0\n")
        self.assertEqual(examples, [])
        self.assertEqual(len(issues), 1)
        self.assertEqual(issues[0].line, 4)  # the ```expect fence line

    def test_expect_without_exec(self):
        examples, issues = extract("```expect\nexit: 0\n```\n")
        self.assertEqual(examples, [])
        self.assertEqual(len(issues), 1)
        self.assertEqual(issues[0].line, 1)

    def test_empty_exec_block(self):
        examples, issues = extract("```bash exec\n```\n")
        self.assertEqual(examples, [])
        self.assertEqual(len(issues), 1)
        self.assertIn("empty exec block", issues[0].message)


class TestExpectParsing(unittest.TestCase):
    def test_comments_and_blank_lines_ignored(self):
        exit_code, contains, issues = rde.parse_expect_block(
            "# a comment\n\nexit: 0\ncontains: project\n", DOC, 10
        )
        self.assertEqual((exit_code, contains, issues), (0, ["project"], []))

    def test_negative_exit(self):
        exit_code, _, issues = rde.parse_expect_block("exit: -1\n", DOC, 1)
        self.assertEqual((exit_code, issues), (-1, []))

    def test_malformed_directive_is_an_issue(self):
        _, _, issues = rde.parse_expect_block("exits: 0\n", DOC, 10)
        self.assertEqual(len(issues), 1)
        self.assertEqual(issues[0].line, 11)  # fence line + directive offset
        self.assertIn("unrecognized expect directive", issues[0].message)

    def test_duplicate_exit_is_an_issue(self):
        exit_code, _, issues = rde.parse_expect_block("exit: 1\nexit: 2\n", DOC, 1)
        self.assertEqual(exit_code, 1)  # first wins
        self.assertEqual(len(issues), 1)
        self.assertIn("duplicate", issues[0].message)

    def test_bare_contains_directive_is_an_issue(self):
        _, contains, issues = rde.parse_expect_block("contains:\n", DOC, 1)
        self.assertEqual((contains, len(issues)), ([], 1))


class TestFailureModes(unittest.TestCase):
    def run_example(self, cmd: str, expect_exit: int = 0, expect_contains=(), timeout: float = 30.0):
        example = rde.Example(DOC, 1, cmd, expect_exit, list(expect_contains))
        return rde.run_example(example, dict(os.environ), timeout)

    def test_nonzero_exit_fails(self):
        result = self.run_example("sh -c 'exit 3'")
        self.assertFalse(result.ok)
        self.assertEqual(result.kind, "exit")
        self.assertIn("expected exit 0, actual 3", result.detail)

    def test_expected_nonzero_exit_passes(self):
        result = self.run_example("sh -c 'exit 3'", expect_exit=3)
        self.assertTrue(result.ok)

    def test_missing_substring_fails(self):
        result = self.run_example("echo hello", expect_contains=["world"])
        self.assertFalse(result.ok)
        self.assertEqual(result.kind, "contains")
        self.assertIn("'world'", result.detail)

    def test_contains_matches_stderr_too(self):
        result = self.run_example("echo project >&2", expect_contains=["project"])
        self.assertTrue(result.ok)

    def test_timeout_fails(self):
        result = self.run_example("sleep 5", timeout=0.5)
        self.assertFalse(result.ok)
        self.assertEqual(result.kind, "timeout")
        self.assertIn("timed out after 0.5s", result.detail)

    def test_pass_case(self):
        result = self.run_example("echo project", expect_contains=["project"])
        self.assertTrue(result.ok)
        self.assertEqual(result.kind, "pass")


class TestFixtureStore(unittest.TestCase):
    def test_seed_creates_two_notes(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = rde.seed_fixture_store(Path(tmp))
            self.assertEqual(
                sorted(note.name for note in store.iterdir()),
                ["meeting-notes.md", "welcome.md"],
            )
            self.assertTrue((store / "welcome.md").read_text().strip())
            self.assertTrue((store / "meeting-notes.md").read_text().strip())

    def test_seed_is_idempotent(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            rde.seed_fixture_store(root)
            rde.seed_fixture_store(root)
            self.assertEqual(len(list((root / rde.STORE_DIRNAME).iterdir())), 2)

    def test_build_environment(self):
        with tempfile.TemporaryDirectory() as tmp:
            env = rde.build_environment(Path(tmp))
            self.assertEqual(env["HOME"], tmp)
            self.assertEqual(env["DOC_EXAMPLES_STORE"], str(Path(tmp) / rde.STORE_DIRNAME))
            self.assertEqual(env["BASIC_MEMORY_SEMANTIC_SEARCH_ENABLED"], "false")
            self.assertEqual(env["BASIC_MEMORY_RERANKER_ENABLED"], "false")
            self.assertIn("PATH", env)


class TestMainEndToEnd(unittest.TestCase):
    PASSING_SAMPLE = (
        "```bash exec\necho basic-memory fixture\n```\n```expect\nexit: 0\ncontains: fixture\n```\n"
    )

    def write_sample(self, docs: Path, body: str) -> Path:
        docs.mkdir(parents=True, exist_ok=True)
        sample = docs / "sample.md"
        sample.write_text(body)
        return sample

    def main_output(self, argv: list[str]) -> tuple[int, str]:
        buffer = io.StringIO()
        with contextlib.redirect_stdout(buffer):
            code = rde.main(argv)
        return code, buffer.getvalue()

    def test_passing_run(self):
        with tempfile.TemporaryDirectory() as tmp:
            sample = self.write_sample(Path(tmp) / "docs", self.PASSING_SAMPLE)
            code, output = self.main_output([str(sample.parent)])
            self.assertEqual(code, 0)
            self.assertIn(f"PASS {sample}:1", output)
            self.assertIn("OK: 1 example(s) passed.", output)

    def test_missing_substring_fails_with_annotation(self):
        with tempfile.TemporaryDirectory() as tmp:
            sample = self.write_sample(
                Path(tmp) / "docs",
                "```bash exec\necho hello\n```\n```expect\ncontains: absent\n```\n",
            )
            code, output = self.main_output([str(sample.parent)])
            self.assertEqual(code, 1)
            self.assertIn("DOC EXAMPLES FAILED:", output)
            self.assertIn(f"{sample}:1 [contains]", output)
            self.assertIn("missing output: 'absent'", output)

    def test_exit_mismatch_fails_with_annotation(self):
        with tempfile.TemporaryDirectory() as tmp:
            sample = self.write_sample(
                Path(tmp) / "docs",
                "```bash exec\nsh -c 'exit 2'\n```\n```expect\nexit: 0\n```\n",
            )
            code, output = self.main_output([str(sample.parent)])
            self.assertEqual(code, 1)
            self.assertIn(f"{sample}:1 [exit]", output)
            self.assertIn("expected exit 0, actual 2", output)

    def test_timeout_fails_via_cli(self):
        with tempfile.TemporaryDirectory() as tmp:
            sample = self.write_sample(Path(tmp) / "docs", "```bash exec\nsleep 5\n```\n")
            code, output = self.main_output([str(sample.parent), "--timeout", "0.5"])
            self.assertEqual(code, 1)
            self.assertIn(f"{sample}:1 [timeout]", output)

    def test_zero_examples_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.write_sample(Path(tmp) / "docs", "# Just prose, no examples.\n")
            code, output = self.main_output([str(Path(tmp) / "docs")])
            self.assertEqual(code, 1)
            self.assertIn("no ```bash exec examples found", output)

    def test_missing_path_fails(self):
        code, output = self.main_output(["/nonexistent-docs-path-xyz"])
        self.assertEqual(code, 1)
        self.assertIn("no such file or directory", output)

    def test_explicit_scratch_is_preserved(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            sample = self.write_sample(root / "docs", self.PASSING_SAMPLE)
            code, _ = self.main_output([str(sample.parent), "--scratch", str(root / "scratch")])
            self.assertEqual(code, 0)
            self.assertTrue((root / "scratch" / rde.STORE_DIRNAME / "welcome.md").is_file())


if __name__ == "__main__":
    unittest.main()
