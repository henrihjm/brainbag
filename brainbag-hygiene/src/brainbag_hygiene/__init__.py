"""brainbag-hygiene: memory hygiene engine for the basic-memory Markdown store."""

from __future__ import annotations

from brainbag_hygiene.freshness import (
    FreshnessConfig,
    is_scored,
    review_reason,
    score_note,
    score_store,
)
from brainbag_hygiene.model import (
    Bucket,
    ContradictionFinding,
    DuplicatePair,
    FreshnessScore,
    NoteRecord,
    NoteRef,
)
from brainbag_hygiene.store import (
    ScanIssue,
    StoreScan,
    UpdatedAliasWarning,
    read_store,
)

__version__ = "0.1.0"

__all__ = [
    "Bucket",
    "ContradictionFinding",
    "DuplicatePair",
    "FreshnessConfig",
    "FreshnessScore",
    "NoteRecord",
    "NoteRef",
    "ScanIssue",
    "StoreScan",
    "UpdatedAliasWarning",
    "__version__",
    "is_scored",
    "read_store",
    "review_reason",
    "score_note",
    "score_store",
]
