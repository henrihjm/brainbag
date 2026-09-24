# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

"""brainbag-hygiene: memory hygiene engine for the basic-memory Markdown store."""

from __future__ import annotations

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
    "FreshnessScore",
    "NoteRecord",
    "NoteRef",
    "ScanIssue",
    "StoreScan",
    "UpdatedAliasWarning",
    "__version__",
    "read_store",
]
