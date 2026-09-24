"""The brainbag command surface: `use` binds, `status` reveals.

Scope semantics come from the Multi-store mental model blueprint: a client
in a bound repository sees [repo store, personal]; anywhere else, just
[personal]. `use` never touches the user's default project and never falls
back silently to a different store.
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

from brainbag import __version__, bindings, stores
from brainbag.bindings import (
    PERSONAL_DISPLAY,
    PERSONAL_STORE,
    BindingError,
    ensure_gitignore_ignores_binding,
    format_scope_stack,
    read_binding,
    repo_root,
    resolve_scope_stack,
    valid_store_name,
    write_binding,
)


def run(cmd: list[str]) -> subprocess.CompletedProcess:
    """Subprocess seam — tests patch this instead of executing upstream."""
    return subprocess.run(cmd, capture_output=True, text=True, check=False)


def _warn(message: str) -> None:
    print(message, file=sys.stderr)


def _default_store_name(root: Path) -> str:
    """No store argument: name the store after the codebase's directory."""
    return root.name or "brainbag"


def cmd_use(args: argparse.Namespace) -> int:
    root = repo_root()
    home = Path.home()
    if root in (home, home.resolve()):
        print(
            "error: refusing to bind your home directory — run `brainbag use` inside "
            "the repository you want bound",
            file=sys.stderr,
        )
        return 1

    store = args.store if args.store else _default_store_name(root)
    if store in (PERSONAL_STORE, PERSONAL_DISPLAY):
        print(
            f"'{store}' is the personal store — every scope already falls back to it, "
            "so binding is a no-op. Nothing was written."
        )
        return 0
    if not valid_store_name(store):
        print(
            f"error: invalid store name '{store}' — it must not be empty, start with '-', "
            "or contain path separators",
            file=sys.stderr,
        )
        return 1

    existing = read_binding(root)
    if existing == store:
        print(f"already bound to '{store}' ({bindings.binding_path(root)}) — nothing to do.")
        return 0

    try:
        names = stores.known_store_names(home, run)
        if names is None:
            raise BindingError(
                "cannot determine installed basic-memory projects — config unreadable and "
                f"`basic-memory project list` failed; {stores.INSTALL_HINT}, then re-run"
            )
        if store not in names:
            path = stores.create_store(home, store, run, warn=_warn)
            print(f"created store '{store}' at {path}")
    except BindingError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1

    write_binding(root, store)
    if existing is not None:
        print(f"re-bound {root}: {existing} -> {store}")
    else:
        print(f"bound {root} -> {store}")
    if ensure_gitignore_ignores_binding(root):
        print("added .brainbag/ to .gitignore — bindings are per machine, like the store.")
    print(f"scope stack for clients here: {format_scope_stack(resolve_scope_stack(root))}")
    return 0


def cmd_status(_args: argparse.Namespace) -> int:
    print(format_scope_stack(resolve_scope_stack(repo_root())))
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="brainbag",
        description=(
            "Bind this repository to a brainbag store (an upstream basic-memory project) "
            "and show the scope stack MCP clients resolve here."
        ),
    )
    parser.add_argument("--version", action="version", version=f"brainbag {__version__}")
    sub = parser.add_subparsers(dest="command", required=True)

    use = sub.add_parser("use", help="bind the current repo to a store (created when missing)")
    use.add_argument("store", nargs="?", help="store name (default: this repo's directory name)")
    use.set_defaults(func=cmd_use)

    status = sub.add_parser("status", help="print the scope stack resolved for the current repo")
    status.set_defaults(func=cmd_status)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return args.func(args)
