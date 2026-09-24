"""CLI surface tests: `--help` smoke, `--version`, and exact status output.

The `status` strings are the blueprint's contract — unbound prints
`personal`, bound prints `<store> (primary), personal`.
"""

import os
import subprocess
import sys
from pathlib import Path

from brainbag import bindings, cli

CLI_SRC = Path(__file__).resolve().parent.parent / "src"


def test_help_smoke():
    proc = subprocess.run(
        [sys.executable, "-m", "brainbag", "--help"],
        capture_output=True,
        text=True,
        env={**os.environ, "PYTHONPATH": str(CLI_SRC)},
        check=False,
    )
    assert proc.returncode == 0
    assert "usage:" in proc.stdout
    assert "use" in proc.stdout
    assert "status" in proc.stdout


def test_version_smoke():
    proc = subprocess.run(
        [sys.executable, "-m", "brainbag", "--version"],
        capture_output=True,
        text=True,
        env={**os.environ, "PYTHONPATH": str(CLI_SRC)},
        check=False,
    )
    assert proc.returncode == 0
    assert proc.stdout.startswith("brainbag ")


def test_status_unbound_prints_personal(tmp_path: Path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)

    assert cli.main(["status"]) == 0
    assert capsys.readouterr().out == "personal\n"


def test_status_bound_prints_store_then_personal(tmp_path: Path, monkeypatch, capsys):
    bindings.write_binding(tmp_path, "alpha")
    monkeypatch.chdir(tmp_path)

    assert cli.main(["status"]) == 0
    assert capsys.readouterr().out == "alpha (primary), personal\n"
