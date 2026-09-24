"""`brainbag` command-line entry point.

Scaffold only: the subcommands (freshness, review, archive, duplicates,
contradictions, report) register in later PRs.
"""

from __future__ import annotations

import argparse

from brainbag_hygiene import __version__


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="brainbag",
        description="Memory hygiene engine for the basic-memory store.",
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    parser.add_subparsers(dest="command")
    args = parser.parse_args(argv)
    if args.command is None:
        parser.print_help()
    return 0
