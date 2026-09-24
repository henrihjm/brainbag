"""Read the basic-memory Markdown store directly.

Lenient by design: a note the parser cannot fully trust is reported in
``StoreScan.errors`` and the run continues — one malformed note never fails a
scan. Dates are never fabricated: frontmatter dates absent from a note surface
as ``None``.

Conventions pinned here:

- Dates normalize to naive UTC (timezone-aware values are converted;
  date-only values become midnight), so later scoring can compare them.
- ``updated`` is accepted as a deprecated alias for ``modified`` and emits an
  ``UpdatedAliasWarning``; when both fields are present ``modified`` wins.
- A missing ``permalink`` derives one kebab-case from the title (basic-memory
  itself derives permalinks when front matter omits them); a missing ``title``
  falls back to the filename stem.
- ``[[wikilinks]]`` resolve against a note's permalink, title, or filename
  stem, case-insensitively — the same three aliases basic-memory resolves.
  A link target matching more than one note counts for nobody. Repeated links
  to the same note from one source count once. Self-links never count.
- ``status`` is the note's lifecycle flag (``archived``, ``merged``); hygiene
  scoring pools exclude those notes. It is surfaced raw — no vocabulary is
  enforced here.
"""

from __future__ import annotations

import re
import warnings
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

import yaml

from brainbag_hygiene.model import NoteRecord, NoteRef

_FRONTMATTER_FENCE = "---"
_WIKILINK = re.compile(r"\[\[([^\[\]]+)\]\]")
_OBSERVATION = re.compile(r"^\s*-\s+\[([^\[\]]+)\]", re.MULTILINE)
_KEBAB_CLEAN = re.compile(r"[^a-z0-9]+")


class UpdatedAliasWarning(UserWarning):
    """Frontmatter used the deprecated ``updated`` field instead of ``modified``."""


class _MalformedFrontmatter(Exception):
    """Internal: a note's frontmatter block exists but cannot be trusted."""


@dataclass(frozen=True)
class ScanIssue:
    """A per-note problem collected during a store scan; never fatal."""

    path: Path
    problem: str


@dataclass(frozen=True)
class StoreScan:
    """One read pass over a store: parsed notes plus collected issues."""

    root: Path
    records: list[NoteRecord]
    errors: list[ScanIssue]

    def refs(self) -> list[NoteRef]:
        return [record.ref for record in self.records]


@dataclass(eq=False)
class _ParsedNote:
    """Internal parse result; hashable by identity for link counting."""

    permalink: str
    path: Path
    title: str
    note_type: str
    created: datetime | None
    modified: datetime | None
    status: str | None = None
    tags: list[str] = field(default_factory=list)
    body: str = ""
    categories: list[str] = field(default_factory=list)


def read_store(root: Path) -> StoreScan:
    """Read every markdown note under ``root`` into a ``StoreScan``.

    Raises ``FileNotFoundError`` when the root is not a directory — a missing
    store must not silently scan as an empty healthy store.
    """
    root = root.expanduser().resolve()
    if not root.is_dir():
        raise FileNotFoundError(f"store root is not a directory: {root}")

    notes = sorted(
        (path for path in root.rglob("*.md") if not _is_hidden(path, root)),
        key=lambda path: str(path.relative_to(root)),
    )

    errors: list[ScanIssue] = []
    parsed: list[_ParsedNote] = []
    for path in notes:
        try:
            text = path.read_text(encoding="utf-8-sig", errors="replace")
        except OSError as problem:
            errors.append(ScanIssue(path, f"unreadable: {problem}"))
            continue
        try:
            note, note_issues = _parse_note(path, text)
        except _MalformedFrontmatter as problem:
            errors.append(ScanIssue(path, str(problem)))
            continue
        parsed.append(note)
        errors.extend(note_issues)

    inbound = _inbound_link_counts(parsed)
    records = [_to_record(note, inbound.get(note, 0)) for note in parsed]
    return StoreScan(root=root, records=records, errors=errors)


def _is_hidden(path: Path, root: Path) -> bool:
    """True when any directory between the root and the file is dot-prefixed."""
    return any(part.startswith(".") for part in path.relative_to(root).parts[:-1])


def _parse_note(path: Path, text: str) -> tuple[_ParsedNote, list[ScanIssue]]:
    """Parse one note. Raises ``_MalformedFrontmatter`` when the frontmatter
    block itself is untrustworthy; smaller oddities come back as issues."""
    issues: list[ScanIssue] = []
    frontmatter, body = _split_frontmatter(text)

    meta: dict[str, Any] = {}
    if frontmatter is not None:
        try:
            loaded = yaml.safe_load(frontmatter)
        except yaml.YAMLError as problem:
            raise _MalformedFrontmatter(f"unparseable YAML frontmatter: {problem}") from problem
        if not isinstance(loaded, dict):
            raise _MalformedFrontmatter(
                f"frontmatter is {type(loaded).__name__}, expected a mapping"
            )
        meta = loaded

    title = _stringify(meta.get("title")) or path.stem
    permalink = _stringify(meta.get("permalink")) or _kebab(title) or "note"
    modified_raw = _canonical_modified(meta, path)
    return (
        _ParsedNote(
            permalink=permalink,
            path=path,
            title=title,
            note_type=_stringify(meta.get("type")) or "note",
            created=_parse_date_field(path, "created", meta.get("created"), issues),
            modified=_parse_date_field(path, "modified", modified_raw, issues),
            status=_stringify(meta.get("status")) or None,
            tags=_parse_tags(meta.get("tags")),
            body=body,
            categories=_observation_categories(body),
        ),
        issues,
    )


