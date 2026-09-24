"""Shared test fixtures: fixture-store paths and note factories."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timedelta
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


@pytest.fixture
def aged_frontmatter() -> Callable[..., str]:
    """Frontmatter text for a note last modified ``age_days`` before ``now``
    (created 30 days earlier). ``now`` defaults to the real clock so CLI tests
    read stable day counts; scoring tests pass a fixed instant."""

    def make(
        title: str, permalink: str, age_days: int, *, now: datetime | None = None
    ) -> str:
        moment = now or datetime.now()
        modified = moment - timedelta(days=age_days)
        created = moment - timedelta(days=age_days + 30)
        return (
            f"title: {title}\n"
            f"type: note\n"
            f"permalink: {permalink}\n"
            f"created: {created.isoformat()}\n"
            f"modified: {modified.isoformat()}\n"
        )

    return make
