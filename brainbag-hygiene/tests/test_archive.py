# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

"""Archive flow: dry-run default, reversible roundtrip, idempotency.

Archive mutates notes in place, so these tests build throwaway stores with
``note_factory`` — the committed fixture stores stay read-only for the
scanner tests.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import date, timedelta
from pathlib import Path

import pytest

from brainbag_hygiene import read_store
from brainbag_hygiene.archive import ArchiveError, apply_archive, plan_archive
from brainbag_hygiene.cli import main

TODAY = date(2026, 9, 24)
LATER = TODAY + timedelta(days=3)


def test_archive_dry_run_no_write(
    tmp_path: Path, note_factory: Callable[..., Path], capsys: pytest.CaptureFixture[str]
) -> None:
    root = tmp_path / "store"
    root.mkdir()
    path = note_factory(
        root,
        "meeting-notes.md",
        "title: Meeting Notes\npermalink: meeting-notes\nmodified: 2026-03-01",
    )
    original = path.read_bytes()

    plan = plan_archive(read_store(root), "meeting-notes", today=TODAY)
    assert [change.field for change in plan.delta] == ["status", "archived"]
    assert [change.new for change in plan.delta] == ["archived", "2026-09-24"]
    assert plan.already_applied is False
    assert path.read_bytes() == original  # planning writes nothing

    exit_code = main(["archive", "meeting-notes", "--store", str(root)])
    output = capsys.readouterr().out

    assert exit_code == 0
    assert path.read_bytes() == original  # the CLI dry-run also writes nothing
    assert "+ status: archived" in output
    assert "+ archived: 2026-09-24" in output
    assert "nothing written" in output


def test_archive_reversible_roundtrip(
    tmp_path: Path, note_factory: Callable[..., Path]
) -> None:
    root = tmp_path / "store"
    root.mkdir()
    path = note_factory(
        root,
        "meeting-notes.md",
        "title: Meeting Notes\npermalink: meeting-notes\nmodified: 2026-03-01",
        body="# Meeting notes\n\nBody stays put.",
    )
    original = path.read_bytes()

    outcome = apply_archive(root, "meeting-notes", today=TODAY)
    assert outcome.written is True
    archived = path.read_text()
    assert "status: archived" in archived
    assert "archived: 2026-09-24" in archived
    # everything outside the two fields survives
    assert "title: Meeting Notes" in archived
    assert "modified: 2026-03-01" in archived
    assert "# Meeting notes" in archived

    unarchive = apply_archive(root, "meeting-notes", unarchive=True, today=TODAY)
    assert unarchive.written is True
    assert path.read_bytes() == original  # byte-for-byte restoration


def test_archive_idempotent(
    tmp_path: Path, note_factory: Callable[..., Path], capsys: pytest.CaptureFixture[str]
) -> None:
    root = tmp_path / "store"
    root.mkdir()
    path = note_factory(
        root, "meeting-notes.md", "title: Meeting Notes\npermalink: meeting-notes"
    )

    assert apply_archive(root, "meeting-notes", today=TODAY).written is True
    archived_bytes = path.read_bytes()

    # re-apply on a later day: still a no-op, and the original date is kept
    outcome = apply_archive(root, "meeting-notes", today=LATER)
    assert outcome.written is False
    assert "archived: 2026-09-24" in path.read_text()
    assert path.read_bytes() == archived_bytes

    exit_code = main(["archive", "meeting-notes", "--apply", "--store", str(root)])
    assert exit_code == 0
    assert "already archived" in capsys.readouterr().out
    assert path.read_bytes() == archived_bytes


def test_archive_adds_exactly_two_fields(
    tmp_path: Path, note_factory: Callable[..., Path]
) -> None:
    root = tmp_path / "store"
    root.mkdir()
    path = note_factory(
        root,
        "meeting-notes.md",
        "title: Meeting Notes\ntype: note\ntags:\n  - work\npermalink: meeting-notes",
        body="# Meeting notes\n\n- [decision] Use [[meeting-notes]] on Thursdays",
    )

    apply_archive(root, "meeting-notes", today=TODAY)

    lines = path.read_text().splitlines()
    close = next(i for i in range(1, len(lines)) if lines[i] == "---")
    keys = [
        line.split(":", 1)[0]
        for line in lines[1:close]
        if line.strip() and not line.lstrip().startswith("- ")  # skip YAML list items
    ]
    assert keys == ["title", "type", "tags", "permalink", "status", "archived"]
    assert lines[close + 1] == ""  # the blank separator after the fence is preserved
    # the note still parses and its body is untouched
    record = read_store(root).records[0]
    assert record.ref.permalink == "meeting-notes"
    assert record.categories == ["decision"]
    assert "Use [[meeting-notes]] on Thursdays" in record.body


def test_archive_reports_dangling_inbound_links(
    tmp_path: Path, note_factory: Callable[..., Path], capsys: pytest.CaptureFixture[str]
) -> None:
    root = tmp_path / "store"
    root.mkdir()
    note_factory(
        root,
        "index.md",
        "title: Index\npermalink: index",
        body="See [[meeting-notes]] for details.",
    )
    note_factory(root, "meeting-notes.md", "title: Meeting Notes\npermalink: meeting-notes")

    plan = plan_archive(read_store(root), "meeting-notes", today=TODAY)
    assert plan.dangling_inbound == 1

    main(["archive", "meeting-notes", "--store", str(root)])
    output = capsys.readouterr().out
    assert "would become dangling" in output
    # the linking note is never rewritten
    assert "See [[meeting-notes]] for details." in (root / "index.md").read_text()


def test_archive_note_without_frontmatter_roundtrips(
    tmp_path: Path, note_factory: Callable[..., Path]
) -> None:
    root = tmp_path / "store"
    root.mkdir()
    path = note_factory(root, "plain.md", None, body="Just a plain note.")
    original = path.read_bytes()

    outcome = apply_archive(root, "plain", today=TODAY)
    assert outcome.written is True
    text = path.read_text()
    assert text.startswith("---\nstatus: archived\narchived: 2026-09-24\n---\n")
    assert "Just a plain note." in text

    unarchive = apply_archive(root, "plain", unarchive=True, today=TODAY)
    assert unarchive.written is True
    assert path.read_bytes() == original  # the collapsed block restores exact bytes


def test_archive_refuses_merged_note(
    tmp_path: Path, note_factory: Callable[..., Path], capsys: pytest.CaptureFixture[str]
) -> None:
    root = tmp_path / "store"
    root.mkdir()
    path = note_factory(
        root,
        "loser.md",
        "title: Loser\npermalink: loser\nstatus: merged\nmerged_into: winner",
    )
    original = path.read_bytes()

    with pytest.raises(ArchiveError, match="merged"):
        plan_archive(read_store(root), "loser", today=TODAY)

    exit_code = main(["archive", "loser", "--apply", "--store", str(root)])
    assert exit_code == 1
    assert "merged" in capsys.readouterr().err
    assert path.read_bytes() == original  # a refusal never writes


def test_archive_unknown_permalink_suggests_close_matches(
    tmp_path: Path, note_factory: Callable[..., Path], capsys: pytest.CaptureFixture[str]
) -> None:
    root = tmp_path / "store"
    root.mkdir()
    note_factory(root, "meeting-notes.md", "title: Meeting Notes\npermalink: meeting-notes")

    with pytest.raises(ArchiveError, match="similar permalinks: meeting-notes"):
        plan_archive(read_store(root), "meeting-note", today=TODAY)

    exit_code = main(["archive", "no-such-note", "--store", str(root)])
    assert exit_code == 1
    assert "no note with permalink 'no-such-note'" in capsys.readouterr().err


def test_unarchive_noop_when_not_archived(
    tmp_path: Path, note_factory: Callable[..., Path], capsys: pytest.CaptureFixture[str]
) -> None:
    root = tmp_path / "store"
    root.mkdir()
    path = note_factory(
        root, "meeting-notes.md", "title: Meeting Notes\npermalink: meeting-notes"
    )
    original = path.read_bytes()

    outcome = apply_archive(root, "meeting-notes", unarchive=True, today=TODAY)
    assert outcome.written is False
    assert path.read_bytes() == original

    exit_code = main(
        ["archive", "meeting-notes", "--unarchive", "--apply", "--store", str(root)]
    )
    assert exit_code == 0
    assert "nothing to unarchive" in capsys.readouterr().out
    assert path.read_bytes() == original


def test_archive_preserves_bom_and_crlf(tmp_path: Path) -> None:
    root = tmp_path / "store"
    root.mkdir()
    path = root / "windows.md"
    original = (
        "---\r\n"
        "title: Windows Note\r\n"
        "permalink: windows-note\r\n"
        "---\r\n"
        "\r\n"
        "Body keeps its endings.\r\n"
    )
    path.write_bytes(b"\xef\xbb\xbf" + original.encode("utf-8"))

    apply_archive(root, "windows-note", today=TODAY)
    archived = path.read_bytes()
    assert archived.startswith(b"\xef\xbb\xbf")  # BOM preserved
    assert b"status: archived\r\n" in archived  # new fields use the file's CRLF endings

    apply_archive(root, "windows-note", unarchive=True, today=TODAY)
    assert path.read_bytes() == b"\xef\xbb\xbf" + original.encode("utf-8")