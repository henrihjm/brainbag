"""`brainbag` command-line entry point.

The archive and duplicates subcommands ship here; freshness, review,
contradictions, and report register in later PRs. Mutating commands are
dry-run by default or need an explicit ``--apply``/``apply`` step.
"""

from __future__ import annotations

import argparse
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
from brainbag_hygiene.duplicates import (
    DEFAULT_THRESHOLD,
    DuplicatesError,
    apply_merge,
    find_pairs,
    pair_at,
    render_preview,
)
from brainbag_hygiene.store import read_store

DEFAULT_STORE_ROOT = Path.home() / "basic-memory"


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
    _register_duplicates(subparsers)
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


def _register_duplicates(subparsers: argparse._SubParsersAction[argparse.ArgumentParser]) -> None:
    duplicates = subparsers.add_parser(
        "duplicates",
        help="find near-duplicate notes; preview and apply merges",
        description=(
            "Find near-duplicate notes and merge them. find lists candidate pairs; "
            "preview renders one pair side by side and writes nothing; apply marks "
            "the loser 'status: merged' + 'merged_into' — the loser stays in the "
            "store and the winner is untouched."
        ),
    )
    duplicates_sub = duplicates.add_subparsers(dest="duplicates_command", required=True)

    def add_common(parser_: argparse.ArgumentParser) -> None:
        parser_.add_argument(
            "--store",
            type=Path,
            default=None,
            help="store root (default: ~/basic-memory)",
        )
        parser_.add_argument(
            "--threshold",
            type=float,
            default=DEFAULT_THRESHOLD,
            help="shingle-similarity threshold, 0-1 (default: %(default)s)",
        )

    find_parser = duplicates_sub.add_parser(
        "find", help="list candidate pairs, most similar first"
    )
    add_common(find_parser)

    preview_parser = duplicates_sub.add_parser(
        "preview", help="render one pair side by side; writes nothing"
    )
    preview_parser.add_argument(
        "index", type=int, metavar="n", help="pair number from 'duplicates find'"
    )
    add_common(preview_parser)

    apply_parser = duplicates_sub.add_parser(
        "apply", help="merge pair n: mark the loser, keep the winner untouched"
    )
    apply_parser.add_argument(
        "index", type=int, metavar="n", help="pair number from 'duplicates find'"
    )
    apply_parser.add_argument(
        "--pick",
        required=True,
        choices=("a", "b", "both"),
        help="which note survives; 'both' writes nothing",
    )
    apply_parser.add_argument(
        "--dry-run",
        action="store_true",
        help="print the exact frontmatter delta and write nothing",
    )
    add_common(apply_parser)


def _cmd_duplicates(args: argparse.Namespace) -> int:
    root = (args.store or DEFAULT_STORE_ROOT).expanduser()
    try:
        if args.duplicates_command == "find":
            return _duplicates_find(root, threshold=args.threshold)
        if args.duplicates_command == "preview":
            return _duplicates_preview(root, index=args.index, threshold=args.threshold)
        return _duplicates_apply(root, args, threshold=args.threshold)
    except DuplicatesError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    except FileNotFoundError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1


def _duplicates_find(root: Path, *, threshold: float) -> int:
    scan = read_store(root)
    pairs = find_pairs(scan.records, threshold=threshold)
    if scan.errors:
        print(
            f"warning: {len(scan.errors)} note(s) could not be parsed and were skipped",
            file=sys.stderr,
        )
    if not pairs:
        print(f"No duplicate candidates above {threshold:.2f} across {len(scan.records)} note(s).")
        return 0
    for number, pair in enumerate(pairs, 1):
        shared = ", ".join(pair.shared_categories) if pair.shared_categories else "none"
        print(f"{number}. similarity {pair.similarity:.4f}  '{pair.a.title}' ({pair.a.permalink})")
        print(f"     vs '{pair.b.title}' ({pair.b.permalink})   shared [category]: {shared}")
    print()
    print("Next: brainbag duplicates preview <n>")
    return 0


def _duplicates_preview(root: Path, *, index: int, threshold: float) -> int:
    scan = read_store(root)
    pairs = find_pairs(scan.records, threshold=threshold)
    pair = pair_at(pairs, index)
    bodies = {record.ref.permalink: record.body for record in scan.records}
    suffix = "" if root == DEFAULT_STORE_ROOT else f" --store '{root}'"
    print(
        render_preview(
            pair,
            bodies[pair.a.permalink],
            bodies[pair.b.permalink],
            index,
            len(pairs),
            threshold,
            store_suffix=suffix,
        )
    )
    return 0


def _duplicates_apply(root: Path, args: argparse.Namespace, *, threshold: float) -> int:
    outcome = apply_merge(
        root,
        args.index,
        args.pick,
        threshold=threshold,
        dry_run=args.dry_run,
    )
    if outcome.kept_both:
        print("Keeping both notes — pick 'both' never writes anything.")
        return 0
    if outcome.winner is None or outcome.loser is None:
        raise DuplicatesError("internal: merge outcome is missing its pair")
    if outcome.already_applied:
        print(
            f"'{outcome.loser.permalink}' is already merged into "
            f"'{outcome.winner.permalink}' — nothing to do."
        )
        return 0
    if outcome.dry_run:
        print(f"Dry run — nothing written. Would update {outcome.loser.path}:")
    else:
        print(
            f"Merged: '{outcome.loser.title}' ({outcome.loser.permalink}) marked as "
            f"merged into '{outcome.winner.title}' ({outcome.winner.permalink})."
        )
        print(f"  {outcome.loser.path}:")
    for line in _delta_lines(outcome.delta):
        print(f"  {line}")
    if not outcome.dry_run:
        print(
            "The winner is untouched and the loser stays in the store; "
            "un-merge by removing the two fields."
        )
    return 0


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


_HANDLERS: dict[str, Callable[[argparse.Namespace], int]] = {
    "archive": _cmd_archive,
    "duplicates": _cmd_duplicates,
}
