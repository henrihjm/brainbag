"""Freshness scoring: a decay curve over frontmatter dates, rescued by links.

Every scored note gets an auditable 0-100 ``FreshnessScore`` — the ``basis``
dict reconstructs the arithmetic, so no score is ever magic. The curve decays
over ``modified`` (falling back to ``created``); when neither frontmatter date
exists the note is bucketed ``unknown`` and listed as such rather than scored,
because a file's mtime reflects the last checkout, not use.

Inbound wikilinks rescue the score: a note other notes still point at is in
use regardless of age. Scoring pools exclude archived notes, merged notes, and
engine-generated ``type: report`` notes — settled content is not stale content.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime

from brainbag_hygiene.model import Bucket, FreshnessScore, NoteRef
from brainbag_hygiene.store import StoreScan

#: Frontmatter ``status`` values that settle a note out of every scoring pool.
EXCLUDED_STATUSES = frozenset({"archived", "merged"})

#: The note ``type`` the engine itself generates; never joins a scoring pool.
REPORT_TYPE = "report"

#: Points added per distinct inbound wikilink, capped at ``LINK_RESCUE_CAP``:
#: three distinct inbound links hit the cap, and beyond that links stop paying.
LINK_RESCUE_POINTS = 10.0
LINK_RESCUE_CAP = 30.0

SCORE_FLOOR = 0
SCORE_CEILING = 100


@dataclass(frozen=True)
class FreshnessConfig:
    """Tunables for the decay curve.

    ``half_life_days`` is the spec default of 90: every 90 days since the
    decay date, a note keeps half its remaining score. ``type_weights``
    multiplies the decayed base per note ``type`` — keys are lowercase, an
    unlisted type weighs 1.0 — e.g. ``{"decision": 1.2}`` lets decisions age
    slower than the calendar suggests.
    """

    half_life_days: float = 90.0
    type_weights: dict[str, float] = field(default_factory=dict)


def is_scored(ref: NoteRef) -> bool:
    """The pool predicate: archived, merged, and report notes never score."""
    if ref.note_type.lower() == REPORT_TYPE:
        return False
    return (ref.status or "").lower() not in EXCLUDED_STATUSES


def decay_date(ref: NoteRef) -> datetime | None:
    """The date the curve runs over: ``modified``, falling back to ``created``.

    ``None`` means no frontmatter date exists — file mtime is deliberately
    not consulted; a checkout is not a use.
    """
    return ref.modified or ref.created


def score_note(
    ref: NoteRef,
    config: FreshnessConfig | None = None,
    *,
    now: datetime | None = None,
) -> FreshnessScore:
    """Score one note on the decay curve with link rescue.

    Does not apply pool exclusions — gate with :func:`is_scored` or use
    :func:`score_store`, which scores only the scoreable pool. ``now`` is
    injectable for deterministic tests; naive UTC is assumed, matching the
    store reader's date normalization.
    """
    config = config or FreshnessConfig()
    dated = decay_date(ref)
    if dated is None:
        # No frontmatter date: no honest score exists, so none is fabricated.
        # The bucket carries the meaning; ``score`` 0 is a placeholder, not a
        # judgment.
        return FreshnessScore(ref=ref, score=SCORE_FLOOR, bucket="unknown", basis={})

    moment = now or datetime.now(UTC).replace(tzinfo=None)
    days = (moment - dated).total_seconds() / 86400.0
    base = 100.0 * 0.5 ** (days / config.half_life_days)
    type_weight = config.type_weights.get(ref.note_type.lower(), 1.0)
    weighted_base = min(float(SCORE_CEILING), base * type_weight)
    link_rescue = min(LINK_RESCUE_CAP, LINK_RESCUE_POINTS * ref.inbound_links)
    score = max(SCORE_FLOOR, min(SCORE_CEILING, round(weighted_base + link_rescue)))
    return FreshnessScore(
        ref=ref,
        score=score,
        bucket=bucket_for(score),
        basis={
            # The age of the decay date — ``modified`` when present, else
            # ``created``; the review reason names which one was used.
            "days_since_modified": days,
            "base_score": weighted_base,
            "link_rescue": link_rescue,
            "type_weight": type_weight,
        },
    )


def bucket_for(score: int) -> Bucket:
    """Map a score to its bucket: fresh ≥70, aging 40-69, stale 15-39,
    forgotten <15."""
    if score >= 70:
        return "fresh"
    if score >= 40:
        return "aging"
    if score >= 15:
        return "stale"
    return "forgotten"


def score_store(
    scan: StoreScan,
    config: FreshnessConfig | None = None,
    *,
    now: datetime | None = None,
) -> list[FreshnessScore]:
    """Score the store's scoreable pool.

    Archived, merged, report, and unparsed notes are simply absent from the
    result — a pool is "everything still in play", not a judgment on them.
    """
    return [score_note(ref, config, now=now) for ref in scan.refs() if is_scored(ref)]


def review_reason(ref: NoteRef, *, now: datetime | None = None) -> str:
    """One plain line on why a note ranks where it does, e.g.
    ``last modified 214 days ago · 0 inbound links``."""
    moment = now or datetime.now(UTC).replace(tzinfo=None)
    if ref.modified is not None:
        date_line = f"last modified {_days_ago(ref.modified, moment)}"
    elif ref.created is not None:
        date_line = f"created {_days_ago(ref.created, moment)}, never modified"
    else:
        date_line = "no frontmatter dates"
    links = ref.inbound_links
    link_line = f"{links} inbound link{'s' if links != 1 else ''}"
    return f"{date_line} · {link_line}"


def _days_ago(past: datetime, now: datetime) -> str:
    days = max(0, round((now - past).total_seconds() / 86400.0))
    return f"{days} day{'s' if days != 1 else ''} ago"
