"""brainbag command surface — ``backup`` | ``restore`` | ``timetravel``.

Scaffold increment: each command resolves its inputs, prints the plan it would
execute, and exits 1 with a clear notice — the real behavior lands in the
date-parser, backup/restore, and timetravel-recall tasks. The flag surface
below is the spec's full surface and will not change shape.
"""

from __future__ import annotations

from pathlib import Path
from typing import NoReturn

import typer

from brainbag.store import StoreError, StoreLayout, backup_sources, resolve_layout

app = typer.Typer(
    help="brainbag — backup and time travel for your knowledge store",
    no_args_is_help=True,
)


def _fail(message: str) -> NoReturn:
    """Print an error to stderr and exit 1 — never swallow a failure."""
    typer.secho(f"brainbag: error: {message}", fg=typer.colors.RED, err=True)
    raise typer.Exit(code=1)


def _resolve(store_override: Path | None) -> StoreLayout:
    try:
        return resolve_layout(store_override)
    except StoreError as exc:
        _fail(str(exc))


@app.command()
def backup(
    quiet: bool = typer.Option(False, "--quiet", help="Print errors only; for cron runs."),
    store: Path | None = typer.Option(
        None, "--store", help="Override the store root instead of the registered projects."
    ),
    keep_daily: int = typer.Option(7, "--keep-daily", help="Retention: daily snapshots to keep."),
    keep_weekly: int = typer.Option(
        5, "--keep-weekly", help="Retention: weekly snapshots to keep."
    ),
    keep_monthly: int = typer.Option(
        12, "--keep-monthly", help="Retention: monthly snapshots to keep."
    ),
    prune: bool = typer.Option(
        True, "--prune/--no-prune", help="Apply retention after the backup (restic forget --prune)."
    ),
) -> None:
    """Snapshot the store now; apply retention."""
    layout = _resolve(store)
    if not quiet:
        typer.echo(f"store registry: {layout.config_path}")
        typer.echo("sources:")
        for source in backup_sources(layout):
            typer.echo(f"  - {source}")
        typer.echo(
            f"retention: keep-daily {keep_daily}, keep-weekly {keep_weekly}, "
            f"keep-monthly {keep_monthly}, prune={str(prune).lower()}"
        )
        typer.echo(
            "backup is a stub in this scaffold increment — snapshotting lands in the backup task"
        )
    raise typer.Exit(code=1)


@app.command()
def restore(
    snapshot: str | None = typer.Argument(None, help="Snapshot id; default: latest."),
    target: Path | None = typer.Option(
        None, "--target", help="Materialize into this directory (default: a fresh temp dir)."
    ),
    force: bool = typer.Option(False, "--force", help="Allow overwriting the live store."),
) -> None:
    """Materialize a snapshot (default: latest) into a temp dir."""
    typer.echo(f"snapshot: {snapshot if snapshot else 'latest'}")
    typer.echo(f"target:   {target if target else 'a fresh temp dir'}")
    if force:
        typer.echo("force:    requested — the live store may be overwritten once restore is real")
    typer.echo(
        "restore is a stub in this scaffold increment — materialization lands in the backup task"
    )
    raise typer.Exit(code=1)


@app.command()
def timetravel(
    query: str = typer.Argument(
        ..., help='Recall question, e.g. "what did I know about rust in March".'
    ),
    as_of: str | None = typer.Option(
        None, "--as", help='Date expression for the cutoff, e.g. "2026-03-31" or "in March".'
    ),
    json_out: bool = typer.Option(False, "--json", help="Emit machine-readable JSON."),
    limit: int | None = typer.Option(None, "--limit", help="Maximum number of hits to return."),
) -> None:
    """Answer: what did I know about <query> as of <date>?"""
    typer.echo(f"query:  {query}")
    typer.echo(f"as-of:  {as_of if as_of else '(live store — no date phrase)'}")
    typer.echo(f"json:   {str(json_out).lower()}, limit: {limit if limit else 'none'}")
    typer.echo(
        "timetravel is a stub in this scaffold increment — date parsing and recall land later"
    )
    raise typer.Exit(code=1)
