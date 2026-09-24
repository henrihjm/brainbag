"""Upstream basic-memory integration: discovering and creating stores.

A store IS a basic-memory project (Multi-store mental model, locked decision
1) — nothing here invents a parallel storage concept. Discovery prefers
reading upstream's config.json directly and falls back to the
`basic-memory project list` CLI. Creation shells out to
`basic-memory project add <name> <dir>`; upstream owns the storage — this
module only decides whether to call it, and surfaces failures loudly.

Default-preservation guard (verified against upstream 0.23.2, 2026-09-24):
the FIRST `project add` against a fresh config flips upstream's default
project away from `main`, and `project default main` fails with
"Project not found: main" until a server start registers `main` in
upstream's database. create_store() therefore snapshots the default before
the add and restores it afterwards — via the upstream CLI first, and when
that fails (config-only `main`), by setting the flipped key back in
config.json directly. If both restores fail, it warns with the exact
manual fix instead of leaving the default moved silently.

Config discovery honors $XDG_CONFIG_HOME/basic-memory/config.json when set
and falls back to ~/.basic-memory/config.json (both layouts verified).
"""

from __future__ import annotations

import json
import os
import subprocess
import tempfile
from collections.abc import Callable
from pathlib import Path

from brainbag.bindings import BindingError

Runner = Callable[..., subprocess.CompletedProcess]

CONFIG_DIRNAME = "basic-memory"
CONFIG_FILE = "config.json"
STORES_SUBDIR = Path(".brainbag") / "stores"

INSTALL_HINT = (
    "install basic-memory first: `uv tool install 'basic-memory==0.23.2' --prerelease=allow`"
)

# Upstream keys meaning "the default project". Verified 0.23.2 configs use
# `default_project`; the alternates stay scanned defensively.
_DEFAULT_KEYS = ("default_project", "default_project_name", "defaultProject", "default")


def config_candidates(home: Path) -> list[Path]:
    """Where upstream's config.json may live, in lookup order.

    $XDG_CONFIG_HOME/basic-memory/config.json when XDG_CONFIG_HOME is set,
    then the legacy ~/.basic-memory/config.json — both layouts verified.
    """
    candidates: list[Path] = []
    xdg = os.environ.get("XDG_CONFIG_HOME")
    if xdg:
        candidates.append(Path(xdg) / CONFIG_DIRNAME / CONFIG_FILE)
    candidates.append(home / ".basic-memory" / CONFIG_FILE)
    return candidates


def find_config(home: Path) -> Path | None:
    """The first existing config.json from config_candidates(), or None."""
    for candidate in config_candidates(home):
        if candidate.is_file():
            return candidate
    return None


def read_config(home: Path) -> dict | None:
    """Parsed basic-memory config.json, or None when unreadable."""
    path = find_config(home)
    if path is None:
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return data if isinstance(data, dict) else None


def store_path(home: Path, store: str) -> Path:
    """Where a project store's Markdown lives: ~/.brainbag/stores/<store>."""
    return home / STORES_SUBDIR / store


def known_store_names(home: Path, run: Runner) -> set[str] | None:
    """Every project name upstream knows, or None when we cannot tell.

    Tries config.json first (a local read cannot fail noisily), then the
    CLI. Both unknown means we cannot safely decide whether to create —
    callers must fail loudly rather than risk a duplicate `project add`.
    """
    data = read_config(home)
    if data is not None:
        projects = data.get("projects")
        if isinstance(projects, dict):
            return set(projects)
    try:
        proc = run(["basic-memory", "project", "list"])
    except FileNotFoundError:
        return None
    if proc.returncode != 0:
        return None
    return parse_project_list(proc.stdout)


def parse_project_list(stdout: str) -> set[str]:
    """Defensive parse of `basic-memory project list` output.

    The exact format is not pinned, so take the first token of each
    non-decorative line — a name surfaces as a leading token in either a
    table or a list shape.
    """
    names: set[str] = set()
    for line in stdout.splitlines():
        stripped = line.strip()
        if not stripped or set(stripped) <= set("-|=+ "):
            continue  # blank or table-rule lines
        token = stripped.lstrip("-*| ").strip()
        if token:
            names.add(token.split()[0])
    return names


