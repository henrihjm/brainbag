"""Store binding resolution — the pure core of the brainbag CLI.

A binding is one line in `<repo>/.brainbag/store` naming the basic-memory
project (the "store") this repository is bound to. The personal store is
upstream's default project (`main` at ~/basic-memory); it is never bound,
created, or modified here — it is the terminal fallback of every scope
stack (Multi-store mental model, "Stores, binding, and recall priority").
"""

from __future__ import annotations

import subprocess
from pathlib import Path

# Upstream's default project is the personal store, so `brainbag use main`
# is a no-op: every scope stack already falls back to it.
PERSONAL_STORE = "main"
# How the personal store renders in scope stacks and output.
PERSONAL_DISPLAY = "personal"

BINDING_DIRNAME = ".brainbag"
BINDING_FILENAME = "store"
GITIGNORE_ENTRY = ".brainbag/"
GITIGNORE_COMMENT = "# brainbag store binding — per machine, like the store"


class BindingError(RuntimeError):
    """A loud, user-facing failure — never a silent fallback to another store."""


def binding_path(root: Path) -> Path:
    """Where `root`'s binding lives: <root>/.brainbag/store."""
    return root / BINDING_DIRNAME / BINDING_FILENAME


def read_binding(root: Path) -> str | None:
    """The store `root` is bound to, or None when unbound."""
    path = binding_path(root)
    if not path.is_file():
        return None
    return path.read_text(encoding="utf-8").strip() or None


def write_binding(root: Path, store: str) -> None:
    """Record repo -> store; re-running overwrites (re-pointing is allowed)."""
    path = binding_path(root)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f"{store}\n", encoding="utf-8")


def resolve_scope_stack(root: Path) -> list[str]:
    """Ordered stores a client in `root` sees: primary first, personal last.

    Unbound directories resolve to just [personal] — the store that already
    behaves like today, so an unbound repo is never a surprise.
    """
    bound = read_binding(root)
    if bound is None:
        return [PERSONAL_DISPLAY]
    return [bound, PERSONAL_DISPLAY]


def format_scope_stack(stack: list[str]) -> str:
    """Render a stack for humans: `alpha (primary), personal`."""
    return ", ".join(
        PERSONAL_DISPLAY if store == PERSONAL_DISPLAY else f"{store} (primary)" for store in stack
    )


def ensure_gitignore_ignores_binding(root: Path) -> bool:
    """Append the binding dir to <root>/.gitignore when not already ignored.

    Returns True when the file changed. Bindings are per machine, like the
    store — a committed binding would leak machine-local state to the team.
    """
    gitignore = root / ".gitignore"
    lines = gitignore.read_text(encoding="utf-8").splitlines() if gitignore.is_file() else []
    if any(line.strip().rstrip("/") == BINDING_DIRNAME for line in lines):
        return False
    with gitignore.open("a", encoding="utf-8") as fh:
        if lines and lines[-1].strip():
            fh.write("\n")
        fh.write(f"{GITIGNORE_COMMENT}\n{GITIGNORE_ENTRY}\n")
    return True


def valid_store_name(name: str) -> bool:
    """Store names become directory names and project identifiers.

    Reject anything that could traverse paths, vanish as a shell flag, or be
    empty. Whitespace inside a name is upstream's business, not ours.
    """
    if name in ("", ".", "..") or name.startswith("-"):
        return False
    return not any(ch in name for ch in ("/", "\\", "\0"))


def repo_root(cwd: Path | None = None) -> Path:
    """The git toplevel containing cwd; cwd itself when not in a work tree."""
    start = (cwd or Path.cwd()).resolve()
    try:
        proc = subprocess.run(
            ["git", "rev-parse", "--show-toplevel"],
            cwd=start,
            capture_output=True,
            text=True,
            check=False,
        )
    except FileNotFoundError:  # git missing — treat cwd as the root
        return start
    if proc.returncode == 0 and proc.stdout.strip():
        return Path(proc.stdout.strip())
    return start
