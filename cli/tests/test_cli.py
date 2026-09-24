"""Smoke tests: every command stub is wired, documented, and fails honestly."""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest
from typer.testing import CliRunner

from brainbag.cli import app

runner = CliRunner()

# Rich styles --help with ANSI escapes whenever the environment forces color
# (CI runners do, plain sandboxes do not); assertions run on the plain text.
ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[a-zA-Z]")


def plain_text(output: str) -> str:
    return ANSI_RE.sub("", output)


@pytest.fixture()
def seeded_store(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A temp registry + store dir, wired in via BASIC_MEMORY_CONFIG_DIR."""
    store_dir = tmp_path / "store"
    store_dir.mkdir()
    config_dir = tmp_path / "registry"
    config_dir.mkdir()
    (config_dir / "config.json").write_text(
        json.dumps(
            {
                "default_project": "main",
                "projects": {"main": {"path": str(store_dir), "mode": "local"}},
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setenv("BASIC_MEMORY_CONFIG_DIR", str(config_dir))
    return store_dir


def test_help_lists_all_commands() -> None:
    result = runner.invoke(app, ["--help"])
    assert result.exit_code == 0
    for command in ("backup", "restore", "timetravel"):
        assert command in plain_text(result.output)


def test_backup_help_lists_flags() -> None:
    result = runner.invoke(app, ["backup", "--help"])
    assert result.exit_code == 0
    for flag in (
        "--quiet",
        "--store",
        "--keep-daily",
        "--keep-weekly",
        "--keep-monthly",
        "--prune",
    ):
        assert flag in plain_text(result.output)


def test_restore_help_lists_flags() -> None:
    result = runner.invoke(app, ["restore", "--help"])
    assert result.exit_code == 0
    for flag in ("--target", "--force"):
        assert flag in plain_text(result.output)


def test_timetravel_help_lists_flags() -> None:
    result = runner.invoke(app, ["timetravel", "--help"])
    assert result.exit_code == 0
    for flag in ("--as", "--json", "--limit"):
        assert flag in plain_text(result.output)


def test_backup_stub_prints_plan_and_exits_1(seeded_store: Path) -> None:
    result = runner.invoke(app, ["backup"])
    assert result.exit_code == 1
    assert str(seeded_store.resolve()) in result.output
    assert "keep-daily 7" in result.output
    assert "stub" in result.output


def test_backup_quiet_suppresses_the_plan(seeded_store: Path) -> None:
    result = runner.invoke(app, ["backup", "--quiet"])
    assert result.exit_code == 1
    assert str(seeded_store.resolve()) not in result.output


def test_backup_without_registry_fails_cleanly(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("BASIC_MEMORY_CONFIG_DIR", str(tmp_path / "absent"))
    result = runner.invoke(app, ["backup"])
    assert result.exit_code == 1


def test_restore_stub_reports_snapshot_and_target(seeded_store: Path, tmp_path: Path) -> None:
    result = runner.invoke(app, ["restore", "abc123", "--target", str(tmp_path / "out")])
    assert result.exit_code == 1
    assert "abc123" in result.output
    assert str(tmp_path / "out") in result.output


def test_restore_stub_defaults_to_latest(seeded_store: Path) -> None:
    result = runner.invoke(app, ["restore"])
    assert result.exit_code == 1
    assert "latest" in result.output


def test_timetravel_stub_echoes_query_and_date(seeded_store: Path) -> None:
    result = runner.invoke(app, ["timetravel", "what did I know about rust", "--as", "in March"])
    assert result.exit_code == 1
    assert "what did I know about rust" in result.output
    assert "in March" in result.output
