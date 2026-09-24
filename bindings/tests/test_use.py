"""Binding-matrix tests for `brainbag use`.

The matrix from the Multi-store blueprint's acceptance criteria, exercised
through the CLI surface with basic-memory faked (no test reaches a real
store or a real subprocess):

- unbound → [personal]; bound → [store, personal], most specific first
- missing store → loud error, never a silent fallback
- idempotent re-run; re-pointing allowed
- the user's default project is preserved when `use` creates a store —
  including the verified 0.23.2 flip where the first `project add` on a
  fresh config moves the default and `project default main` fails until
  `main` is DB-registered
"""

import json
import subprocess
from pathlib import Path

import pytest

import brainbag.cli as cli  # noqa: PLR0402 — patch target must stay module-level
from brainbag import bindings


class FakeBasicMemory:
    """Scriptable stand-in for the basic-memory binary.

    Fresh-config semantics by default: `main` exists only in config.json, so
    `project default main` fails with "Project not found" exactly like the
    verified 0.23.2 behavior until `main_registered` is flipped (simulating
    a prior server start that registered `main` in the database).
    """

    def __init__(self, home: Path):
        self.home = home
        self.calls: list[list[str]] = []
        # Upstream's database (what `project list`/`add` read) — deliberately
        # separate from config.json, which only `project default` and the
        # config reads touch. Discovery via config and via CLI are therefore
        # independent sources, like upstream.
        self.projects: dict[str, str] = {}
        self.add_fails = False
        self.add_stderr = "boom: store creation exploded"
        self.flip_default = False
        self.main_registered = False
        self.list_fails = False

    def config_dir(self) -> Path:
        return self.home / ".basic-memory"

    def seed_config(self, projects: dict[str, str]) -> None:
        """Seed upstream's database and config.json the way a real install would."""
        self.projects = dict(projects)
        config = self.config_dir() / "config.json"
        config.parent.mkdir(parents=True, exist_ok=True)
        config.write_text(
            json.dumps({"default_project": "main", "projects": projects}), encoding="utf-8"
        )

    def default_project(self) -> str | None:
        config = self.config_dir() / "config.json"
        if not config.exists():
            return None
        return json.loads(config.read_text(encoding="utf-8")).get("default_project")

    def run(self, cmd: list[str]) -> subprocess.CompletedProcess:
        self.calls.append(list(cmd))
        if cmd[:3] == ["basic-memory", "project", "add"]:
            if self.add_fails:
                return subprocess.CompletedProcess(cmd, 1, "", self.add_stderr)
            self.projects[cmd[3]] = cmd[4]
            if self.flip_default:  # verified 0.23.2 behavior on a fresh config
                config = self.config_dir() / "config.json"
                data = json.loads(config.read_text(encoding="utf-8"))
                data["default_project"] = cmd[3]
                config.write_text(json.dumps(data), encoding="utf-8")
            return subprocess.CompletedProcess(cmd, 0, f"added project {cmd[3]}", "")
        if cmd[:3] == ["basic-memory", "project", "default"]:
            if not self.main_registered:
                return subprocess.CompletedProcess(cmd, 1, "", f"Project not found: {cmd[3]}")
            config = self.config_dir() / "config.json"
            data = json.loads(config.read_text(encoding="utf-8"))
            data["default_project"] = cmd[3]
            config.write_text(json.dumps(data), encoding="utf-8")
            return subprocess.CompletedProcess(cmd, 0, f"default is now {cmd[3]}", "")
        if cmd[:3] == ["basic-memory", "project", "list"]:
            if self.list_fails:
                return subprocess.CompletedProcess(cmd, 1, "", "list failed")
            names = "\n".join(f"  {name}" for name in self.projects)
            return subprocess.CompletedProcess(cmd, 0, names, "")
        return subprocess.CompletedProcess(cmd, 0, "", "")

    def add_calls(self) -> list[list[str]]:
        return [c for c in self.calls if c[:3] == ["basic-memory", "project", "add"]]

    def default_calls(self) -> list[list[str]]:
        return [c for c in self.calls if c[:3] == ["basic-memory", "project", "default"]]


