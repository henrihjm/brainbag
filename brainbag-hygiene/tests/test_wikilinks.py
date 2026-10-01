# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

"""Inbound [[wikilink]] counting across files."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

from brainbag_hygiene import read_store


def test_wikilink_counting(fixtures: Path) -> None:
    scan = read_store(fixtures / "wellformed")

    counts = {ref.permalink: ref.inbound_links for ref in scan.refs()}
    assert counts == {
        "memory-index": 1,  # linked by [[memory-index]] from basic-memory-sync
        "auth-flow-decisions": 1,  # linked by [[auth-flow-decisions]] from memory-index
        "basic-memory-sync": 1,  # linked by title form [[Basic Memory Sync]] from memory-index
    }


def test_wikilink_alias_and_heading_forms_count_once(
    tmp_path: Path, note_factory: Callable[..., Path]
) -> None:
    root = tmp_path / "store"
    root.mkdir()
    note_factory(root, "target.md", "title: Target\npermalink: target-note")
    note_factory(
        root,
        "linker.md",
        "title: Linker\npermalink: linker",
        body=(
            "- [decision] via alias [[target-note|the alias]]\n"
            "- [decision] via heading [[target-note#section]]\n"
        ),
    )

    scan = read_store(root)

    refs = {ref.permalink: ref for ref in scan.refs()}
    assert refs["target-note"].inbound_links == 1  # one source note, deduped


def test_wikilink_to_missing_note_is_ignored(
    tmp_path: Path, note_factory: Callable[..., Path]
) -> None:
    root = tmp_path / "store"
    root.mkdir()
    note_factory(
        root, "lonely.md", "title: Lonely\npermalink: lonely", body="links to [[ghost-note]]"
    )

    scan = read_store(root)

    assert scan.refs()[0].inbound_links == 0
    assert not scan.errors  # a dangling link is not an error


def test_ambiguous_title_counts_for_nobody(
    tmp_path: Path, note_factory: Callable[..., Path]
) -> None:
    root = tmp_path / "store"
    root.mkdir()
    note_factory(root, "one.md", "title: Dup\npermalink: one")
    note_factory(root, "two.md", "title: Dup\npermalink: two")
    note_factory(root, "three.md", "title: Three\npermalink: three", body="see [[Dup]]")

    scan = read_store(root)

    counts = {ref.permalink: ref.inbound_links for ref in scan.refs()}
    assert counts == {"one": 0, "two": 0, "three": 0}


def test_self_link_never_counts(tmp_path: Path, note_factory: Callable[..., Path]) -> None:
    root = tmp_path / "store"
    root.mkdir()
    note_factory(
        root,
        "narcissus.md",
        "title: Narcissus\npermalink: narcissus",
        body="see [[narcissus]] and [[Narcissus]]",
    )

    scan = read_store(root)

    assert scan.refs()[0].inbound_links == 0
