# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

"""Whole-store scan behavior against the committed fixture stores."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path

import pytest

from brainbag_hygiene import read_store
from brainbag_hygiene.store import UpdatedAliasWarning


def test_fixture_stores_load(fixtures: Path) -> None:
    expected_counts = {"wellformed": 3, "malformed": 1, "lenient-dates": 4}
    for name, count in expected_counts.items():
        scan = read_store(fixtures / name)
        assert len(scan.records) == count, (
            f"{name}: expected {count} notes, got {len(scan.records)}"
        )


def test_wellformed_fixture_is_fully_parsed(fixtures: Path) -> None:
    scan = read_store(fixtures / "wellformed")

    refs = {ref.permalink: ref for ref in scan.refs()}
    assert set(refs) == {"memory-index", "auth-flow-decisions", "basic-memory-sync"}
    assert not scan.errors
    assert refs["memory-index"].inbound_links == 1
    assert refs["auth-flow-decisions"].inbound_links == 1  # self-link does not count
    assert refs["basic-memory-sync"].inbound_links == 1
    assert refs["basic-memory-sync"].modified == datetime(2026, 6, 15)
    assert refs["basic-memory-sync"].created == datetime(2026, 2, 3, 10, 0)  # Z → naive UTC
    assert refs["memory-index"].tags == ["index"]
    assert refs["auth-flow-decisions"].note_type == "note"

    records = {record.ref.permalink: record for record in scan.records}
    assert records["auth-flow-decisions"].categories == ["decision", "learning"]
    assert records["memory-index"].categories == ["decision"]


def test_lenient_dates_fixture_pins_alias_and_missing_dates(fixtures: Path) -> None:
    with pytest.warns(UpdatedAliasWarning):
        scan = read_store(fixtures / "lenient-dates")

    refs = {ref.permalink: ref for ref in scan.refs()}
    assert refs["updated-alias"].modified == datetime(2026, 5, 1, 14, 0)
    assert refs["mixed-dates"].modified == datetime(2026, 7, 1)
    assert refs["no-dates"].created is None
    assert refs["no-dates"].modified is None
    # Plain note without frontmatter: title/permalink derived from the file,
    # type defaults to "note", no dates fabricated.
    assert refs["no-frontmatter"].title == "no-frontmatter"
    assert refs["no-frontmatter"].permalink == "no-frontmatter"
    assert refs["no-frontmatter"].note_type == "note"
    assert refs["no-frontmatter"].created is None


def test_malformed_note_collected_not_fatal(fixtures: Path) -> None:
    scan = read_store(fixtures / "malformed")

    error_names = {issue.path.name for issue in scan.errors}
    assert error_names == {"broken-yaml.md", "not-a-mapping.md", "unclosed-fence.md"}
    for issue in scan.errors:
        assert issue.problem  # every collected issue explains itself
    assert [record.ref.permalink for record in scan.records] == ["surviving-note"]
