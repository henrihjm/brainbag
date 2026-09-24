"""The `brainbag freshness` / `brainbag review` CLI commands, via main()."""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import datetime, timedelta
from pathlib import Path

import pytest

from brainbag_hygiene.cli import main


def test_review_lists_with_reasons(
    tmp_path: Path,
    note_factory: Callable[..., Path],
    aged_frontmatter: Callable[..., str],
    capsys: pytest.CaptureFixture[str],
) -> None:
    now = datetime.now().replace(microsecond=0)
    note_factory(
        tmp_path,
        "forgotten.md",
        aged_frontmatter("Forgotten", "forgotten", 400, now=now),
    )
    note_factory(
        tmp_path,
        "created-only.md",
        f"title: Created Only\npermalink: created-only\n"
        f"created: {(now - timedelta(days=300)).isoformat()}\n",
    )
    note_factory(tmp_path, "stale.md", aged_frontmatter("Stale", "stale-note", 150, now=now))
    note_factory(tmp_path, "fresh.md", aged_frontmatter("Fresh", "fresh", 5, now=now))

    exit_code = main(["review", "--store", str(tmp_path)])
    out = capsys.readouterr().out

    assert exit_code == 0
    lines = out.strip().splitlines()
    assert lines[0].startswith("forgotten [forgotten")
    assert "last modified 400 days ago · 0 inbound links" in lines[0]
    assert lines[1].startswith("created-only [forgotten")
    assert "created 300 days ago, never modified" in lines[1]
    assert lines[2].startswith("stale-note [stale")
    assert lines[-1] == "3 notes need review: 2 forgotten, 1 stale"
    assert not any(line.startswith("fresh [") for line in lines)


def test_review_healthy_store(
    tmp_path: Path,
    note_factory: Callable[..., Path],
    aged_frontmatter: Callable[..., str],
    capsys: pytest.CaptureFixture[str],
) -> None:
    note_factory(tmp_path, "fresh.md", aged_frontmatter("Fresh", "fresh", 5))

    exit_code = main(["review", "--store", str(tmp_path)])
    out = capsys.readouterr().out

    assert exit_code == 0
    assert "nothing needs review" in out


def test_freshness_human_output(
    tmp_path: Path,
    note_factory: Callable[..., Path],
    aged_frontmatter: Callable[..., str],
    capsys: pytest.CaptureFixture[str],
) -> None:
    note_factory(tmp_path, "old.md", aged_frontmatter("Old", "old", 400))
    note_factory(tmp_path, "new.md", aged_frontmatter("New", "new", 5))

    exit_code = main(["freshness", "--store", str(tmp_path)])
    out = capsys.readouterr().out

    assert exit_code == 0
    rows = out.rstrip("\n").splitlines()  # rstrip only: leading row padding must survive
    assert rows[0].startswith("    5  forgotten  old")  # worst first
    assert rows[1].startswith("   96  fresh      new")
    assert rows[-1] == "2 notes scored: 1 fresh, 1 forgotten"


def test_freshness_json_output(
    tmp_path: Path,
    note_factory: Callable[..., Path],
    aged_frontmatter: Callable[..., str],
    capsys: pytest.CaptureFixture[str],
) -> None:
    note_factory(tmp_path, "note.md", aged_frontmatter("Note", "note", 60))

    exit_code = main(["freshness", "--store", str(tmp_path), "--json"])
    payload = json.loads(capsys.readouterr().out)

    assert exit_code == 0
    assert len(payload) == 1
    row = payload[0]
    assert row["permalink"] == "note"
    assert row["bucket"] == "aging"
    assert row["score"] == round(100 * 0.5 ** (60 / 90))
    assert row["basis"]["days_since_modified"] == pytest.approx(60, abs=0.01)
    assert row["basis"]["link_rescue"] == 0.0
    assert row["basis"]["type_weight"] == 1.0


def test_freshness_bucket_filter(
    tmp_path: Path,
    note_factory: Callable[..., Path],
    aged_frontmatter: Callable[..., str],
    capsys: pytest.CaptureFixture[str],
) -> None:
    note_factory(tmp_path, "undated.md", "title: Undated\npermalink: undated\n")
    note_factory(tmp_path, "healthy.md", aged_frontmatter("Healthy", "healthy", 5))

    exit_code = main(["freshness", "--store", str(tmp_path), "--bucket", "unknown"])
    out = capsys.readouterr().out

    assert exit_code == 0
    assert "undated" in out
    assert "healthy" not in out


def test_freshness_empty_store(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    exit_code = main(["freshness", "--store", str(tmp_path)])
    out = capsys.readouterr().out

    assert exit_code == 0
    assert out.strip() == "no notes scored"


def test_cli_missing_store(capsys: pytest.CaptureFixture[str]) -> None:
    exit_code = main(["freshness", "--store", "/nonexistent/hygiene-store"])
    err = capsys.readouterr().err

    assert exit_code == 1
    assert "store not found" in err
