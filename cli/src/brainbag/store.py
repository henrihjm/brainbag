"""Locate the Basic Memory knowledge store — read-only by contract.

The registry lives at ``~/.basic-memory/config.json`` (relocatable via the
``BASIC_MEMORY_CONFIG_DIR`` environment variable, which points at the directory
containing it) and maps project names to their Markdown directories. This
module only resolves and reads those paths; it never creates, moves, or writes
anything inside the store or its config.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path

CONFIG_ENV = "BASIC_MEMORY_CONFIG_DIR"
DEFAULT_CONFIG_DIR = Path("~/.basic-memory")
CONFIG_FILENAME = "config.json"


class StoreError(Exception):
    """Base class for store-locator failures."""


class StoreNotFoundError(StoreError):
    """The registry (or a requested store directory) does not exist."""


class ConfigError(StoreError):
    """The registry exists but is unreadable or has an unexpected shape."""


@dataclass(frozen=True)
class ProjectEntry:
    """One registered project from the store registry."""

    name: str
    path: Path


@dataclass(frozen=True)
class StoreLayout:
    """The read-only picture of the store: registry file plus registered projects."""

    config_path: Path
    default_project: str | None
    projects: tuple[ProjectEntry, ...]

    @property
    def source_dirs(self) -> tuple[Path, ...]:
        """Registered project directories: deduplicated by resolved path, existing only."""
        seen: dict[Path, None] = {}
        for entry in self.projects:
            seen.setdefault(entry.path.resolve(), None)
        return tuple(p for p in seen if p.is_dir())


def config_path() -> Path:
    """Resolve the registry path; ``BASIC_MEMORY_CONFIG_DIR`` relocates the directory."""
    override = os.environ.get(CONFIG_ENV)
    directory = Path(override).expanduser() if override else DEFAULT_CONFIG_DIR.expanduser()
    return directory / CONFIG_FILENAME


def _parse_projects(config: object) -> tuple[ProjectEntry, ...]:
    if not isinstance(config, dict):
        raise ConfigError("config.json does not contain a JSON object")
    raw_projects = config.get("projects")
    if raw_projects is None:
        return ()
    if not isinstance(raw_projects, dict):
        raise ConfigError("'projects' in config.json is not an object")
    entries: list[ProjectEntry] = []
    for name, value in raw_projects.items():
        # Entries are structured objects ({path, mode, ...}); legacy values were plain path strings.
        if isinstance(value, str):
            raw_path = value
        elif isinstance(value, dict) and isinstance(value.get("path"), str):
            raw_path = value["path"]
        else:
            raise ConfigError(f"project {name!r} in config.json has no readable path")
        entries.append(ProjectEntry(name=str(name), path=Path(raw_path).expanduser()))
    return tuple(entries)


def resolve_layout(store_override: Path | None = None) -> StoreLayout:
    """Resolve the store layout from the registry — without writing anywhere.

    With ``store_override``, the registered projects are replaced by that one
    directory (used by drills and tests); the registry file itself stays part
    of the layout.
    """
    cfg_path = config_path()
    if not cfg_path.is_file():
        raise StoreNotFoundError(
            f"no Basic Memory registry at {cfg_path} — is basic-memory installed and initialized?"
        )
    try:
        config: object = json.loads(cfg_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ConfigError(f"cannot read registry at {cfg_path}: {exc}") from exc
    if not isinstance(config, dict):
        raise ConfigError(f"registry at {cfg_path} does not contain a JSON object")

    projects = _parse_projects(config)
    if store_override is not None:
        override = store_override.expanduser()
        if not override.is_dir():
            raise StoreNotFoundError(f"store override {override} is not an existing directory")
        projects = (ProjectEntry(name="override", path=override),)

    raw_default = config.get("default_project")
    default_project = raw_default if isinstance(raw_default, str) else None
    return StoreLayout(config_path=cfg_path, default_project=default_project, projects=projects)


def backup_sources(layout: StoreLayout) -> tuple[Path, ...]:
    """Everything a backup must capture: project directories plus the registry file.

    Losing the registry loses the project mappings, so it is always a source.
    """
    return layout.source_dirs + (layout.config_path,)
