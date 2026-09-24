"""Schema tests for the committed golden set.

These encode the spec's acceptance bar for the golden-set deliverable:
every entry is valid, every expected permalink resolves in the seeded corpus,
and the category mix matches the spec exactly.
"""

from pathlib import Path

import pytest
import yaml

from bench.corpus import build_corpus, corpus_permalinks
from bench.golden import (
    CATEGORY_COUNTS,
    TOTAL_PAIRS,
    GoldenPair,
    category_counts,
    load_golden,
    validate_counts,
    validate_golden,
)

REPO_BENCH_DIR = Path(__file__).resolve().parents[1]
GOLDEN_FILE = REPO_BENCH_DIR / "golden" / "golden.yaml"


def test_total_is_120_across_six_categories():
    pairs = load_golden(GOLDEN_FILE)
    assert len(pairs) == TOTAL_PAIRS == 120
    assert len(CATEGORY_COUNTS) == 6


def test_category_mix_matches_spec():
    pairs = load_golden(GOLDEN_FILE)
    assert validate_counts(pairs) == []
    assert category_counts(pairs) == dict(CATEGORY_COUNTS)


def test_every_entry_is_valid_and_resolves_in_seeded_corpus():
    """The core schema gate: valid fields, permalinks resolve against the
    corpus that `bench corpus --seed 20260924` emits."""
    pairs = load_golden(GOLDEN_FILE)
    permalinks = corpus_permalinks(build_corpus())
    problems = validate_golden(pairs, permalinks)
    assert problems == []


def test_ids_are_unique_and_prefixed_by_category():
    pairs = load_golden(GOLDEN_FILE)
    ids = [pair.id for pair in pairs]
    assert len(ids) == len(set(ids))
    prefix_by_category = {
        "exact-title": "et-",
        "paraphrase": "pa-",
        "buried-factoid": "bf-",
        "tag-scoped": "ts-",
        "near-duplicate-disambiguation": "nd-",
        "multi-constraint": "mc-",
    }
    for pair in pairs:
        assert pair.id.startswith(prefix_by_category[pair.category]), pair.id


def test_questions_are_substantive():
    for pair in load_golden(GOLDEN_FILE):
        assert len(pair.question.split()) >= 5, f"{pair.id}: question too short"


# ------------------------------------------------- validator unit behavior


def test_validate_golden_rejects_dangling_permalink():
    pairs = load_golden(GOLDEN_FILE)
    first = pairs[0]
    broken = GoldenPair(
        id=first.id,
        question=first.question,
        expected_permalink="notes/nowhere/nonexistent",
        category=first.category,
    )
    problems = validate_golden([broken], corpus_permalinks(build_corpus()))
    assert len(problems) == 1
    assert "does not resolve" in problems[0]


def test_validate_golden_rejects_unknown_category_and_duplicate_id():
    pair = GoldenPair(
        id="xx-001",
        question="A question that is long enough to be substantive?",
        expected_permalink="notes/meta/weekly-retro-template",
        category="not-a-category",
    )
    problems = validate_golden([pair, pair], set())
    joined = "\n".join(problems)
    assert "unknown category" in joined
    assert "duplicate id" in joined
    assert "does not resolve" in joined


def test_validate_counts_flags_imbalanced_mix():
    pairs = [
        GoldenPair(
            id="et-001", question="q?", expected_permalink="p", category="exact-title"
        )
    ]
    problems = validate_counts(pairs)
    assert any("exact-title: 1 pairs, expected 20" in p for p in problems)
    assert any("total 1 pairs, expected 120" in p for p in problems)


def test_load_golden_rejects_missing_field(tmp_path: Path):
    raw = [{"id": "et-001", "question": "?", "category": "exact-title"}]
    path = tmp_path / "golden-missing-field.yaml"
    path.write_text(yaml.safe_dump(raw), encoding="utf-8")
    with pytest.raises(ValueError, match="missing fields"):
        load_golden(path)
