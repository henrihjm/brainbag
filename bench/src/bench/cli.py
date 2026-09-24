"""The `bench` command-line interface.

Subcommands grow with the harness (run, gate, update-baseline land later); for
now:

    bench corpus --seed 20260924 --out <dir>          # emit the seeded store
    bench corpus --seed 20260924 --out <dir> --project bench
                                                      # ...then register the
                                                      # project with Basic
                                                      # Memory and build both
                                                      # search indexes

Registration/indexing shells out to the installed basic-memory 0.23.2 CLI
(`basic-memory project add`, `bm reindex --search --embeddings --project`).
Those steps run only when `--project` is passed, so tests and dry runs never
touch a Basic Memory install.
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
from collections.abc import Sequence
from pathlib import Path

from .corpus import CANONICAL_SEED, build_corpus, corpus_permalinks, write_corpus


def _bin_in_venv(name: str) -> str | None:
    candidate = Path(sys.prefix) / "bin" / name
    return str(candidate) if candidate.exists() else None


def _find_bin(name: str) -> str:
    """Locate a basic-memory console script, venv first, PATH second."""
    return _bin_in_venv(name) or shutil.which(name) or ""


def _register_and_index(project: str, out_dir: Path) -> None:
    """Register the seeded store as a Basic Memory project and index it.

    `BASIC_MEMORY_SEMANTIC_SEARCH_ENABLED=true` is set explicitly so
    `reindex --embeddings` builds vectors even when the install's semantic
    search is switched off (it is an env toggle upstream).
    """
    basic_memory = _find_bin("basic-memory")
    bm = _find_bin("bm")
    missing = [n for n, p in (("basic-memory", basic_memory), ("bm", bm)) if not p]
    if missing:
        raise SystemExit(
            f"basic-memory CLI not found ({', '.join(missing)}). "
            "Run `uv sync` inside bench/ first."
        )

    env = {**os.environ, "BASIC_MEMORY_SEMANTIC_SEARCH_ENABLED": "true"}
    print(f"Registering project '{project}' at {out_dir}")
    subprocess.run(
        [basic_memory, "project", "add", project, str(out_dir.resolve())],
        check=True,
        env=env,
    )
    print(f"Building search indexes for '{project}' (search + embeddings)")
    subprocess.run(
        [bm, "reindex", "--search", "--embeddings", "--project", project],
        check=True,
        env=env,
    )


def cmd_corpus(args: argparse.Namespace) -> int:
    notes = build_corpus(args.seed)
    out_dir = Path(args.out)
    write_corpus(notes, out_dir)
    print(
        f"Wrote {len(notes)} notes ({len(corpus_permalinks(notes))} unique permalinks) "
        f"to {out_dir} (seed {args.seed})"
    )
    if args.project:
        _register_and_index(args.project, out_dir)
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="bench",
        description="Brainbag recall-quality harness.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    corpus = sub.add_parser(
        "corpus",
        help="Emit the deterministic seeded Markdown store.",
        description="Generate the seeded corpus in upstream Basic Memory note format.",
    )
    corpus.add_argument(
        "--seed",
        type=int,
        default=CANONICAL_SEED,
        help=f"Corpus seed (default: {CANONICAL_SEED}).",
    )
    corpus.add_argument(
        "--out",
        required=True,
        help="Directory to write the store into (created if missing).",
    )
    corpus.add_argument(
        "--project",
        default=None,
        help="Register the store with Basic Memory under this project name and "
        "build its search + embedding indexes.",
    )
    corpus.set_defaults(func=cmd_corpus)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    sys.exit(main())
