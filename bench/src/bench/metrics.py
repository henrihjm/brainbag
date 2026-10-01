# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

"""Pure ranking and latency metrics over ranked hit lists.

All functions are side-effect free. Degenerate inputs (no questions, no latency
samples, k < 1, pct outside [0, 100]) raise ValueError so a broken run can
never masquerade as a scored one.
"""

import math
from collections.abc import Sequence

DEFAULT_HIT_KS: tuple[int, ...] = (1, 3, 5, 10)
"""The hit@k cutoffs the baseline report and gate score."""


def hit_at_k(ranked: Sequence[str], expected: str, k: int) -> bool:
    """True when the expected permalink appears within the first k ranks."""
    if k < 1:
        raise ValueError(f"k must be >= 1, got {k}")
    return expected in ranked[:k]


def reciprocal_rank(ranked: Sequence[str], expected: str) -> float:
    """1/rank of the first expected hit, or 0.0 when it is absent."""
    for rank, permalink in enumerate(ranked, start=1):
        if permalink == expected:
            return 1.0 / rank
    return 0.0


def mean_reciprocal_rank(ranked_expected: Sequence[tuple[Sequence[str], str]]) -> float:
    """MRR over one (ranking, expected permalink) pair per question."""
    if not ranked_expected:
        raise ValueError("no questions to score")
    scores = [reciprocal_rank(ranked, expected) for ranked, expected in ranked_expected]
    return sum(scores) / len(scores)


def hit_rates(
    ranked_expected: Sequence[tuple[Sequence[str], str]],
    ks: Sequence[int] = DEFAULT_HIT_KS,
) -> dict[int, float]:
    """Fraction of questions whose expected permalink lands within each k."""
    if not ranked_expected:
        raise ValueError("no questions to score")
    if not ks:
        raise ValueError("no k cutoffs requested")
    return {
        k: sum(hit_at_k(ranked, expected, k) for ranked, expected in ranked_expected)
        / len(ranked_expected)
        for k in ks
    }


def percentile(values: Sequence[float], pct: float) -> float:
    """Percentile with linear interpolation (numpy's default method)."""
    if not values:
        raise ValueError("percentile of an empty sequence")
    if not 0.0 <= pct <= 100.0:
        raise ValueError(f"pct must be in [0, 100], got {pct}")
    ordered = sorted(values)
    if len(ordered) == 1:
        return float(ordered[0])
    rank = (len(ordered) - 1) * (pct / 100.0)
    lower = math.floor(rank)
    upper = math.ceil(rank)
    if lower == upper:
        return float(ordered[lower])
    weight = rank - lower
    return ordered[lower] * (1.0 - weight) + ordered[upper] * weight


def latency_percentiles(
    elapsed_ms: Sequence[float],
    pcts: Sequence[float] = (50.0, 95.0),
) -> dict[float, float]:
    """Latency percentiles over one sample per question."""
    if not elapsed_ms:
        raise ValueError("no latency samples")
    return {pct: percentile(elapsed_ms, pct) for pct in pcts}
