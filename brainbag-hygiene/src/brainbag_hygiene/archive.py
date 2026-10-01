# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

"""Reversible archive flow: frontmatter flags, never file moves.

Archiving writes two frontmatter fields (``status: archived`` and
``archived: <ISO date>``) and leaves everything else untouched — the file
stays where it is and its permalink and every ``[[wikilink]]`` survive
byte-identically, so basic-memory's sync re-indexes a content change, not
a path change. Unarchiving removes the same two fields; a note archived and
then unarchived is byte-for-byte what it was.

Every mutation is previewable first: ``plan_archive`` computes the exact
frontmatter delta and writes nothing. ``apply_archive`` re-reads the note
from disk and re-verifies the guard conditions immediately before writing,
so no stale in-memory state is ever trusted. The engine never deletes a
note and never rewrites an inbound ``[[wikilink]]`` — links to archived
notes become reportable dangling links (surfaced in the plan and the weekly
report) instead.

Guard rails:

- ``status`` is an engine-managed field. Notes whose frontmatter already
  carries a status the engine did not write (``merged`` in particular) are
  refused, never overwritten.
- Merged notes are entirely off-limits to this flow: unarchiving one would
  orphan its ``merged_into`` pointer.
- A write that would leave an empty frontmatter block collapses the block
  instead — an empty ``---``/``---`` pair is unparseable YAML frontmatter.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime
from difflib import get_close_matches
from pathlib import Path

from brainbag_hygiene.model import NoteRecord, NoteRef
from brainbag_hygiene.store import StoreScan, read_store

STATUS_FIELD = "status"
ARCHIVED_FIELD = "archived"
_ARCHIVED_STATUS = "archived"
_MERGED_STATUS = "merged"
_FENCE = "---"
_BOM = b"\xef\xbb\xbf"


class ArchiveError(Exception):
    """The archive flow refuses a change or cannot find its target; store untouched."""


@dataclass(frozen=True)
class FieldDelta:
    """One frontmatter field change: added (old None), removed (new None), or replaced."""

    field: str
    old: str | None
    new: str | None


@dataclass(frozen=True)
class ArchivePlan:
    """The exact delta archiving (or unarchiving) would make — no write implied."""

    ref: NoteRef
    unarchive: bool
    delta: list[FieldDelta]
    dangling_inbound: int  # inbound wikilinks that become reportable dangling links
    already_applied: bool  # requested state already holds; applying is a no-op
    current_status: str | None
    current_archived: str | None


@dataclass(frozen=True)
class ArchiveOutcome:
    """What ``apply_archive`` actually did."""

    ref: NoteRef
    unarchive: bool
    written: bool
    delta: list[FieldDelta]


def plan_archive(
    scan: StoreScan, permalink: str, *, unarchive: bool = False, today: date | None = None
) -> ArchivePlan:
    """Compute the frontmatter delta for archiving ``permalink``; writes nothing.

    Raises ``ArchiveError`` for an unknown permalink or a note the flow must
    not touch (``status: merged`` or a foreign ``status`` value).
    """
    record = _find_record(scan, permalink)
    status, archived = _current_fields(record.ref.path)
    delta, already = _delta_for(record.ref, status, archived, unarchive, _today(today))
    return ArchivePlan(
        ref=record.ref,
        unarchive=unarchive,
        delta=delta,
        dangling_inbound=0 if unarchive else record.ref.inbound_links,
        already_applied=already,
        current_status=status,
        current_archived=archived,
    )


def apply_archive(
    root: Path, permalink: str, *, unarchive: bool = False, today: date | None = None
) -> ArchiveOutcome:
    """Re-scan the store fresh, re-verify the plan, then write the delta.

    Nothing is carried over from any earlier plan — the scan, the guard
    checks, and the write all read current disk state, so re-runs are safe
    and idempotent. Returns ``written=False`` when the requested state
    already holds; that no-op is by design, not an error.
    """
    scan = read_store(root)
    plan = plan_archive(scan, permalink, unarchive=unarchive, today=_today(today))
    if plan.already_applied or not plan.delta:
        return ArchiveOutcome(ref=plan.ref, unarchive=unarchive, written=False, delta=[])
    _write_delta(plan.ref.path, plan.delta, unarchive=unarchive)
    return ArchiveOutcome(ref=plan.ref, unarchive=unarchive, written=True, delta=plan.delta)


def _find_record(scan: StoreScan, permalink: str) -> NoteRecord:
    matches = [record for record in scan.records if record.ref.permalink == permalink]
    if len(matches) > 1:
        raise ArchiveError(
            f"permalink '{permalink}' is ambiguous — {len(matches)} notes share it; "
            "the archive flow needs one target"
        )
    if matches:
        return matches[0]
    similar = get_close_matches(permalink, [r.ref.permalink for r in scan.records], n=3)
    hint = f" (similar permalinks: {', '.join(similar)})" if similar else ""
    raise ArchiveError(f"no note with permalink '{permalink}' in the store{hint}")


def _delta_for(
    ref: NoteRef,
    status: str | None,
    archived: str | None,
    unarchive: bool,
    today: date,
) -> tuple[list[FieldDelta], bool]:
    if unarchive:
        return _unarchive_delta(ref, status, archived)
    return _archive_delta(ref, status, archived, today)


def _archive_delta(
    ref: NoteRef, status: str | None, archived: str | None, today: date
) -> tuple[list[FieldDelta], bool]:
    if status == _ARCHIVED_STATUS:
        return [], True  # re-apply is a no-op; the original archived date is kept
    if status is not None:
        raise ArchiveError(
            f"refusing to archive '{ref.permalink}': frontmatter already has "
            f"{STATUS_FIELD}: {status} — '{STATUS_FIELD}' is engine-managed"
        )
    delta = [FieldDelta(STATUS_FIELD, None, _ARCHIVED_STATUS)]
    if archived is None:
        delta.append(FieldDelta(ARCHIVED_FIELD, None, today.isoformat()))
    else:  # a stale archived date without the status flag — replace it
        delta.append(FieldDelta(ARCHIVED_FIELD, archived, today.isoformat()))
    return delta, False


def _unarchive_delta(
    ref: NoteRef, status: str | None, archived: str | None
) -> tuple[list[FieldDelta], bool]:
    if status == _MERGED_STATUS:
        raise ArchiveError(
            f"refusing to unarchive '{ref.permalink}': the note is merged, not archived "
            f"({STATUS_FIELD}: {status}) — removing the fields would orphan its merge pointer"
        )
    delta: list[FieldDelta] = []
    if status == _ARCHIVED_STATUS:
        delta.append(FieldDelta(STATUS_FIELD, _ARCHIVED_STATUS, None))
    if archived is not None:
        delta.append(FieldDelta(ARCHIVED_FIELD, archived, None))
    return delta, not delta  # nothing to remove → already unarchived


def _today(today: date | None) -> date:
    return today if today is not None else datetime.now(UTC).date()


def _current_fields(path: Path) -> tuple[str | None, str | None]:
    """Read the note's current ``status`` and ``archived`` values from disk."""
    lines = _frontmatter_lines(_decode(_read_bytes_checked(path)))
    if lines is None:
        return None, None
    return _field_value(lines, STATUS_FIELD), _field_value(lines, ARCHIVED_FIELD)


