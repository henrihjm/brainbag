"""Duplicate detection, merge preview, and the apply pipeline."""

from __future__ import annotations

from collections import Counter
from pathlib import Path

import pytest

from brainbag_hygiene import read_store
from brainbag_hygiene.duplicates import cosine, find_pairs, shingles


def test_duplicate_detection_fixture(fixtures: Path) -> None:
    """The near-identical pair is nominated; the different pair and the
    report/archived near-copies are not."""
    scan = read_store(fixtures / "duplicates")
    pairs = find_pairs(scan.records)

    assert [(pair.a.permalink, pair.b.permalink) for pair in pairs] == [
        ("api-rate-limits", "rate-limit-policy")
    ]
    assert pairs[0].similarity >= 0.8
    assert pairs[0].shared_categories  # shared [category] lines are surfaced
    nominated = {pair.a.permalink for pair in pairs} | {
        pair.b.permalink for pair in pairs
    }
    assert "rate-limits-report" not in nominated  # type: report leaves the pool
    assert "rate-limits-old" not in nominated  # status: archived leaves the pool


def test_find_pairs_sorts_most_similar_first(tmp_path: Path, note_factory) -> None:
    """Two independent near-duplicate pairs sort descending by similarity."""
    shared = "the gateway answers 429 with a retry after header and counts requests per key"
    note_factory(
        tmp_path,
        "alpha-one.md",
        "title: Alpha One\npermalink: alpha-one",
        f"- [learning] {shared}\n\n{shared}",
    )
    note_factory(
        tmp_path,
        "alpha-two.md",
        "title: Alpha Two\npermalink: alpha-two",
        f"- [learning] {shared}\n\n{shared}",
    )
    cache = "the cache evicts least recently used entries first and holds up to ten thousand keys"
    cache_drift = (
        "the cache evicts least recently used entries first and holds up to fifty "
        "thousand keys per shard"
    )
    note_factory(
        tmp_path,
        "beta-one.md",
        "title: Beta One\npermalink: beta-one",
        f"- [learning] {cache}\n\n{cache_drift}",
    )
    note_factory(
        tmp_path,
        "beta-two.md",
        "title: Beta Two\npermalink: beta-two",
        f"- [learning] {cache}\n\n{cache_drift}",
    )

    pairs = find_pairs(read_store(tmp_path).records)

    assert {(pair.a.permalink, pair.b.permalink) for pair in pairs} == {
        ("alpha-one", "alpha-two"),
        ("beta-one", "beta-two"),
    }
    assert pairs[0].similarity >= pairs[1].similarity
    assert all(pair.similarity >= 0.8 for pair in pairs)


def test_cosine_bounded_and_empty() -> None:
    identical = shingles("alpha beta gamma delta")
    assert cosine(identical, identical) == pytest.approx(1.0)
    assert cosine(shingles("alpha beta gamma"), shingles("delta epsilon zeta")) == 0.0
    assert cosine(Counter(), shingles("alpha beta gamma")) == 0.0  # empty is not a dupe


def test_shingles_short_text_has_no_shingles() -> None:
    assert shingles("hi") == Counter()  # below the shingle width: never a candidate
