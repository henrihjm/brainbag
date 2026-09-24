# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

"""Parser behavior: canonical `modified`, deprecated `updated`, never-fabricated dates."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime
from pathlib import Path

import pytest

from brainbag_hygiene import read_store
from brainbag_hygiene.store import UpdatedAliasWarning


def test_parser_accepts_modified_and_updated(
    tmp_path: Path, note_factory: Callable[..., Path]
) -> None:
    root = tmp_path / "store"
    root.mkdir()
    note_factory(
        root, "canonical.md", "title: Canonical\npermalink: canonical\nmodified: 2026-03-01"
    )
    note_factory(
        root,
        "deprecated.md",
        "title: Deprecated\npermalink: deprecated\nupdated: 2026-04-01T08:30:00",
    )
    note_factory(
        root,
        "both.md",
        "title: Both\npermalink: both\nmodified: 2026-07-01\nupdated: 2026-06-01",
    )

    with pytest.warns(UpdatedAliasWarning) as record:
        scan = read_store(root)

    assert len(record) == 2  # deprecated.md and both.md, not canonical.md
    refs = {ref.permalink: ref for ref in scan.refs()}
    assert refs["canonical"].modified == datetime(2026, 3, 1)
    assert refs["deprecated"].modified == datetime(2026, 4, 1, 8, 30)
    assert refs["both"].modified == datetime(2026, 7, 1)  # canonical field wins


def test_missing_dates_are_none_not_fabricated(
    tmp_path: Path, note_factory: Callable[..., Path]
) -> None:
    root = tmp_path / "store"
    root.mkdir()
    note_factory(root, "no-dates.md", "title: No Dates\npermalink: no-dates")
    note_factory(
        root, "created-only.md", "title: Created Only\npermalink: created-only\ncreated: 2026-02-02"
    )

    scan = read_store(root)  # no UpdatedAliasWarning expected

    refs = {ref.permalink: ref for ref in scan.refs()}
    assert refs["no-dates"].created is None
    assert refs["no-dates"].modified is None
    assert refs["created-only"].modified is None  # no mtime fallback at parse time
    assert refs["created-only"].created == datetime(2026, 2, 2)


def test_unparseable_date_is_collected_and_none(
    tmp_path: Path, note_factory: Callable[..., Path]
) -> None:
    root = tmp_path / "store"
    root.mkdir()
    note_factory(root, "bad-date.md", "title: Bad Date\npermalink: bad-date\nmodified: not-a-date")

    scan = read_store(root)

    assert len(scan.refs()) == 1
    assert scan.refs()[0].modified is None
    assert any("modified" in issue.problem for issue in scan.errors)


def test_observation_categories_exclude_checkboxes(
    tmp_path: Path, note_factory: Callable[..., Path]
) -> None:
    root = tmp_path / "store"
    root.mkdir()
    note_factory(
        root,
        "observations.md",
        "title: Obs\npermalink: obs",
        body=(
            "- [decision] Chose the decay curve\n"
            "- [ ] ship the release\n"
            "- [x] shipped\n"
            "- [decision] duplicate category skipped\n"
            "- relates_to [[somewhere-else]]\n"
        ),
    )

    scan = read_store(root)

    assert scan.records[0].categories == ["decision"]
