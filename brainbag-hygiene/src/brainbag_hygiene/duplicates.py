"""Near-duplicate detection, merge preview, and the stateless apply pipeline.

Detection is read-only: it nominates candidate pairs and writes nothing.
Similarity is cosine over token shingles built from a note's title, tags, and
body, so title and tag overlap contribute to the score. A pair qualifies at
``threshold`` (default 0.8 — deliberately conservative: a false merge destroys
content, a missed pair only costs a look). Each pair surfaces its shared
``[category]`` observation lines, and candidates sort most-similar first.

The pipeline is stateless between runs: ``preview`` re-renders pair *n* from a
fresh scan, and ``apply`` re-computes the pair and re-verifies both files
before any write. A merge is mechanical and reversible: the winning note is
left untouched; the loser gains ``status: merged`` plus ``merged_into:
<winner permalink>`` and stays in the store — the engine never deletes or
rewrites note content.
"""

from __future__ import annotations

import math
import re
from collections import Counter
from collections.abc import Sequence
from itertools import combinations
from pathlib import Path

from brainbag_hygiene.model import DuplicatePair, NoteRecord

DEFAULT_STORE = Path("~/basic-memory")
DEFAULT_THRESHOLD = 0.8
SHINGLE_WIDTH = 3

_FENCE = "---"
_TOKEN = re.compile(r"[a-z0-9]+")
EXCLUDED_STATUSES = frozenset({"archived", "merged"})


def shingles(text: str, width: int = SHINGLE_WIDTH) -> Counter[str]:
    """Token k-shingles of ``text``; empty when the text has fewer tokens."""
    tokens = _TOKEN.findall(text.lower())
    if len(tokens) < width:
        return Counter()
    return Counter(
        " ".join(tokens[i : i + width]) for i in range(len(tokens) - width + 1)
    )


def cosine(a: Counter[str], b: Counter[str]) -> float:
    """Cosine similarity between two shingle-count vectors; 0 when either is empty."""
    if not a or not b:
        return 0.0
    dot = sum(count * b.get(shingle, 0) for shingle, count in a.items())
    if dot == 0:
        return 0.0
    norm_a = math.sqrt(sum(count * count for count in a.values()))
    norm_b = math.sqrt(sum(count * count for count in b.values()))
    return dot / (norm_a * norm_b)


def _note_text(record: NoteRecord) -> str:
    """The token stream a pair is compared over: title, tags, then body."""
    ref = record.ref
    parts = [ref.title, " ".join(ref.tags), record.body]
    return "\n".join(part for part in parts if part)


def _in_pool(record: NoteRecord) -> bool:
    """Pool membership: not a report note, not archived, not already merged."""
    ref = record.ref
    return ref.note_type != "report" and (ref.status or "") not in EXCLUDED_STATUSES


def find_pairs(
    records: Sequence[NoteRecord],
    threshold: float = DEFAULT_THRESHOLD,
    width: int = SHINGLE_WIDTH,
) -> list[DuplicatePair]:
    """Candidate near-duplicate pairs, most similar first.

    The pool excludes ``type: report`` and archived/merged notes, so a loser
    marked by an earlier apply never resurfaces as a candidate — no hidden
    state between runs.
    """
    pool = [record for record in records if _in_pool(record)]
    vectors = [shingles(_note_text(record), width) for record in pool]
    pairs: list[DuplicatePair] = []
    for (i, a), (j, b) in combinations(enumerate(pool), 2):
        similarity = cosine(vectors[i], vectors[j])
        if similarity >= threshold:
            pairs.append(
                DuplicatePair(
                    a=a.ref,
                    b=b.ref,
                    similarity=similarity,
                    shared_categories=[
                        category for category in a.categories if category in b.categories
                    ],
                )
            )
    pairs.sort(key=lambda pair: (-pair.similarity, pair.a.permalink, pair.b.permalink))
    return pairs
