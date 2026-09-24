"""Freshness scoring: decay buckets, link rescue, unknown dates, pool exclusion."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime
from pathlib import Path

import pytest

from brainbag_hygiene import read_store
from brainbag_hygiene.freshness import (
    FreshnessConfig,
    is_scored,
    review_reason,
    score_note,
    score_store,
)

NOW = datetime(2026, 9, 24, 12, 0)


@pytest.mark.parametrize(
    ("age_days", "expected_bucket"),
    [(5, "fresh"), (60, "aging"), (150, "stale"), (400, "forgotten")],
)
def test_freshness_decay_buckets(
    tmp_path: Path,
    note_factory: Callable[..., Path],
    aged_frontmatter: Callable[..., str],
    age_days: int,
    expected_bucket: str,
) -> None:
    permalink = f"note-{age_days}"
    note_factory(
        tmp_path,
        f"{permalink}.md",
        aged_frontmatter(f"Note {age_days}", permalink, age_days, now=NOW),
    )
    scan = read_store(tmp_path)

    scores = score_store(scan, now=NOW)

    assert len(scores) == 1
    score = scores[0]
    assert score.bucket == expected_bucket
    expected_base = 100 * 0.5 ** (age_days / 90)
    assert score.score == round(expected_base)
    basis = score.basis
    assert set(basis) == {"days_since_modified", "base_score", "link_rescue", "type_weight"}
    assert basis["days_since_modified"] == pytest.approx(age_days, abs=0.01)
    assert basis["base_score"] == pytest.approx(expected_base, rel=1e-6)
    assert basis["link_rescue"] == 0.0
    assert basis["type_weight"] == 1.0


def test_link_rescue(
    tmp_path: Path,
    note_factory: Callable[..., Path],
    aged_frontmatter: Callable[..., str],
) -> None:
    note_factory(
        tmp_path,
        "target.md",
        aged_frontmatter("Target Note", "target-note", 200, now=NOW),
    )
    alone = score_store(read_store(tmp_path), now=NOW)[0]
    assert alone.bucket == "stale"
    assert alone.basis["link_rescue"] == 0.0

    for i in range(3):
        note_factory(
            tmp_path,
            f"linker-{i}.md",
            aged_frontmatter(f"Linker {i}", f"linker-{i}", 1, now=NOW),
            body="See [[target-note]].\n",
        )
    linked = {s.ref.permalink: s for s in score_store(read_store(tmp_path), now=NOW)}
    rescued = linked["target-note"]

    assert rescued.ref.inbound_links == 3
    assert rescued.basis["link_rescue"] == 30.0
    assert rescued.score > alone.score  # rescued at least one bucket up
    assert rescued.bucket == "aging"


def test_link_rescue_capped(
    tmp_path: Path,
    note_factory: Callable[..., Path],
    aged_frontmatter: Callable[..., str],
) -> None:
    note_factory(
        tmp_path,
        "target.md",
        aged_frontmatter("Target Note", "target-note", 200, now=NOW),
    )
    for i in range(7):
        note_factory(
            tmp_path,
            f"linker-{i}.md",
            aged_frontmatter(f"Linker {i}", f"linker-{i}", 1, now=NOW),
            body="[[target-note]]\n",
        )

    scores = {s.ref.permalink: s for s in score_store(read_store(tmp_path), now=NOW)}

    assert scores["target-note"].basis["link_rescue"] == 30.0  # min(7 x 10, cap 30)


def test_missing_dates_unknown(
    tmp_path: Path,
    note_factory: Callable[..., Path],
) -> None:
    note_factory(tmp_path, "undated.md", "title: Undated\npermalink: undated\n")
    note_factory(tmp_path, "plain.md", None, body="No frontmatter at all.\n")

    scores = {s.ref.permalink: s for s in score_store(read_store(tmp_path), now=NOW)}

    assert set(scores) == {"undated", "plain"}
    for score in scores.values():
        assert score.bucket == "unknown"
        assert score.score == 0  # placeholder, not a decay judgment
        assert score.basis == {}  # nothing was computed, nothing is hidden


def test_half_life_configurable(
    tmp_path: Path,
    note_factory: Callable[..., Path],
    aged_frontmatter: Callable[..., str],
) -> None:
    note_factory(tmp_path, "drift.md", aged_frontmatter("Drift", "drift", 60, now=NOW))
    ref = read_store(tmp_path).refs()[0]

    default = score_note(ref, now=NOW)
    slower = score_note(ref, FreshnessConfig(half_life_days=180), now=NOW)

    assert default.bucket == "aging"  # 100 * 0.5^(60/90) ~ 63
    assert slower.bucket == "fresh"  # 100 * 0.5^(60/180) ~ 79
    assert slower.score > default.score


def test_pools_exclude_archived_merged_report(fixtures: Path) -> None:
    scan = read_store(fixtures / "pools")
    refs = {ref.permalink: ref for ref in scan.refs()}
    assert refs["archived-note"].status == "archived"
    assert refs["merged-note"].status == "merged"

    scored = {s.ref.permalink for s in score_store(scan, now=NOW)}

    assert scored == {"active-note"}
    assert not is_scored(refs["archived-note"])
    assert not is_scored(refs["merged-note"])
    assert not is_scored(refs["weekly-report"])
    assert is_scored(refs["active-note"])


def test_review_reason_names_dates_and_links(
    tmp_path: Path,
    note_factory: Callable[..., Path],
    aged_frontmatter: Callable[..., str],
) -> None:
    note_factory(tmp_path, "a.md", aged_frontmatter("A", "note-a", 10, now=NOW))
    note_factory(
        tmp_path,
        "b.md",
        aged_frontmatter("B", "note-b", 10, now=NOW),
        body="[[note-a]]\n",
    )
    note_factory(
        tmp_path,
        "c.md",
        aged_frontmatter("C", "note-c", 10, now=NOW),
        body="[[note-a]]\n",
    )
    refs = {ref.permalink: ref for ref in read_store(tmp_path).refs()}

    assert review_reason(refs["note-a"], now=NOW) == "last modified 10 days ago · 2 inbound links"
    assert review_reason(refs["note-b"], now=NOW) == "last modified 10 days ago · 0 inbound links"
