"""Unit tests for the pure binding core (brainbag.bindings).

Covers the resolution half of the binding matrix: unbound → [personal];
bound → [store, personal], most specific first.
"""

from pathlib import Path

from brainbag import bindings


def test_unbound_resolves_personal(tmp_path: Path):
    assert bindings.resolve_scope_stack(tmp_path) == ["personal"]


def test_bound_resolves_store_first_personal_last(tmp_path: Path):
    bindings.write_binding(tmp_path, "alpha")
    assert bindings.resolve_scope_stack(tmp_path) == ["alpha", "personal"]


def test_read_binding_roundtrip(tmp_path: Path):
    bindings.write_binding(tmp_path, "alpha")
    assert bindings.read_binding(tmp_path) == "alpha"


def test_read_binding_none_when_missing(tmp_path: Path):
    assert bindings.read_binding(tmp_path) is None


def test_read_binding_treats_empty_file_as_unbound(tmp_path: Path):
    bindings.binding_path(tmp_path).parent.mkdir(parents=True)
    bindings.binding_path(tmp_path).write_text("\n", encoding="utf-8")
    assert bindings.read_binding(tmp_path) is None


def test_format_unbound_is_exactly_personal():
    assert bindings.format_scope_stack(["personal"]) == "personal"


def test_format_bound_is_store_primary_then_personal():
    assert bindings.format_scope_stack(["alpha", "personal"]) == "alpha (primary), personal"


def test_ensure_gitignore_appends_entry(tmp_path: Path):
    (tmp_path / ".gitignore").write_text("node_modules/\n", encoding="utf-8")
    assert bindings.ensure_gitignore_ignores_binding(tmp_path) is True
    content = (tmp_path / ".gitignore").read_text(encoding="utf-8")
    assert "node_modules/" in content
    assert content.count(".brainbag/") == 1


def test_ensure_gitignore_is_idempotent(tmp_path: Path):
    assert bindings.ensure_gitignore_ignores_binding(tmp_path) is True
    assert bindings.ensure_gitignore_ignores_binding(tmp_path) is False
    assert (tmp_path / ".gitignore").read_text(encoding="utf-8").count(".brainbag/") == 1


def test_ensure_gitignore_recognizes_entry_without_trailing_slash(tmp_path: Path):
    (tmp_path / ".gitignore").write_text(".brainbag\n", encoding="utf-8")
    assert bindings.ensure_gitignore_ignores_binding(tmp_path) is False


def test_ensure_gitignore_creates_missing_file(tmp_path: Path):
    assert bindings.ensure_gitignore_ignores_binding(tmp_path) is True
    assert (tmp_path / ".gitignore").read_text(encoding="utf-8").count(".brainbag/") == 1


def test_valid_store_name_accepts_plain_names():
    for name in ("alpha", "my-store", "Store_2.x", "datenräume"):
        assert bindings.valid_store_name(name), name


def test_valid_store_name_rejects_traversal_and_flags():
    for name in ("", ".", "..", "a/b", "..\\escape", "-flag", "a\0b"):
        assert not bindings.valid_store_name(name), name


def test_repo_root_prefers_git_toplevel(tmp_path: Path):
    import subprocess

    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True, capture_output=True)
    nested = tmp_path / "sub" / "deep"
    nested.mkdir(parents=True)
    assert bindings.repo_root(nested) == tmp_path.resolve()


def test_repo_root_falls_back_to_cwd_outside_a_repo(tmp_path: Path):
    assert bindings.repo_root(tmp_path) == tmp_path.resolve()