@pytest.fixture
def bm(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> FakeBasicMemory:
    """HOME redirected (XDG unset) and basic-memory faked; returns the fake."""
    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.delenv("XDG_CONFIG_HOME", raising=False)
    fake = FakeBasicMemory(home)
    monkeypatch.setattr(cli, "run", fake.run)
    return fake


@pytest.fixture
def repo(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """An isolated git repo to bind, with cwd inside it."""
    root = tmp_path / "repo"
    root.mkdir()
    subprocess.run(["git", "init", "-q"], cwd=root, check=True, capture_output=True)
    monkeypatch.chdir(root)
    return root


def test_use_creates_missing_store(bm: FakeBasicMemory, repo: Path, capsys: pytest.CaptureFixture):
    bm.seed_config({"main": str(bm.home / "basic-memory")})

    assert cli.main(["use", "alpha"]) == 0

    expected_path = bm.home / ".brainbag" / "stores" / "alpha"
    assert bm.add_calls() == [["basic-memory", "project", "add", "alpha", str(expected_path)]]
    assert expected_path.is_dir()
    assert bindings.read_binding(repo) == "alpha"
    out = capsys.readouterr().out
    assert "created store 'alpha'" in out
    assert "alpha (primary), personal" in out


def test_use_existing_store_skips_creation(bm: FakeBasicMemory, repo: Path):
    bm.seed_config({"main": "~/basic-memory", "alpha": "~/brainbag/alpha"})

    assert cli.main(["use", "alpha"]) == 0

    assert bm.add_calls() == []  # the store exists — never re-add it
    assert bindings.read_binding(repo) == "alpha"


def test_use_discovery_falls_back_to_cli_list(bm: FakeBasicMemory, repo: Path):
    # No config.json on disk; the fake answers `project list` from a seeded file.
    bm.seed_config({"main": "~/basic-memory", "alpha": "~/brainbag/alpha"})
    (bm.config_dir() / "config.json").unlink()

    assert cli.main(["use", "alpha"]) == 0

    assert bm.add_calls() == []
    assert bindings.read_binding(repo) == "alpha"


def test_use_discovers_config_via_xdg_when_set(
    bm: FakeBasicMemory, repo: Path, monkeypatch: pytest.MonkeyPatch
):
    xdg = bm.home / "xdg"
    config = xdg / "basic-memory" / "config.json"
    config.parent.mkdir(parents=True)
    config.write_text(
        json.dumps(
            {"default_project": "main", "projects": {"main": "~/basic-memory", "alpha": "~/a"}}
        ),
        encoding="utf-8",
    )
    monkeypatch.setenv("XDG_CONFIG_HOME", str(xdg))

    assert cli.main(["use", "alpha"]) == 0

    assert bm.add_calls() == []  # alpha discovered through the XDG layout
    assert bindings.read_binding(repo) == "alpha"


def test_use_missing_store_creation_fails_loudly(
    bm: FakeBasicMemory, repo: Path, capsys: pytest.CaptureFixture
):
    bm.seed_config({"main": "~/basic-memory"})
    bm.add_fails = True

    assert cli.main(["use", "alpha"]) == 1

    captured = capsys.readouterr()
    assert "error:" in captured.err
    assert "boom" in captured.err
    assert bindings.read_binding(repo) is None  # never a silent fallback
    assert not (repo / ".brainbag").exists()  # failure writes nothing


def test_use_loud_when_existence_cannot_be_determined(
    bm: FakeBasicMemory, repo: Path, capsys: pytest.CaptureFixture
):
    # No config.json and a failing `project list` — creating anyway would
    # risk a duplicate; brainbag must fail loudly instead.
    bm.list_fails = True

    assert cli.main(["use", "alpha"]) == 1

    assert "cannot determine" in capsys.readouterr().err
    assert bm.add_calls() == []
    assert bindings.read_binding(repo) is None


def test_use_loud_when_basic_memory_is_missing(
    bm: FakeBasicMemory, repo: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture
):
    def missing(cmd: list[str]) -> subprocess.CompletedProcess:
        raise FileNotFoundError(2, "No such file or directory", cmd[0])

    monkeypatch.setattr(cli, "run", missing)

    assert cli.main(["use", "alpha"]) == 1
    assert "install basic-memory" in capsys.readouterr().err
    assert bindings.read_binding(repo) is None


def test_use_idempotent_rerun(bm: FakeBasicMemory, repo: Path, capsys: pytest.CaptureFixture):
    bm.seed_config({"main": "~/basic-memory"})
    assert cli.main(["use", "alpha"]) == 0

    assert cli.main(["use", "alpha"]) == 0

    rec = capsys.readouterr()
    assert "already bound" in rec.out
    assert bindings.read_binding(repo) == "alpha"
    assert len(bm.add_calls()) == 1  # the second run created nothing


def test_use_repoints_to_a_new_store(
    bm: FakeBasicMemory, repo: Path, capsys: pytest.CaptureFixture
):
    bm.seed_config({"main": "~/basic-memory"})

    assert cli.main(["use", "alpha"]) == 0
    assert cli.main(["use", "beta"]) == 0

    rec = capsys.readouterr()
    assert "re-bound" in rec.out
    assert bindings.read_binding(repo) == "beta"
    assert bindings.resolve_scope_stack(repo) == ["beta", "personal"]


def test_use_main_is_a_noop(bm: FakeBasicMemory, repo: Path, capsys: pytest.CaptureFixture):
    assert cli.main(["use", "main"]) == 0

    rec = capsys.readouterr()
    assert "no-op" in rec.out
    assert bm.calls == []  # never asked upstream anything
    assert bindings.read_binding(repo) is None
    assert not (repo / ".brainbag").exists()


def test_use_personal_is_a_noop(bm: FakeBasicMemory, repo: Path):
    assert cli.main(["use", "personal"]) == 0
    assert bindings.read_binding(repo) is None
    assert bm.calls == []


def test_use_leaves_upstream_config_untouched_when_no_flip(bm: FakeBasicMemory, repo: Path):
    bm.seed_config({"main": str(bm.home / "basic-memory")})
    config = bm.config_dir() / "config.json"
    before = config.read_bytes()

    assert cli.main(["use", "alpha"]) == 0

    # No default flip (non-fresh config), so brainbag writes nothing at all.
    assert config.read_bytes() == before


def test_use_restores_default_via_config_edit_when_main_is_config_only(
    bm: FakeBasicMemory, repo: Path, capsys: pytest.CaptureFixture
):
    # Verified 0.23.2 fresh-config behavior: the first `project add` flips
    # the default to the new store, and `project default main` fails with
    # "Project not found" because main is not in the database yet.
    bm.seed_config({"main": str(bm.home / "basic-memory")})
    bm.flip_default = True

    assert cli.main(["use", "alpha"]) == 0

    assert bm.default_calls() == [["basic-memory", "project", "default", "main"]]
    assert bm.default_project() == "main"  # restored via the config fallback
    captured = capsys.readouterr()
    assert "restored 'main' in config.json" in captured.err
    assert bindings.read_binding(repo) == "alpha"


def test_use_restores_default_via_upstream_cli_when_main_is_registered(
    bm: FakeBasicMemory, repo: Path, capsys: pytest.CaptureFixture
):
    bm.seed_config({"main": str(bm.home / "basic-memory")})
    bm.flip_default = True
    bm.main_registered = True  # a prior server start registered main

    assert cli.main(["use", "alpha"]) == 0

    assert bm.default_project() == "main"
    assert "via `basic-memory project default main`" in capsys.readouterr().err
    assert bindings.read_binding(repo) == "alpha"


def test_use_warns_with_manual_fix_when_restore_fails_everywhere(
    bm: FakeBasicMemory, repo: Path, capsys: pytest.CaptureFixture
):
    bm.seed_config({"main": str(bm.home / "basic-memory")})
    bm.flip_default = True
    config_dir = bm.config_dir()
    config_dir.chmod(0o500)  # config edit fallback cannot write either
    try:
        assert cli.main(["use", "alpha"]) == 0  # binding still succeeds…
    finally:
        config_dir.chmod(0o700)

    captured = capsys.readouterr()
    assert "warning:" in captured.err
    assert "basic-memory project default main" in captured.err  # the manual fix
    assert bm.default_project() == "alpha"  # the flip is left visible, never silent
    assert bindings.read_binding(repo) == "alpha"


def test_use_defaults_to_repo_directory_name(bm: FakeBasicMemory, repo: Path):
    bm.seed_config({"main": "~/basic-memory"})

    assert cli.main(["use"]) == 0

    assert bindings.read_binding(repo) == "repo"
    assert bm.add_calls()[0][3] == "repo"


def test_use_binding_lands_at_git_toplevel(bm: FakeBasicMemory, repo: Path, monkeypatch):
    bm.seed_config({"main": "~/basic-memory"})
    nested = repo / "sub" / "deep"
    nested.mkdir(parents=True)
    monkeypatch.chdir(nested)

    assert cli.main(["use", "alpha"]) == 0

    assert bindings.read_binding(repo) == "alpha"


def test_use_rejects_path_traversal_names(bm: FakeBasicMemory, repo: Path):
    bm.seed_config({"main": "~/basic-memory"})

    assert cli.main(["use", "../escape"]) == 1
    assert bindings.read_binding(repo) is None
    assert bm.calls == []


def test_use_refuses_home_directory(
    bm: FakeBasicMemory, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture
):
    monkeypatch.chdir(bm.home)  # not a git repo — root falls back to cwd

    assert cli.main(["use", "alpha"]) == 1
    assert "home directory" in capsys.readouterr().err
    assert bindings.read_binding(bm.home) is None


def test_use_appends_gitignore_exactly_once(bm: FakeBasicMemory, repo: Path):
    bm.seed_config({"main": "~/basic-memory"})

    assert cli.main(["use", "alpha"]) == 0
    assert cli.main(["use", "beta"]) == 0

    content = (repo / ".gitignore").read_text(encoding="utf-8")
    assert content.count(".brainbag/") == 1