def _write_delta(path: Path, delta: list[FieldDelta], *, unarchive: bool) -> None:
    """Apply the delta to the file, preserving every other byte.

    Guards are re-checked against the file's current bytes: state that changed
    between the plan and this write aborts the write instead of racing it.
    Line endings (CRLF when present) and a leading BOM are preserved, so an
    unarchive restores the exact prior bytes.
    """
    raw = _read_bytes_checked(path)
    had_bom = raw.startswith(_BOM)
    uses_crlf = b"\r\n" in raw
    lines = _decode(raw).split("\n")
    if lines and lines[0].rstrip() == _FENCE:
        new_text = _update_frontmatter(lines, delta, unarchive=unarchive, path=path)
    else:
        new_text = _prepend_frontmatter(lines, delta, path=path)
    data = new_text.encode("utf-8")
    if uses_crlf:
        data = data.replace(b"\n", b"\r\n")
    try:
        path.write_bytes(_BOM + data if had_bom else data)
    except OSError as problem:
        raise ArchiveError(f"cannot write {path}: {problem}") from problem


def _update_frontmatter(
    lines: list[str], delta: list[FieldDelta], *, unarchive: bool, path: Path
) -> str:
    close = _closing_fence(lines)
    if close is None:
        raise ArchiveError(f"refusing to write {path}: frontmatter fence is never closed")
    frontmatter = lines[1:close]
    status = _field_value(frontmatter, STATUS_FIELD)
    if status == _MERGED_STATUS or (not unarchive and status not in (None, _ARCHIVED_STATUS)):
        raise ArchiveError(
            f"refusing to write {path}: {STATUS_FIELD} is now '{status}' — changed "
            "between plan and write, and the field is engine-managed"
        )
    updated = list(frontmatter)
    for change in delta:
        updated = _apply_change(updated, change)
    if unarchive and not any(line.strip() for line in updated):
        return _collapse_frontmatter(lines, close)
    return "\n".join([lines[0], *updated, lines[close], *lines[close + 1 :]])


