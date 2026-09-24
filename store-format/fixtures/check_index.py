#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Henri Makivirta

"""Check that the fixture tree and the README index agree.

Stdlib only. Run from anywhere:

    python3 store-format/fixtures/check_index.py

Asserts:
1. Every fixture file (every .md under this directory except README.md) is
   covered by README.md - its repo-relative path appears in the index.
2. Every rule ID from the SPEC v1 rule catalog appears in README.md, so the
   corpus exercises all eleven rules.

Exit 0 when the tree and index agree; exit 1 with a report otherwise.
"""

import os
import sys

RULE_IDS = [
    "frontmatter.parse",
    "title.required",
    "permalink.required",
    "permalink.duplicate",
    "permalink.shape",
    "type.required",
    "timestamps.order",
    "link.dangling",
    "note.version-missing",
    "version.unknown-future",
    "folder.filename-divergence",
]


def find_fixtures(root):
    """Return repo-relative POSIX paths of every .md fixture except README.md."""
    found = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames.sort()
        for name in sorted(filenames):
            if not name.endswith(".md") or name == "README.md":
                continue
            relative = os.path.relpath(os.path.join(dirpath, name), root)
            found.append(relative.replace(os.sep, "/"))
    return found


def main():
    root = os.path.dirname(os.path.abspath(__file__))
    with open(os.path.join(root, "README.md"), "r", encoding="utf-8") as handle:
        readme = handle.read()

    failures = []

    fixtures = find_fixtures(root)
    if not fixtures:
        failures.append("no fixture files found under " + root)

    missing_paths = [path for path in fixtures if path not in readme]
    for path in missing_paths:
        failures.append("README does not cover fixture: " + path)

    missing_rules = [rule for rule in RULE_IDS if rule not in readme]
    for rule in missing_rules:
        failures.append("README does not mention rule ID: " + rule)

    indexed = len(fixtures) - len(missing_paths)
    covered = len(RULE_IDS) - len(missing_rules)
    print("fixtures indexed: %d/%d" % (indexed, len(fixtures)))
    print("rule IDs covered: %d/%d" % (covered, len(RULE_IDS)))

    if failures:
        for failure in failures:
            print("FAIL: " + failure, file=sys.stderr)
        return 1

    print("OK: fixture tree matches README index")
    return 0


if __name__ == "__main__":
    sys.exit(main())
