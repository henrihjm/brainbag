# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

"""The adapter contract: the stable seam between the harness and any search backend.

Every implementation — upstream Basic Memory, Brainbag's hybrid, plain grep,
and eventually the vault engine — ranks the same questions against the same
store by satisfying `SearchAdapter` (spec §3).
"""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol, runtime_checkable


@dataclass(frozen=True)
class Hit:
    """One ranked result; `permalink` is the stable note identifier."""

    permalink: str
    score: float
    elapsed_ms: float


@runtime_checkable
class SearchAdapter(Protocol):
    """Anything that can rank a question against the seeded store.

    Implementations must honor `k` and never truncate below it: upstream's CLI
    defaults to page-size 10, so always pass an explicit size >= k.
    """

    name: str

    def search(self, query: str, k: int) -> list[Hit]: ...


def ranked_permalinks(hits: Sequence[Hit]) -> list[str]:
    """Flatten ranked hits into the permalink order the metrics consume."""
    return [hit.permalink for hit in hits]
