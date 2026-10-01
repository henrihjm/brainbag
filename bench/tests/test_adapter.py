# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

"""Contract tests for the adapter seam: Hit immutability, Protocol shape, ordering."""

import dataclasses

import pytest

from bench.adapter import Hit, SearchAdapter, ranked_permalinks


def test_hit_is_frozen():
    hit = Hit(
        permalink="notes/travel/iceland-kayaking-2025", score=0.9, elapsed_ms=12.5
    )
    with pytest.raises(dataclasses.FrozenInstanceError):
        hit.score = 1.0


def test_hit_equality_and_fields():
    hit = Hit(permalink="p", score=0.5, elapsed_ms=1.0)
    assert hit == Hit(permalink="p", score=0.5, elapsed_ms=1.0)
    assert dataclasses.asdict(hit) == {
        "permalink": "p",
        "score": 0.5,
        "elapsed_ms": 1.0,
    }


def test_conforming_class_satisfies_protocol():
    class DummyAdapter:
        name = "dummy"

        def search(self, query: str, k: int) -> list[Hit]:
            return [
                Hit(permalink=f"note-{i}", score=1.0 / (i + 1), elapsed_ms=0.0)
                for i in range(k)
            ]

    adapter = DummyAdapter()
    assert isinstance(adapter, SearchAdapter)
    assert adapter.search("q", 2) == [
        Hit(permalink="note-0", score=1.0, elapsed_ms=0.0),
        Hit(permalink="note-1", score=0.5, elapsed_ms=0.0),
    ]


def test_ranked_permalinks_preserves_hit_order():
    hits = [
        Hit(permalink="c", score=0.1, elapsed_ms=0.0),
        Hit(permalink="a", score=0.9, elapsed_ms=0.0),
        Hit(permalink="b", score=0.5, elapsed_ms=0.0),
    ]
    assert ranked_permalinks(hits) == ["c", "a", "b"]
