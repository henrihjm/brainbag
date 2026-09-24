"""Near-duplicate detection, merge preview, and the stateless apply pipeline.

Detection is read-only: it nominates candidate pairs and writes nothing.
Similarity is cosine over token shingles built from a note's title, tags, and
body, so title and tag overlap contribute to the score. A pair qualifies at
``threshold`` (default 0.8 — deliberately conservative: a false merge destroys
content, a missed pair only costs a look). Each pair surfaces its shared
``[category]`` observation lines, and candidates sort most-similar first.

The pipeline is stateless between runs: ``preview`` re-renders pair *n* from a
fresh scan, and ``apply`` re-computes the pair and re-verifies the loser's
file on disk immediately before writing — no state is carried across runs, so
re-running ``find`` after a merge shows the honest new picture (the merged
loser has left the pool). A merge is mechanical and reversible: the winning
note is left untouched; the loser gains ``status: merged`` plus
``merged_into: <winner permalink>`` and stays in the store — the engine never
deletes or rewrites note content.
"""

from __future__ import annotations

import math
import re
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime
from itertools import combinations
from pathlib import Path

# archive.py owns the shared line-level frontmatter editor (BOM/CRLF-safe).
# Reuse it rather than fork a third copy; a later cleanup can promote these
# to a shared module if a third capability needs them.
from brainbag_hygiene.archive import (
    FieldDelta,
    _decode,
    _field_value,
    _frontmatter_lines,
    _read_bytes_checked,
    _write_delta,
)
from brainbag_hygiene.model import DuplicatePair, NoteRecord, NoteRef
from brainbag_hygiene.store import read_store

DEFAULT_THRESHOLD = 0.8
SHINGLE_WIDTH = 3

STATUS_FIELD = "status"
MERGED_INTO_FIELD = "merged_into"
_MERGED_STATUS = "merged"
_PICKS = ("a", "b", "both")
EXCLUDED_STATUSES = frozenset({"archived", "merged"})

_TOKEN = re.compile(r"[a-z0-9]+")
_HEADING = re.compile(r"^#{1,6}\s")
_FRONTMATTER_FIELDS = ("title", "permalink", "type", "tags", "created", "modified")


class DuplicatesError(Exception):
    """The merge pipeline refuses a change or cannot find its pair; store untouched."""


def shingles(text: str, width: int = SHINGLE_WIDTH) -> Counter[str]:
    """Token k-shingles of ``text``; empty when the text has fewer tokens."""
    tokens = _TOKEN.findall(text.lower())
    if len(tokens) < width:
        return Counter()
    return Counter(
        " ".join(tokens[i : i + width]) for i in range(len(tokens) - width + 1)
    )


def cosine(a: Counter[str], b: Counter[str]) -> float:
    """Cosine similarity between two shingle-count vectors; 0 when either is empty."""
    if not a or not b:
        return 0.0
    dot = sum(count * b.get(shingle, 0) for shingle, count in a.items())
    if dot == 0:
        return 0.0
    norm_a = math.sqrt(sum(count * count for count in a.values()))
    norm_b = math.sqrt(sum(count * count for count in b.values()))
    return dot / (norm_a * norm_b)


def _note_text(record: NoteRecord) -> str:
    """The token stream a pair is compared over: title, tags, then body."""
    ref = record.ref
    parts = [ref.title, " ".join(ref.tags), record.body]
    return "\n".join(part for part in parts if part)


def _in_pool(record: NoteRecord) -> bool:
    """Pool membership: not a report note, not archived, not already merged."""
    ref = record.ref
    return ref.note_type != "report" and (ref.status or "") not in EXCLUDED_STATUSES


def find_pairs(
    records: Sequence[NoteRecord],
    threshold: float = DEFAULT_THRESHOLD,
    width: int = SHINGLE_WIDTH,
) -> list[DuplicatePair]:
    """Candidate near-duplicate pairs, most similar first.

    The pool excludes ``type: report`` and archived/merged notes, so a loser
    marked by an earlier apply never resurfaces as a candidate — no hidden
    state between runs.
    """
    pool = [record for record in records if _in_pool(record)]
    vectors = [shingles(_note_text(record), width) for record in pool]
    pairs: list[DuplicatePair] = []
    for (i, a), (j, b) in combinations(enumerate(pool), 2):
        similarity = cosine(vectors[i], vectors[j])
        if similarity >= threshold:
            pairs.append(
                DuplicatePair(
                    a=a.ref,
                    b=b.ref,
                    similarity=similarity,
                    shared_categories=[
                        category for category in a.categories if category in b.categories
                    ],
                )
            )
    pairs.sort(key=lambda pair: (-pair.similarity, pair.a.permalink, pair.b.permalink))
    return pairs