def create_store(home: Path, store: str, run: Runner, warn: Callable[[str], None]) -> Path:
    """Create the store's folder and register it via upstream `project add`.

    Raises BindingError on any upstream failure — never falls back to
    another store. After a successful add, preserves the personal store as
    upstream's default (see the module docstring for the verified flip).
    """
    path = store_path(home, store)
    path.mkdir(parents=True, exist_ok=True)
    default_before = read_default_project(home)
    try:
        proc = run(["basic-memory", "project", "add", store, str(path)])
    except FileNotFoundError as exc:
        raise BindingError(
            f"failed to create store '{store}': basic-memory is not on PATH — {INSTALL_HINT}"
        ) from exc
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()
        raise BindingError(
            f"failed to create store '{store}' via `basic-memory project add`"
            + (f": {detail}" if detail else "")
        )
    default_after = read_default_project(home)
    if default_before is not None and default_after != default_before:
        preserve_default_project(home, run, default_before, store, warn)
    return path


def read_default_project(home: Path) -> str | None:
    """The configured default project (first known key), or None when unknown."""
    data = read_config(home)
    if data is None:
        return None
    for key in _DEFAULT_KEYS:
        value = data.get(key)
        if isinstance(value, str):
            return value
    return None


def preserve_default_project(
    home: Path, run: Runner, previous: str, created: str, warn: Callable[[str], None]
) -> None:
    """Keep the pre-add default project as upstream's default after a flip.

    Order of attempts, strongest first:
    1. `basic-memory project default <previous>` — upstream-native, but it
       fails for a config-only project ("Project not found") until a server
       start registers it in upstream's database.
    2. Setting the flipped key back in config.json directly — deterministic,
       config-level only; upstream's database may still not know the
       project, which the user-facing note says out loud.
    3. A loud warning with the manual fix — never a silent default flip.
    """
    try:
        proc = run(["basic-memory", "project", "default", previous])
    except FileNotFoundError:
        proc = None
    if proc is not None and proc.returncode == 0:
        warn(
            f"note: upstream moved the default project to '{created}' while adding the "
            f"store; restored '{previous}' via `basic-memory project default {previous}`"
        )
        return

    if set_default_in_config(home, previous, created):
        warn(
            f"note: upstream moved the default project to '{created}' while adding the "
            f"store; restored '{previous}' in config.json. For upstream-database state "
            f"too, run a zero-argument `basic-memory mcp` once, then "
            f"`basic-memory project default {previous}`."
        )
        return

    detail = ""
    if proc is not None:
        detail = (proc.stderr or proc.stdout or "").strip()
    warn(
        f"warning: upstream moved the default project to '{created}' while adding the store, "
        f"and the automatic restore of '{previous}' failed"
        + (f" ({detail})" if detail else "")
        + f". Fix: run a zero-argument `basic-memory mcp` once so '{previous}' registers in "
        f"upstream's database, then `basic-memory project default {previous}`."
    )


def set_default_in_config(home: Path, previous: str, created: str) -> bool:
    """Set the flipped default key back to `previous` in config.json.

    Only a key actually holding the flipped value is touched — upstream owns
    the rest of the file. Writes atomically (temp file + rename) so a crash
    cannot truncate upstream's config. Returns False when nothing
    recognizable flipped or the file is unwritable; callers must warn.
    """
    path = find_config(home)
    if path is None:
        return False
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return False
    if not isinstance(data, dict):
        return False
    target = next((key for key in _DEFAULT_KEYS if data.get(key) == created), None)
    if target is None:
        return False  # the flip is not visible in config — do not guess keys
    data[target] = previous
    try:
        fd, tmp_name = tempfile.mkstemp(dir=path.parent, prefix=".config.json-")
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(json.dumps(data, indent=2) + "\n")
        os.replace(tmp_name, path)
    except OSError:
        return False
    return True
