"""Duplicate detection, merge preview, and the apply pipeline."""

from __future__ import annotations

import shutil
from collections import Counter
from collections.abc import Callable
from pathlib import Path

import pytest

from brainbag_hygiene import read_store
from brainbag_hygiene.cli import main
from brainbag_hygiene.duplicates import (
    DuplicatesError,
    cosine,
    find_pairs,
    plan_merge,
    shingles,
)
from brainbag_hygiene.model import NoteRef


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
    assert "rate-limits-report" not in nominated  # report notes leave the pool
    assert "rate-limits-old" not in nominated  # status: archived leaves the pool


def test_find_pairs_sorts_most_similar_first(
    tmp_path: Path, note_factory: Callable[..., Path]
) -> None:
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


def _ref(permalink: str) -> NoteRef:
    """A minimal in-memory NoteRef for plan-merge unit tests."""
    return NoteRef(
        permalink=permalink,
        path=Path(f"/store/{permalink}.md"),
        title=permalink.replace("-", " ").title(),
        note_type="note",
        created=None,
        modified=None,
        inbound_links=0,
    )


def _copied_store(tmp_path: Path, fixtures: Path) -> Path:
    """A writable copy of the duplicates fixture store."""
    store = tmp_path / "store"
    shutil.copytree(fixtures / "duplicates", store)
    return store


def _store_bytes(store: Path) -> dict[Path, bytes]:
    return {path: path.read_bytes() for path in sorted(store.rglob("*.md"))}


def test_preview_writes_nothing(
    tmp_path: Path, fixtures: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """Preview renders pair 1 side by side but leaves every file byte-identical."""
    store = _copied_store(tmp_path, fixtures)
    before = _store_bytes(store)

    rc = main(["duplicates", "preview", "1", "--store", str(store)])

    assert rc == 0
    assert _store_bytes(store) == before
    out = capsys.readouterr().out
    assert "Pair 1 of 1" in out
    assert "Frontmatter (union" in out
    assert "Body sections" in out
    assert "duplicates apply 1 --pick a" in out  # the exact command is printed


def test_apply_marks_loser(
    tmp_path: Path, fixtures: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """Apply keeps the winner untouched and marks the loser merged — never deleted."""
    store = _copied_store(tmp_path, fixtures)
    winner_path = store / "rate-limit-policy.md"
    loser_path = store / "api-rate-limits.md"
    winner_before = winner_path.read_bytes()
    loser_before = loser_path.read_text()

    rc = main(["duplicates", "apply", "1", "--pick", "b", "--store", str(store)])

    assert rc == 0
    loser_after = loser_path.read_text()
    assert "status: merged" in loser_after
    assert "merged_into: rate-limit-policy" in loser_after
    assert winner_path.read_bytes() == winner_before  # the winner is untouched
    for line in loser_before.splitlines():  # only the two fields were added
        if line.startswith(("status:", "merged_into:")):
            continue
        assert line in loser_after
    assert "merged into" in capsys.readouterr().out
    # no hidden state: the marked loser has left the candidate pool
    assert find_pairs(read_store(store).records) == []


def test_apply_pick_both_writes_nothing(tmp_path: Path, fixtures: Path) -> None:
    """Pick 'both' keeps both notes and never writes anything."""
    store = _copied_store(tmp_path, fixtures)
    before = _store_bytes(store)

    rc = main(["duplicates", "apply", "1", "--pick", "both", "--store", str(store)])

    assert rc == 0
    assert _store_bytes(store) == before


def test_apply_dry_run_writes_nothing(
    tmp_path: Path, fixtures: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """--dry-run prints the exact frontmatter delta and writes nothing."""
    store = _copied_store(tmp_path, fixtures)
    before = _store_bytes(store)

    rc = main(["duplicates", "apply", "1", "--pick", "a", "--dry-run", "--store", str(store)])

    assert rc == 0
    assert _store_bytes(store) == before
    out = capsys.readouterr().out
    assert "Dry run" in out
    assert "+ status: merged" in out
    # pick 'a' keeps api-rate-limits, so the loser is rate-limit-policy
    assert "+ merged_into: api-rate-limits" in out


def test_apply_missing_pair_writes_nothing(
    tmp_path: Path, fixtures: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """An out-of-range pair index fails cleanly with the store untouched."""
    store = _copied_store(tmp_path, fixtures)
    before = _store_bytes(store)

    rc = main(["duplicates", "apply", "9", "--pick", "a", "--store", str(store)])

    assert rc == 1
    assert _store_bytes(store) == before
    assert "no pair 9" in capsys.readouterr().err


def test_apply_second_run_has_no_hidden_state(tmp_path: Path, fixtures: Path) -> None:
    """After a merge the loser has left the pool, so re-applying pair 1 refuses
    instead of silently merging a different pair."""
    store = _copied_store(tmp_path, fixtures)

    assert main(["duplicates", "apply", "1", "--pick", "b", "--store", str(store)]) == 0
    rc = main(["duplicates", "apply", "1", "--pick", "b", "--store", str(store)])

    assert rc == 1  # pair 1 no longer exists — nothing was merged twice


def test_plan_merge_refuses_engine_managed_status() -> None:
    """plan_merge never touches a note that already carries a status."""
    loser, winner = _ref("loser-note"), _ref("winner-note")
    with pytest.raises(DuplicatesError, match="engine-managed"):
        plan_merge(loser, winner, "archived", None)
    with pytest.raises(DuplicatesError, match="already merged into"):
        plan_merge(loser, winner, "merged", "other-note")
    plan = plan_merge(loser, winner, "merged", "winner-note")
    assert plan.already_applied  # same target: an idempotent no-op
    fresh = plan_merge(loser, winner, None, None)
    assert [(delta.field, delta.old, delta.new) for delta in fresh.delta] == [
        ("status", None, "merged"),
        ("merged_into", None, "winner-note"),
    ]


def test_cli_find_lists_candidates(
    tmp_path: Path, fixtures: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """find lists the pair with similarity and shared categories, then points at preview."""
    store = _copied_store(tmp_path, fixtures)

    rc = main(["duplicates", "find", "--store", str(store)])

    assert rc == 0
    out = capsys.readouterr().out
    assert "api-rate-limits" in out
    assert "rate-limit-policy" in out
    assert "shared [category]:" in out
    assert "Next: brainbag duplicates preview <n>" in out


def test_cli_threshold_gates_candidates(
    tmp_path: Path, fixtures: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """A threshold above the pair's similarity yields no candidates."""
    store = _copied_store(tmp_path, fixtures)

    rc = main(["duplicates", "find", "--threshold", "0.99", "--store", str(store)])

    assert rc == 0
    assert "No duplicate candidates" in capsys.readouterr().out


def test_cli_missing_store_errors(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """A missing store root is an error, not an empty result."""
    rc = main(["duplicates", "find", "--store", str(tmp_path / "nope")])

    assert rc == 1
    assert "error" in capsys.readouterr().err