def pair_at(pairs: Sequence[DuplicatePair], index: int) -> DuplicatePair:
    """The pair at 1-based ``index``; raises ``DuplicatesError`` when out of range."""
    if 1 <= index <= len(pairs):
        return pairs[index - 1]
    raise DuplicatesError(
        f"no pair {index}: the store has {len(pairs)} candidate(s) — run 'brainbag duplicates find'"
    )


def resolve_pick(pair: DuplicatePair, pick: str) -> tuple[NoteRef, NoteRef] | None:
    """``(winner, loser)`` for pick 'a'/'b'; ``None`` for 'both' (nothing to merge)."""
    if pick == "both":
        return None
    if pick == "a":
        return pair.a, pair.b
    if pick == "b":
        return pair.b, pair.a
    raise ValueError(f"pick must be one of {', '.join(_PICKS)} — got {pick!r}")


@dataclass(frozen=True)
class MergePlan:
    """The exact, previewable effect of one merge — no write implied."""

    winner: NoteRef
    loser: NoteRef
    delta: list[FieldDelta]
    already_applied: bool


def plan_merge(
    loser: NoteRef,
    winner: NoteRef,
    current_status: str | None,
    current_merged_into: str | None,
) -> MergePlan:
    """The frontmatter delta marking ``loser`` merged into ``winner``.

    Raises ``DuplicatesError`` when the loser already carries a ``status``:
    the field is engine-managed, and a note merged into a different winner is
    never silently re-pointed.
    """
    if current_status == _MERGED_STATUS:
        if current_merged_into == winner.permalink:
            return MergePlan(winner=winner, loser=loser, delta=[], already_applied=True)
        raise DuplicatesError(
            f"refusing to merge '{loser.permalink}': it is already merged into "
            f"'{current_merged_into}' — un-merge it first by removing the two fields"
        )
    if current_status is not None:
        raise DuplicatesError(
            f"refusing to merge '{loser.permalink}': frontmatter already has "
            f"{STATUS_FIELD}: {current_status} — '{STATUS_FIELD}' is engine-managed"
        )
    delta = [
        FieldDelta(STATUS_FIELD, None, _MERGED_STATUS),
        FieldDelta(MERGED_INTO_FIELD, current_merged_into, winner.permalink),
    ]
    return MergePlan(winner=winner, loser=loser, delta=delta, already_applied=False)


@dataclass(frozen=True)
class MergeOutcome:
    """What ``apply_merge`` did — or would do, on a dry run."""

    winner: NoteRef | None
    loser: NoteRef | None
    delta: list[FieldDelta] = field(default_factory=list)
    written: bool = False  # a write actually happened
    kept_both: bool = False  # pick 'both': nothing to merge, nothing written
    already_applied: bool = False
    dry_run: bool = False


def apply_merge(
    root: Path,
    index: int,
    pick: str,
    *,
    threshold: float = DEFAULT_THRESHOLD,
    dry_run: bool = False,
) -> MergeOutcome:
    """Re-scan the store fresh, re-verify pair ``index``, then mark the loser.

    Nothing is carried over from any earlier find or preview — the scan, the
    on-disk re-verification of the loser, and the write all read current
    state. ``dry_run`` runs the full verification path and stops before the
    write. Pick ``both`` writes nothing by definition.
    """
    scan = read_store(root)
    pair = pair_at(find_pairs(scan.records, threshold=threshold), index)
    picked = resolve_pick(pair, pick)
    if picked is None:
        return MergeOutcome(winner=None, loser=None, kept_both=True, dry_run=dry_run)
    winner, loser = picked

    # Re-verify the loser against the file on disk, not the scan snapshot.
    current_status, current_merged_into, permalink_on_disk = _current_merge_fields(
        loser.path
    )
    if permalink_on_disk is not None and permalink_on_disk != loser.permalink:
        raise DuplicatesError(
            f"refusing to merge: {loser.path} now records permalink "
            f"'{permalink_on_disk}', expected '{loser.permalink}' — the store "
            "changed under us"
        )
    plan = plan_merge(loser, winner, current_status, current_merged_into)
    if plan.already_applied:
        return MergeOutcome(
            winner=winner,
            loser=loser,
            already_applied=True,
            dry_run=dry_run,
        )
    if not dry_run:
        _write_delta(loser.path, plan.delta, unarchive=False)
    return MergeOutcome(winner=winner, loser=loser, delta=plan.delta, dry_run=dry_run)


