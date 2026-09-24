"""Golden set: load and validate the committed question/answer pairs.

The golden set is the acceptance fixture for every search adapter. Pairs are
anchored on permalinks (stable identifiers), not titles, so renaming a note
never breaks the benchmark. Validation is a pure function so the schema test
and the future `bench run` gate share one implementation.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import yaml

CATEGORY_COUNTS: dict[str, int] = {
    "exact-title": 20,
    "paraphrase": 25,
    "buried-factoid": 25,
    "tag-scoped": 15,
    "near-duplicate-disambiguation": 20,
    "multi-constraint": 15,
}
"""Required pair count per category; the mix is part of the spec."""

TOTAL_PAIRS = sum(CATEGORY_COUNTS.values())


@dataclass(frozen=True)
class GoldenPair:
    """One benchmark question and its expected answer permalink."""

    id: str
    question: str
    expected_permalink: str
    category: str


def default_golden_path() -> Path:
    """Locate golden.yaml by walking up from the working directory.

    The harness lives under bench/ but runs from various directories (repo
    root, CI workspaces); the golden set is committed at bench/golden/.
    """
    for parent in (Path.cwd(), *Path.cwd().parents):
        candidate = parent / "bench" / "golden" / "golden.yaml"
        if candidate.exists():
            return candidate
    raise FileNotFoundError(
        "golden.yaml not found under any bench/golden/ above the current directory"
    )


def load_golden(path: str | Path) -> list[GoldenPair]:
    """Parse golden.yaml into pairs, raising on structural errors."""
    raw = yaml.safe_load(Path(path).read_text(encoding="utf-8"))
    if not isinstance(raw, list):
        raise ValueError(f"{path}: expected a YAML list of pairs")
    pairs: list[GoldenPair] = []
    for index, entry in enumerate(raw):
        if not isinstance(entry, dict):
            raise ValueError(f"{path}: entry {index} is not a mapping")
        missing = [
            key
            for key in ("id", "question", "expected_permalink", "category")
            if key not in entry
        ]
        if missing:
            raise ValueError(f"{path}: entry {index} missing fields {missing}")
        pairs.append(
            GoldenPair(
                id=str(entry["id"]),
                question=str(entry["question"]),
                expected_permalink=str(entry["expected_permalink"]),
                category=str(entry["category"]),
            )
        )
    return pairs


def validate_golden(
    pairs: list[GoldenPair], available_permalinks: set[str]
) -> list[str]:
    """Return the list of schema problems; empty means valid.

    Pure function: no filesystem access, no I/O — the same validation runs in
    tests and in any future gate.
    """
    problems: list[str] = []
    seen_ids: set[str] = set()
    for pair in pairs:
        if pair.id in seen_ids:
            problems.append(f"{pair.id}: duplicate id")
        seen_ids.add(pair.id)
        if pair.category not in CATEGORY_COUNTS:
            problems.append(f"{pair.id}: unknown category {pair.category!r}")
        if not pair.question.strip():
            problems.append(f"{pair.id}: empty question")
        if pair.expected_permalink not in available_permalinks:
            problems.append(
                f"{pair.id}: expected_permalink {pair.expected_permalink!r} "
                "does not resolve in the corpus"
            )
    return problems


def validate_counts(pairs: list[GoldenPair]) -> list[str]:
    """Check the committed category mix and total against the spec."""
    problems: list[str] = []
    counts: dict[str, int] = {}
    for pair in pairs:
        counts[pair.category] = counts.get(pair.category, 0) + 1
    for category, required in CATEGORY_COUNTS.items():
        actual = counts.get(category, 0)
        if actual != required:
            problems.append(f"category {category}: {actual} pairs, expected {required}")
    if len(pairs) != TOTAL_PAIRS:
        problems.append(f"total {len(pairs)} pairs, expected {TOTAL_PAIRS}")
    return problems


def category_counts(pairs: list[GoldenPair]) -> dict[str, int]:
    """Counts per category, in the spec's canonical order."""
    counts: dict[str, int] = {category: 0 for category in CATEGORY_COUNTS}
    for pair in pairs:
        counts[pair.category] = counts.get(pair.category, 0) + 1
    return counts
