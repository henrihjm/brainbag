# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

"""Brainbag recall-quality harness: corpus, adapters, metrics, and gates."""

from .adapter import Hit, SearchAdapter, ranked_permalinks

__all__ = ["Hit", "SearchAdapter", "ranked_permalinks"]
