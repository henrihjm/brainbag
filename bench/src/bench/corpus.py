"""Deterministic corpus generator: the fixture, not the data.

`build_corpus` assembles the committed note catalog (see `corpus_data`) for a
given seed. Permalinks are seed-stable — golden answers point at them, so they
never vary. The seed permutes only two things search cannot see:

- the order of observation lines *within* a note (full-text and embedding
  indexes score term frequency and content, not line position), and
- the order files are written (the store is a set of files).

Same seed therefore yields a byte-identical store, and different seeds yield a
different one — the parameter is real without ever moving a fact.
"""

from __future__ import annotations

import random
from dataclasses import replace
from pathlib import Path

from .corpus_data import NOTES, PARAPHRASE_CLUSTERS
from .note import Note, render_markdown

CANONICAL_SEED = 20260924
"""The committed seed: every harness run, baseline, and report uses this one."""


def build_corpus(seed: int = CANONICAL_SEED) -> list[Note]:
    """Return the seeded corpus in write order.

    The returned list is a fresh copy on every call; mutating it never leaks
    into the module-level catalog.
    """
    notes = list(NOTES)
    rng = random.Random(seed)
    notes = [_shuffled_observations(note, rng) for note in notes]
    rng.shuffle(notes)
    return notes


def _shuffled_observations(note: Note, rng: random.Random) -> Note:
    if len(note.observations) <= 1:
        return note
    shuffled = list(note.observations)
    rng.shuffle(shuffled)
    return replace(note, observations=tuple(shuffled))


def write_corpus(notes: list[Note], out_dir: str | Path) -> list[Path]:
    """Write the corpus to `out_dir` and return the paths written, in order."""
    out = Path(out_dir)
    written: list[Path] = []
    for note in notes:
        path = out / note.rel_path
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(render_markdown(note), encoding="utf-8")
        written.append(path)
    return written


def corpus_permalinks(notes: list[Note]) -> set[str]:
    """The permalink set golden entries must resolve against."""
    return {note.permalink for note in notes}


def paraphrase_clusters() -> dict[str, tuple[str, ...]]:
    """Distractor registry: same concept, deliberately different wording."""
    return PARAPHRASE_CLUSTERS
