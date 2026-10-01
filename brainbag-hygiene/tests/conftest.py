# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

"""Shared test fixtures: fixture-store paths and a note factory."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

import pytest

FIXTURE_ROOT = Path(__file__).parent / "fixtures"


@pytest.fixture
def fixtures() -> Path:
    return FIXTURE_ROOT


@pytest.fixture
def note_factory() -> Callable[..., Path]:
    """Write a note into ``root``: frontmatter text (or None for a plain
    markdown file), plus an optional body. Returns the file path."""

    def write(root: Path, name: str, frontmatter: str | None, body: str = "") -> Path:
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        if frontmatter is None:
            path.write_text(body, encoding="utf-8")
        else:
            path.write_text(f"---\n{frontmatter}\n---\n\n{body}", encoding="utf-8")
        return path

    return write
