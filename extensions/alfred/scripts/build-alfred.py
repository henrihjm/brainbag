#!/usr/bin/env python3
"""Build the brainbag Alfred workflow bundle.

Packages `info.plist` (at the bundle root), `icon.png`, and the workflow
scripts into a `.alfredworkflow` zip, validating the plist with plistlib
before packing. Exits non-zero on any validation failure.

Usage:
    python3 scripts/build-alfred.py [--out dist/brainbag.alfredworkflow]
"""

import argparse
import plistlib
import shutil
import subprocess
import sys
import xml.parsers.expat
import zipfile
from pathlib import Path

# Files that go into the bundle (paths relative to the extension root).
# Build tooling (this script) and tests stay out of the workflow.
BUNDLE_FILES = [
    "info.plist",
    "icon.png",
    "scripts/resolve.js",
    "scripts/search.js",
    "scripts/capture.js",
    "scripts/capture-filter.js",
]

REQUIRED_PLIST_KEYS = ["name", "bundleid", "objects", "connections", "uidata"]


def validate_plist(path: Path) -> list[str]:
    """Parse and structurally validate the workflow plist."""
    try:
        with open(path, "rb") as f:
            data = plistlib.load(f)
    except (plistlib.InvalidFileException, xml.parsers.expat.ExpatError) as err:
        return [f"malformed plist: {err}"]

    errors: list[str] = []
    for key in REQUIRED_PLIST_KEYS:
        if key not in data:
            errors.append(f"missing top-level key: {key}")

    uids: set[str] = set()
    for i, obj in enumerate(data.get("objects", []) or []):
        obj_type = obj.get("type", "")
        if not obj_type.startswith("alfred.workflow."):
            errors.append(f"objects[{i}]: unexpected type {obj_type!r}")
        uid = obj.get("uid", "")
        if not uid:
            errors.append(f"objects[{i}]: missing uid")
        elif uid in uids:
            errors.append(f"duplicate object uid: {uid}")
        uids.add(uid)

    for src, connections in (data.get("connections", {}) or {}).items():
        if src not in uids:
            errors.append(f"connection source {src} has no matching object")
        for conn in connections:
            dest = conn.get("destinationuid", "")
            if dest not in uids:
                errors.append(f"connection {src} -> {dest} has no matching object")

    return errors


def check_node_syntax(root: Path) -> list[str]:
    """Syntax-check the bundled scripts with `node --check` when node exists."""
    if shutil.which("node") is None:
        print("build-alfred: node not found; skipping JS syntax check", file=sys.stderr)
        return []
    errors: list[str] = []
    for rel in BUNDLE_FILES:
        if rel.endswith(".js"):
            result = subprocess.run(
                ["node", "--check", str(root / rel)],
                capture_output=True,
                text=True,
            )
            if result.returncode != 0:
                errors.append(f"{rel}: syntax error\n{result.stderr.strip()}")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--out",
        default="dist/brainbag.alfredworkflow",
        help="output path for the .alfredworkflow zip (default: %(default)s)",
    )
    args = parser.parse_args()

    root = Path(__file__).resolve().parent.parent

    missing = [rel for rel in BUNDLE_FILES if not (root / rel).is_file()]
    if missing:
        print("build-alfred: missing bundle files:", file=sys.stderr)
        for rel in missing:
            print(f"  {rel}", file=sys.stderr)
        return 1

    errors = validate_plist(root / "info.plist")
    errors += check_node_syntax(root)
    if errors:
        print("build-alfred: validation failed:", file=sys.stderr)
        for err in errors:
            print(f"  {err}", file=sys.stderr)
        return 1

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as bundle:
        for rel in BUNDLE_FILES:
            bundle.write(root / rel, arcname=rel)

    # Read the artifact back: the zip must list info.plist at the bundle root.
    with zipfile.ZipFile(out) as bundle:
        names = bundle.namelist()
    if "info.plist" not in names:
        print("build-alfred: info.plist is not at the bundle root", file=sys.stderr)
        return 1

    print(f"build-alfred: wrote {out}")
    for name in names:
        print(f"  {name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