def _canonical_modified(meta: dict[str, Any], path: Path) -> Any:
    """Resolve ``modified`` against the deprecated ``updated`` alias."""
    modified = meta.get("modified")
    updated = meta.get("updated")
    if updated is None:
        return modified
    warnings.warn(
        f"{path}: frontmatter uses 'updated', the deprecated alias for 'modified'",
        UpdatedAliasWarning,
        stacklevel=3,
    )
    return modified if modified is not None else updated


def _split_frontmatter(text: str) -> tuple[str | None, str]:
    """Split a note into ``(frontmatter, body)``; frontmatter is ``None`` when
    the note has no frontmatter block. Raises for an unclosed fence."""
    lines = text.split("\n")
    if lines[0].rstrip() != _FRONTMATTER_FENCE:
        return None, text
    for index in range(1, len(lines)):
        if lines[index].rstrip() == _FRONTMATTER_FENCE:
            return "\n".join(lines[1:index]), "\n".join(lines[index + 1 :])
    raise _MalformedFrontmatter("frontmatter fence is never closed")


def _parse_date_field(
    path: Path, field_name: str, value: Any, issues: list[ScanIssue]
) -> datetime | None:
    try:
        return _parse_date(value)
    except ValueError:
        issues.append(ScanIssue(path, f"unparseable '{field_name}' date: {value!r}"))
        return None


def _parse_date(value: Any) -> datetime | None:
    """Parse a frontmatter date value; ``None`` passes through untouched."""
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
    if isinstance(value, datetime):
        return _normalize(value)
    if isinstance(value, date):
        return datetime(value.year, value.month, value.day)
    if isinstance(value, str):
        return _normalize(datetime.fromisoformat(value.strip()))
    raise ValueError(f"unsupported date value: {value!r}")


def _normalize(value: datetime) -> datetime:
    if value.tzinfo is not None:
        return value.astimezone(UTC).replace(tzinfo=None)
    return value


def _parse_tags(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        tags = [value]
    elif isinstance(value, (list, tuple)):
        tags = [str(item) for item in value if item is not None]
    else:
        tags = [str(value)]
    return [tag for tag in (item.strip() for item in tags) if tag]


def _observation_categories(body: str) -> list[str]:
    """``[category]`` names from observation lines, deduplicated in order.

    Checkbox task lines (``- [ ] task``, ``- [x] done``) are tasks, not
    observations, and are excluded.
    """
    seen: list[str] = []
    for match in _OBSERVATION.finditer(body):
        category = _clean_category(match.group(1))
        if category and category not in seen:
            seen.append(category)
    return seen


def _clean_category(raw: str) -> str | None:
    category = raw.strip()
    if not category or category.lower() == "x" or re.search(r"\s", category):
        return None
    return category


def _wikilink_targets(body: str) -> list[str]:
    """Raw link targets from ``[[note]]``/``[[note|alias]]``/``[[note#head]]``."""
    targets = []
    for match in _WIKILINK.finditer(body):
        target = match.group(1).split("|", 1)[0].split("#", 1)[0].strip()
        if target:
            targets.append(target)
    return targets


def _inbound_link_counts(notes: list[_ParsedNote]) -> dict[_ParsedNote, int]:
    """Count, per note, the distinct other notes that link to it."""
    index: dict[str, list[_ParsedNote]] = {}
    for note in notes:
        for key in _alias_keys(note):
            index.setdefault(key, []).append(note)

    counts: dict[_ParsedNote, int] = {}
    for note in notes:
        for target in dict.fromkeys(_wikilink_targets(note.body)):
            resolved = _resolve(index, target)
            if resolved is not None and resolved is not note:
                counts[resolved] = counts.get(resolved, 0) + 1
    return counts


def _alias_keys(note: _ParsedNote) -> list[str]:
    keys = [note.permalink, note.title, note.path.stem]
    return [_normalize_key(key) for key in dict.fromkeys(keys) if key]


def _normalize_key(text: str) -> str:
    return text.strip().lower()


def _resolve(index: dict[str, list[_ParsedNote]], target: str) -> _ParsedNote | None:
    candidates = index.get(_normalize_key(target))
    if not candidates or len(candidates) > 1:
        return None  # dangling or ambiguous targets count for nobody
    return candidates[0]


def _to_record(note: _ParsedNote, inbound_links: int) -> NoteRecord:
    ref = NoteRef(
        permalink=note.permalink,
        path=note.path,
        title=note.title,
        note_type=note.note_type,
        created=note.created,
        modified=note.modified,
        inbound_links=inbound_links,
        tags=list(note.tags),
        status=note.status,
    )
    return NoteRecord(ref=ref, body=note.body, categories=list(note.categories))


def _stringify(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        return value.strip()
    return str(value).strip()


def _kebab(text: str) -> str:
    return _KEBAB_CLEAN.sub("-", text.lower()).strip("-")
