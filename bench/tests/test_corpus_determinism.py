"""Determinism and distractor-family tests for the corpus generator.

These encode the spec's acceptance bar for the corpus deliverable:
same seed → byte-identical store, and the three hard-distractor families
actually present in the fixture.
"""

import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

import yaml

from bench.corpus import (
    CANONICAL_SEED,
    build_corpus,
    corpus_permalinks,
    paraphrase_clusters,
    write_corpus,
)
from bench.note import render_markdown


def tree_bytes(root: Path) -> dict[str, bytes]:
    return {
        str(p.relative_to(root)): p.read_bytes() for p in sorted(root.rglob("*.md"))
    }


def test_same_seed_builds_byte_identical_corpus():
    a = [(n.rel_path, render_markdown(n)) for n in build_corpus(CANONICAL_SEED)]
    b = [(n.rel_path, render_markdown(n)) for n in build_corpus(CANONICAL_SEED)]
    assert a == b


def test_same_seed_writes_byte_identical_tree(tmp_path: Path):
    first, second = tmp_path / "a", tmp_path / "b"
    write_corpus(build_corpus(CANONICAL_SEED), first)
    write_corpus(build_corpus(CANONICAL_SEED), second)
    assert tree_bytes(first) == tree_bytes(second)


def test_cli_subprocess_is_deterministic(tmp_path: Path):
    """The CLI path (what CI will call) writes the same store twice."""
    first, second = tmp_path / "a", tmp_path / "b"
    for out in (first, second):
        subprocess.run(
            [
                sys.executable,
                "-m",
                "bench.cli",
                "corpus",
                "--seed",
                str(CANONICAL_SEED),
                "--out",
                str(out),
            ],
            check=True,
        )
    assert tree_bytes(first) == tree_bytes(second)


def test_different_seed_changes_the_store(tmp_path: Path):
    """The seed must be live: a different seed produces a different store."""
    first = tmp_path / "a"
    second = tmp_path / "b"
    write_corpus(build_corpus(CANONICAL_SEED), first)
    write_corpus(build_corpus(CANONICAL_SEED + 1), second)
    assert tree_bytes(first) != tree_bytes(second)


def test_store_shape_and_permalink_identity():
    notes = build_corpus(CANONICAL_SEED)
    # ~150 notes: wide enough to hold the distractor families, small enough
    # for a CI-friendly harness run.
    assert 145 <= len(notes) <= 160
    permalinks = corpus_permalinks(notes)
    assert len(permalinks) == len(notes), "permalink collision"
    for note in notes:
        assert note.rel_path == f"{note.permalink}.md"
        assert note.observations, f"no observations: {note.permalink}"


def test_every_note_is_upstream_format():
    """Front matter parses and carries the authoritative permalink field."""
    for note in build_corpus(CANONICAL_SEED):
        rendered = render_markdown(note)
        assert rendered.startswith("---\n")
        front_matter = yaml.safe_load(
            rendered.split("\n---\n", 1)[0].removeprefix("---\n")
        )
        assert front_matter["title"] == note.title
        assert front_matter["permalink"] == note.permalink
        assert isinstance(front_matter["tags"], list)
        # Observation lines and relations survive rendering.
        body = rendered.split("\n---\n", 1)[1]
        assert f"# {note.title}" in body
        assert all(f"- [{category}]" in body for category, _ in note.observations)
        assert all(f"- {kind} [[{target}]]" in body for kind, target in note.relations)


# ---------------------------------------------------------- distractor families

_YEAR = re.compile(r"\b(19|20)\d{2}\b")


def test_near_duplicate_sibling_families_present():
    """Sibling notes share a title modulo the year token — the hard case for
    disambiguation questions."""
    families: dict[str, set[str]] = defaultdict(set)
    for note in build_corpus(CANONICAL_SEED):
        match = _YEAR.search(note.title)
        if match:
            base = note.title.replace(match.group(0), "").strip()
            families[base].add(note.permalink)
    siblings = {base: p for base, p in families.items() if len(p) >= 2}
    assert len(siblings) >= 8, f"only {len(siblings)} sibling families"


def test_shared_tag_families_span_unrelated_topics():
    tags_domains: dict[str, set[str]] = defaultdict(set)
    tags_count: dict[str, int] = defaultdict(int)
    for note in build_corpus(CANONICAL_SEED):
        domain = note.permalink.split("/")[1]
        for tag in note.tags:
            tags_domains[tag].add(domain)
            tags_count[tag] += 1
    for tag in ("planning", "someday", "retro", "research", "maintenance"):
        assert len(tags_domains[tag]) >= 2, f"{tag}: {tags_domains[tag]}"
        assert tags_count[tag] >= 3


def test_paraphrase_clusters_resolve():
    permalinks = corpus_permalinks(build_corpus(CANONICAL_SEED))
    clusters = paraphrase_clusters()
    assert len(clusters) >= 3
    for name, members in clusters.items():
        assert len(members) >= 3, name
        dangling = [m for m in members if m not in permalinks]
        assert not dangling, f"cluster {name} references missing notes: {dangling}"