def _current_merge_fields(path: Path) -> tuple[str | None, str | None, str | None]:
    """Read the note's current ``status``, ``merged_into``, and ``permalink`` from disk."""
    lines = _frontmatter_lines(_decode(_read_bytes_checked(path)))
    if lines is None:
        return None, None, None
    return (
        _field_value(lines, STATUS_FIELD),
        _field_value(lines, MERGED_INTO_FIELD),
        _field_value(lines, "permalink"),
    )


def render_preview(
    pair: DuplicatePair,
    body_a: str,
    body_b: str,
    index: int,
    total: int,
    threshold: float,
    store_suffix: str = "",
) -> str:
    """Render one pair side by side; pure text, no store access.

    Ends with the exact ``apply`` commands for this pair — ``store_suffix``
    carries a `` --store <root>`` fragment when the store is not the default
    root, so the printed command is exact.
    """
    a, b = pair.a, pair.b
    lines = [
        f"Pair {index} of {total} · similarity {pair.similarity:.4f} (threshold {threshold:.2f})",
        "",
        f"  a  {a.title}  ({a.permalink})",
        f"     {a.path}",
        f"  b  {b.title}  ({b.permalink})",
        f"     {b.path}",
    ]
    if pair.shared_categories:
        lines.append(
            f"  shared [category] observations: {', '.join(pair.shared_categories)}"
        )
    lines.extend(
        [
            "",
            "  Frontmatter (union of canonical fields)",
            f"    {'field':<12}{'a':<36}b",
        ]
    )
    for field_name in _FRONTMATTER_FIELDS:
        lines.append(
            f"    {field_name:<12}{_frontmatter_value(a, field_name):<36}"
            f"{_frontmatter_value(b, field_name)}"
        )
    lines.extend(["", "  Body sections"])
    lines.extend(_section_lines(body_a, body_b))
    lines.extend(
        [
            "",
            "  Keep one:",
            f"    brainbag duplicates apply {index} --pick a{store_suffix}   # keeps '{a.title}'",
            f"    brainbag duplicates apply {index} --pick b{store_suffix}   # keeps '{b.title}'",
            "  Keep both (writes nothing):",
            f"    brainbag duplicates apply {index} --pick both{store_suffix}",
            "",
            "  The winner is untouched; the loser is marked status: merged +",
            "  merged_into and stays in the store (never deleted).",
        ]
    )
    return "\n".join(lines)


def _frontmatter_value(ref: NoteRef, field_name: str) -> str:
    if field_name == "title":
        return ref.title
    if field_name == "permalink":
        return ref.permalink
    if field_name == "type":
        return ref.note_type
    if field_name == "tags":
        return ", ".join(ref.tags) or "—"
    if field_name == "created":
        return _format_date(ref.created)
    return _format_date(ref.modified)


def _format_date(value: datetime | None) -> str:
    if value is None:
        return "—"
    if (value.hour, value.minute, value.second) == (0, 0, 0):
        return value.date().isoformat()
    return value.isoformat()


def _sections(body: str) -> dict[str, str]:
    """Markdown body split on ATX headings; text before the first heading is the preamble."""
    sections: dict[str, list[str]] = {"(preamble)": []}
    current = "(preamble)"
    for line in body.splitlines():
        if _HEADING.match(line):
            current = line.strip()
            sections[current] = []
        else:
            sections[current].append(line)
    return {name: "\n".join(lines).strip() for name, lines in sections.items()}


def _section_lines(body_a: str, body_b: str) -> list[str]:
    """Per-section comparison across the union of both bodies' sections."""
    sections_a = _sections(body_a)
    sections_b = _sections(body_b)
    names = list(sections_a) + [name for name in sections_b if name not in sections_a]
    report = []
    for name in names:
        if name in sections_a and name in sections_b:
            state = "identical" if sections_a[name] == sections_b[name] else "differs"
        else:
            state = "only in a" if name in sections_a else "only in b"
        report.append(f"    {name:<28} {state}")
    return report
