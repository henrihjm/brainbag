# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

"""Hand-computed cases: perfect, mid-rank, ties, zero hits, boundaries, errors."""

import pytest

from bench.metrics import (
    DEFAULT_HIT_KS,
    hit_at_k,
    hit_rates,
    latency_percentiles,
    mean_reciprocal_rank,
    percentile,
    reciprocal_rank,
)


def test_perfect_ranking_hits_every_k():
    ranked = ["a", "b", "c"]
    assert [hit_at_k(ranked, "a", k) for k in DEFAULT_HIT_KS] == [
        True,
        True,
        True,
        True,
    ]
    assert reciprocal_rank(ranked, "a") == 1.0


def test_mid_rank_hits_only_within_larger_k():
    ranked = ["a", "b", "c", "d"]  # expected sits at rank 4
    assert hit_at_k(ranked, "d", 1) is False
    assert hit_at_k(ranked, "d", 3) is False
    assert hit_at_k(ranked, "d", 5) is True
    assert reciprocal_rank(ranked, "d") == pytest.approx(0.25)


def test_hit_at_k_boundaries():
    ranked = ["a", "b", "c", "d", "e", "f"]
    assert hit_at_k(ranked, "e", 5) is True
    assert hit_at_k(ranked, "f", 5) is False
    assert hit_at_k(ranked, "f", 6) is True


def test_ties_follow_list_position():
    # Equal adapter scores: the list order IS the ranking; metrics are position-based.
    ranked = ["x", "y", "z"]
    assert hit_at_k(ranked, "y", 1) is False
    assert hit_at_k(ranked, "y", 2) is True
    assert reciprocal_rank(ranked, "y") == pytest.approx(0.5)


def test_zero_hits_score_zero():
    ranked = ["a", "b"]
    assert all(hit_at_k(ranked, "missing", k) is False for k in DEFAULT_HIT_KS)
    assert reciprocal_rank(ranked, "missing") == 0.0


def test_mrr_hand_computed():
    questions = [
        (["a", "b", "c", "d"], "a"),  # rank 1
        (["a", "b", "c", "d"], "d"),  # rank 4
    ]
    assert mean_reciprocal_rank(questions) == pytest.approx((1.0 + 0.25) / 2)


def test_mrr_of_all_zero_hits_is_zero():
    questions = [(["a"], "x"), (["b"], "y")]
    assert mean_reciprocal_rank(questions) == 0.0


def test_hit_rates_hand_computed():
    questions = [
        (["a", "b"], "a"),  # hit@1
        (["a", "b"], "b"),  # hit@3
        (["a", "b"], "x"),  # miss everywhere
        (["a", "b", "c"], "c"),  # hit@3
    ]
    rates = hit_rates(questions)
    assert rates[1] == pytest.approx(0.25)
    assert rates[3] == pytest.approx(0.75)
    assert rates[5] == pytest.approx(0.75)
    assert rates[10] == pytest.approx(0.75)


def test_percentile_interpolation_hand_computed():
    assert percentile([10.0, 20.0, 30.0, 40.0], 50) == pytest.approx(25.0)
    assert percentile([10.0, 20.0, 30.0, 40.0], 95) == pytest.approx(38.5)
    assert percentile([1.0, 2.0, 3.0], 50) == pytest.approx(2.0)
    assert percentile([7.0], 95) == pytest.approx(7.0)
    assert percentile([10.0, 20.0, 30.0, 40.0], 0) == pytest.approx(10.0)
    assert percentile([10.0, 20.0, 30.0, 40.0], 100) == pytest.approx(40.0)


def test_latency_percentiles_hand_computed():
    samples = [float(ms) for ms in range(100, 1001, 100)]  # 100..1000
    p50, p95 = latency_percentiles(samples).values()
    assert p50 == pytest.approx(550.0)
    assert p95 == pytest.approx(955.0)


def test_tied_latency_samples():
    assert latency_percentiles([5.0, 5.0, 5.0]) == {50.0: 5.0, 95.0: 5.0}


def test_invalid_inputs_raise():
    with pytest.raises(ValueError):
        hit_at_k(["a"], "a", 0)
    with pytest.raises(ValueError):
        mean_reciprocal_rank([])
    with pytest.raises(ValueError):
        hit_rates([])
    with pytest.raises(ValueError):
        percentile([], 50)
    with pytest.raises(ValueError):
        percentile([1.0], 101)
    with pytest.raises(ValueError):
        percentile([1.0], -1)
    with pytest.raises(ValueError):
        latency_percentiles([])
