"""Unit tests for the read-only store locator."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from brainbag.store import (
    ConfigError,
    StoreNotFoundError,
    backup_sources,
    config_path,
    resolve_layout,
)


def _seed_registry(config_dir: Path, payload: dict[str, object]) -> Path:
    config_dir.mkdir(parents=True, exist_ok=True)
    path = config_dir / "config.json"
    path.write_text(json.dumps(payload), encoding="utf-8")
    return path


def test_config_path_honors_env_override(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BASIC_MEMORY_CONFIG_DIR", str(tmp_path))
    assert config_path() == tmp_path / "config.json"


def test_config_path_defaults_to_home(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("BASIC_MEMORY_CONFIG_DIR", raising=False)
    assert config_path() == Path("~/.basic-memory/config.json").expanduser()


def test_resolve_layout_parses_structured_and_legacy_entries(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    store_a = tmp_path / "a"
    store_a.mkdir()
    store_b = tmp_path / "b"
    store_b.mkdir()
    _seed_registry(
        tmp_path,
        {
            "default_project": "a",
            "projects": {
                "a": {"path": str(store_a), "mode": "local"},
                "b": str(store_b),  # legacy name -> path string
            },
        },
    )
    monkeypatch.setenv("BASIC_MEMORY_CONFIG_DIR", str(tmp_path))

    layout = resolve_layout()

    assert layout.default_project == "a"
    assert layout.source_dirs == (store_a.resolve(), store_b.resolve())


def test_resolve_layout_dedupes_and_skips_missing_dirs(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    store_a = tmp_path / "a"
    store_a.mkdir()
    _seed_registry(
        tmp_path,
        {
            "projects": {
                "a": {"path": str(store_a)},
                "alias": str(store_a),  # same dir under two names
                "ghost": str(tmp_path / "ghost"),  # registered but gone
            },
        },
    )
    monkeypatch.setenv("BASIC_MEMORY_CONFIG_DIR", str(tmp_path))

    layout = resolve_layout()

    assert layout.source_dirs == (store_a.resolve(),)


def test_resolve_layout_without_registry_raises(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("BASIC_MEMORY_CONFIG_DIR", str(tmp_path / "absent"))
    with pytest.raises(StoreNotFoundError):
        resolve_layout()


def test_resolve_layout_rejects_unreadable_project_shape(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _seed_registry(tmp_path, {"projects": {"a": {"mode": "local"}}})  # entry without a path
    monkeypatch.setenv("BASIC_MEMORY_CONFIG_DIR", str(tmp_path))
    with pytest.raises(ConfigError):
        resolve_layout()


def test_store_override_replaces_registered_projects(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    registered = tmp_path / "registered"
    registered.mkdir()
    _seed_registry(tmp_path, {"projects": {"registered": str(registered)}})
    monkeypatch.setenv("BASIC_MEMORY_CONFIG_DIR", str(tmp_path))
    override = tmp_path / "drill-store"
    override.mkdir()

    layout = resolve_layout(override)

    assert layout.source_dirs == (override.resolve(),)


def test_backup_sources_always_include_the_registry(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    store_dir = tmp_path / "store"
    store_dir.mkdir()
    _seed_registry(tmp_path, {"projects": {"main": str(store_dir)}})
    monkeypatch.setenv("BASIC_MEMORY_CONFIG_DIR", str(tmp_path))

    sources = backup_sources(resolve_layout())

    assert sources[-1] == tmp_path / "config.json"
    assert store_dir.resolve() in sources