def _prepend_frontmatter(lines: list[str], delta: list[FieldDelta], *, path: Path) -> str:
    """Build a frontmatter block for a note that had none — archive-only."""
    additions = [f"{change.field}: {change.new}" for change in delta if change.new is not None]
    if len(additions) != len(delta):  # removals pending but the block vanished
        raise ArchiveError(
            f"refusing to write {path}: the note lost its frontmatter between plan and write"
        )
    return "\n".join([_FENCE, *additions, _FENCE, "", *lines])


def _collapse_frontmatter(lines: list[str], close: int) -> str:
    """Drop an emptied frontmatter block (plus the blank line after it, if any)."""
    body_start = close + 1
    if body_start < len(lines) and lines[body_start] == "":
        body_start += 1
    return "\n".join(lines[body_start:])


def _apply_change(frontmatter: list[str], change: FieldDelta) -> list[str]:
    """Apply one field change: replace in place, append at the end, or drop."""
    index = _find_field(frontmatter, change.field)
    if change.new is None:
        if index is not None:
            del frontmatter[index]
        return frontmatter
    line = f"{change.field}: {change.new}"
    if index is not None:
        frontmatter[index] = line
    else:
        frontmatter.append(line)
    return frontmatter


def _closing_fence(lines: list[str]) -> int | None:
    """Index of the closing ``---`` fence, or None when there is no frontmatter block."""
    if not lines or lines[0].rstrip() != _FENCE:
        return None
    for index in range(1, len(lines)):
        if lines[index].rstrip() == _FENCE:
            return index
    return None


def _frontmatter_lines(text: str) -> list[str] | None:
    close = _closing_fence(text.split("\n"))
    if close is None:
        return None
    return text.split("\n")[1:close]


def _find_field(frontmatter: list[str], field_name: str) -> int | None:
    for index, line in enumerate(frontmatter):
        if _line_key(line) == field_name:
            return index
    return None


def _field_value(frontmatter: list[str], field_name: str) -> str | None:
    index = _find_field(frontmatter, field_name)
    if index is None:
        return None
    _, _, raw = frontmatter[index].partition(":")
    return raw.strip()


def _line_key(line: str) -> str:
    return line.split(":", 1)[0].strip().strip("\"'")


def _read_bytes_checked(path: Path) -> bytes:
    try:
        raw = path.read_bytes()
    except OSError as problem:
        raise ArchiveError(f"cannot read {path}: {problem}") from problem
    try:
        raw.decode("utf-8-sig")
    except UnicodeDecodeError as problem:
        raise ArchiveError(f"cannot rewrite {path}: not valid UTF-8 ({problem})") from problem
    return raw


def _decode(raw: bytes) -> str:
    return raw.decode("utf-8-sig").replace("\r\n", "\n")
