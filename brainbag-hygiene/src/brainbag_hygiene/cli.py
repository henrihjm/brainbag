"""`brainbag` command-line entry point.

Archive, freshness, and review subcommands ship here; duplicates,
contradictions, and report register in later PRs. All mutating commands
are dry-run by default and need an explicit ``--apply``.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

from brainbag_hygiene import __version__
from brainbag_hygiene.archive import (
    ArchiveError,
    ArchiveOutcome,
    ArchivePlan,
    FieldDelta,
    apply_archive,
    plan_archive,
)
from brainbag_hygiene.freshness import review_reason, score_store
from brainbag_hygiene.model import Bucket, FreshnessScore
from brainbag_hygiene.store import StoreScan, read_store

DEFAULT_STORE_ROOT = Path.home() / "basic-memory"
_BUCKETS: tuple[Bucket, ...] = ("fresh", "aging", "stale", "forgotten", "unknown")


def main(argv: list[str] | None = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)
    if args.command is None:
        parser.print_help()
        return 0
    handler: Callable[[argparse.Namespace], int] = _HANDLERS[args.command]
    return handler(args)


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="brainbag",
        description="Memory hygiene engine for the basic-memory store.",
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    subparsers = parser.add_subparsers(dest="command")
    _register_archive(subparsers)
    _register_freshness(subparsers)
    _register_review(subparsers)
    return parser


def _register_archive(subparsers: argparse._SubParsersAction[argparse.ArgumentParser]) -> None:
    archive = subparsers.add_parser(
        "archive",
        help="archive or unarchive a note via reversible frontmatter flags",
        description=(
            "Archive (or unarchive) a note. Dry-run by default: prints the exact "
            "frontmatter delta and writes nothing."
        ),
    )
    archive.add_argument("permalink", help="permalink of the note to archive")
    archive.add_argument("--apply", action="store_true", help="write the change (default: dry-run)")
    archive.add_argument(
        "--unarchive",
        action="store_true",
        help="remove the archive fields instead of adding them",
    )
    archive.add_argument(
        "--store",
        type=Path,
        default=None,
        help="store root (default: ~/basic-memory)",
    )


def _register_freshness(subparsers: argparse._SubParsersAction[argparse.ArgumentParser]) -> None:
    freshness = subparsers.add_parser(
        "freshness",
        help="score every scoreable note 0-100, worst first",
    )
    freshness.add_argument(
        "--store", type=Path, default=None, help="store root (default: ~/basic-memory)"
    )
    freshness.add_argument("--json", action="store_true", help="emit machine-readable JSON")
    freshness.add_argument(
        "--bucket", choices=_BUCKETS, help="show only notes in this bucket"
    )


def _register_review(subparsers: argparse._SubParsersAction[argparse.ArgumentParser]) -> None:
    review = subparsers.add_parser(
        "review",
        help="list stale and forgotten notes, worst first, with a reason each",
    )
    review.add_argument(
        "--store", type=Path, default=None, help="store root (default: ~/basic-memory)"
    )


def _cmd_archive(args: argparse.Namespace) -> int:
    root = (args.store or DEFAULT_STORE_ROOT).expanduser()
    today = datetime.now(UTC).date()
    try:
        scan = read_store(root)
        plan = plan_archive(scan, args.permalink, unarchive=args.unarchive, today=today)
        if args.apply:
            outcome = apply_archive(root, args.permalink, unarchive=args.unarchive, today=today)
            _print_apply(plan, outcome)
        else:
            _print_plan(plan)
    except ArchiveError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    except FileNotFoundError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    return 0


def _freshness_command(args: argparse.Namespace) -> int:
    scan = _read_scan((args.store or DEFAULT_STORE_ROOT).expanduser())
    if scan is None:
        return 1
    scores = score_store(scan)
    shown = [s for s in scores if args.bucket is None or s.bucket == args.bucket]

    if args.json:
        print(json.dumps([_json_row(s) for s in shown], indent=2, sort_keys=True))
        return 0

    if not shown:
        print("no notes scored" if args.bucket is None else f"no {args.bucket} notes")
        return 0
    for score in sorted(shown, key=lambda s: (s.score, s.ref.permalink)):
        print(f"{score.score:>5}  {score.bucket:<9}  {score.ref.permalink}")
    _print_distribution(scores)
    return 0


def _review_command(args: argparse.Namespace) -> int:
    scan = _read_scan((args.store or DEFAULT_STORE_ROOT).expanduser())
    if scan is None:
        return 1
    queue = [s for s in score_store(scan) if s.bucket in ("stale", "forgotten")]
    queue.sort(key=lambda s: (s.score, s.ref.permalink))

    if not queue:
        print("nothing needs review — no stale or forgotten notes")
        return 0
    for score in queue:
        print(
            f"{score.ref.permalink} [{score.bucket} {score.score}/100] {review_reason(score.ref)}"
        )
    forgotten = sum(1 for s in queue if s.bucket == "forgotten")
    print(
        f"\n{len(queue)} notes need review: "
        f"{forgotten} forgotten, {len(queue) - forgotten} stale"
    )
    return 0


def _read_scan(store: Path) -> StoreScan | None:
    """Read the store, or complain on stderr and return ``None`` when absent."""
    try:
        return read_store(store)
    except FileNotFoundError:
        print(f"brainbag: store not found: {store}", file=sys.stderr)
        return None


def _print_plan(plan: ArchivePlan) -> None:
    if plan.already_applied:
        print(_already_message(plan))
        return
    verb = "unarchive" if plan.unarchive else "archive"
    print(f"Would {verb} '{plan.ref.permalink}' (dry-run — nothing written).")
    print(f"  file: {plan.ref.path}")
    print()
    print("Frontmatter delta:")
    for line in _delta_lines(plan.delta):
        print(f"  {line}")
    if plan.dangling_inbound:
        print()
        print(
            f"{plan.dangling_inbound} inbound wikilink(s) would become dangling links "
            "(reported in future scans, never rewritten)."
        )
    print()
    flags = "--unarchive --apply" if plan.unarchive else "--apply"
    print(f"Run again with {flags} to {verb}.")


def _print_apply(plan: ArchivePlan, outcome: ArchiveOutcome) -> None:
    if not outcome.written:
        print(_already_message(plan))
        return
    verb = "Unarchived" if outcome.unarchive else "Archived"
    print(f"{verb} '{outcome.ref.permalink}'.")
    print()
    print("Frontmatter delta:")
    for line in _delta_lines(outcome.delta):
        print(f"  {line}")


def _already_message(plan: ArchivePlan) -> str:
    if plan.unarchive:
        return f"'{plan.ref.permalink}' is not archived — nothing to unarchive."
    since = f" since {plan.current_archived}" if plan.current_archived else ""
    return f"'{plan.ref.permalink}' is already archived{since} — nothing to do."


def _delta_lines(delta: list[FieldDelta]) -> list[str]:
    lines: list[str] = []
    for change in delta:
        if change.old is None:
            lines.append(f"+ {change.field}: {change.new}")
        elif change.new is None:
            lines.append(f"- {change.field}: {change.old}")
        else:
            lines.append(f"~ {change.field}: {change.old} -> {change.new}")
    return lines


def _print_distribution(scores: list[FreshnessScore]) -> None:
    counts = dict.fromkeys(_BUCKETS, 0)
    for score in scores:
        counts[score.bucket] += 1
    summary = ", ".join(f"{count} {bucket}" for bucket, count in counts.items() if count)
    noun = "note" if len(scores) == 1 else "notes"
    print(f"\n{len(scores)} {noun} scored: {summary}")


def _json_row(score: FreshnessScore) -> dict[str, object]:
    return {
        "permalink": score.ref.permalink,
        "title": score.ref.title,
        "path": str(score.ref.path),
        "score": score.score,
        "bucket": score.bucket,
        "basis": dict(score.basis),
    }


_HANDLERS: dict[str, Callable[[argparse.Namespace], int]] = {
    "archive": _cmd_archive,
    "freshness": _freshness_command,
    "review": _review_command,
}
