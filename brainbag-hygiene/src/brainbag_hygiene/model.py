"""Shared data shapes for the hygiene engine.

Field names are pinned by the engine spec's shared-shapes block; downstream
capabilities (freshness, duplicates, contradictions, reports) read and write
exactly these shapes.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Literal

Bucket = Literal["fresh", "aging", "stale", "forgotten", "unknown"]


@dataclass(frozen=True)
class NoteRef:
    """A note in the store, identified by its permalink.

    ``created``/``modified`` are ``None`` when missing from frontmatter — the
    parser never fabricates dates; scoring treats ``None`` as unknown.
    """

    permalink: str
    path: Path
    title: str
    note_type: str
    created: datetime | None
    modified: datetime | None
    inbound_links: int
    tags: list[str] = field(default_factory=list)
    status: str | None = None  # frontmatter ``status`` when present (archived, merged)


@dataclass(frozen=True)
class FreshnessScore:
    """Decay-curve score for one note, with an auditable basis."""

    ref: NoteRef
    score: int  # 0-100, 100 = fresh
    bucket: Bucket
    basis: dict[str, float]  # days_since_modified, link_rescue, type_weight


@dataclass(frozen=True)
class DuplicatePair:
    """Two notes nominated as near-duplicates by similarity."""

    a: NoteRef
    b: NoteRef
    similarity: float  # cosine over token shingles, 0-1
    shared_categories: list[str]  # overlapping [category] observation lines


@dataclass(frozen=True)
class ContradictionFinding:
    """Two notes that disagree about a topic."""

    a: NoteRef
    b: NoteRef
    topic: str  # the "X" in "two notes disagree about X"
    quote_a: str  # verbatim line from each side
    quote_b: str
    confidence: float  # 0-1
    judged_by: Literal["llm", "heuristic"]  # heuristic = candidate, unjudged


@dataclass(frozen=True)
class NoteRecord:
    """Everything the store reader knows about one note."""

    ref: NoteRef
    body: str
    categories: list[str]
