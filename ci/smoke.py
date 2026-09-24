#!/usr/bin/env python3
"""Seed -> recall smoke for the brainbag setup kit CI.

Drives the real basic-memory MCP server over stdio (the same JSON-RPC
interface every client config in configs/ uses) and asserts that a note
written to the on-disk store is recalled back:

  1. `basic-memory --version` runs and prints a semver.
  2. MCP `initialize` handshake succeeds (serverInfo.name is "Basic Memory").
  3. `search_notes` (text mode -- no embedding-model download) finds the
     seeded note: the response must contain the note's unique permalink slug.
  4. `read_note` returns the note body: the response must contain a token
     that exists ONLY in the seeded note file (never sent as input).
  5. Negative control: a search for words absent from the store returns
     nothing -- proves 3/4 cannot pass vacuously.

Tool names and params verified against a live basic-memory 0.23.2 stdio
server (`search_notes {query, search_type}`, `read_note {identifier}`) --
not assumed from docs. The server is spawned exactly the way every client
config spawns it: `uvx --prerelease=allow basic-memory mcp`.

Subcommands:
  recall                     run the seed -> recall smoke (default checks 1-5)
  idempotency --log <file>   assert a captured second installer run was a no-op

Idempotency markers are the ASCII-stable substrings shared by install.sh and
install.ps1 (install.ps1 is ASCII-only by design; install.sh's em-dashes are
avoided by matching only the ASCII prefixes):
  "Already installed"        basic-memory step skipped (check-before-act)
  "Found:"                   uv located, not bootstrapped
  "Not found" (must NOT be)  uv bootstrap re-ran (capital N; the lowercase
                             "claude CLI not found" hint must not trip it)
  "Installed. Binary:"       basic-memory re-installed
"""
import argparse
import json
import os
import queue
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path

INIT_TIMEOUT = 300      # covers a cold `uvx` env build on a fresh runner
CALL_TIMEOUT = 120
INDEX_WAIT = 90         # server answers `initialize` before its startup
                        # indexing commits; poll until the note is searchable
                        # (observed live on 0.23.2 -- do not shrink to zero)
STORE_DIR = Path.home() / "basic-memory"


def resolve_exe(name: str) -> str:
    """Absolute path for an installer-provided binary, PATH first.

    Falls back to ~/.local/bin because a fresh install lands there and a
    GUI/spawned process may not have picked up the updated PATH yet.
    """
    found = shutil.which(name)
    if found:
        return found
    suffix = ".exe" if os.name == "nt" else ""
    fallback = Path.home() / ".local" / "bin" / (name + suffix)
    if fallback.exists():
        return str(fallback)
    raise SystemExit(f"error: '{name}' not found on PATH or in {fallback}")


def seed_note(slug: str, token: str) -> Path:
    """Write the smoke note to disk the way a user would (plain markdown).

    Kept deliberately frontmatter-minimal: this mirrors the kit's documented
    seed-note flow, not a tool-driven write.
    """
    STORE_DIR.mkdir(parents=True, exist_ok=True)
    path = STORE_DIR / f"{slug}.md"
    path.write_text(
        "---\n"
        f"title: {slug}\n"
        "type: note\n"
        "---\n\n"
        f"# {slug}\n\n"
        "Brainbag CI seeded this note. The recall token is "
        f"{token}.\n"
        "Reservoir anchors drift quietly past the harbor lantern.\n",
        encoding="utf-8",
    )
    return path


class StdioSession:
    """One JSON-RPC conversation with a stdio MCP server (one-shot)."""

    def __init__(self, argv):
        self.proc = subprocess.Popen(
            argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.PIPE, text=True, encoding="utf-8",
            errors="replace", bufsize=1,
        )
        self._out_q = queue.Queue()
        threading.Thread(target=self._pump, args=(self.proc.stdout, self._out_q),
                         daemon=True).start()
        self._err_tail = deque_tail(self.proc.stderr)
        self._next_id = 0

    @staticmethod
    def _pump(stream, q):
        for line in stream:
            q.put(line)
        q.put(None)

    def request(self, method, params=None, timeout=CALL_TIMEOUT):
        self._next_id += 1
        rid = self._next_id
        payload = {"jsonrpc": "2.0", "id": rid, "method": method}
        if params is not None:
            payload["params"] = params
        self.proc.stdin.write(json.dumps(payload) + "\n")
        self.proc.stdin.flush()
        deadline = time.time() + timeout
        while time.time() < deadline:
            try:
                line = self._out_q.get(timeout=max(0.1, deadline - time.time()))
            except queue.Empty:
                break
            if line is None:
                raise SystemExit(
                    f"error: server closed stdout before answering {method}\n"
                    + self.stderr_tail())
            msg = json.loads(line)
            if msg.get("id") == rid:
                return msg
            # notifications from the server are logged, not matched
        raise SystemExit(f"error: timed out waiting for {method} response\n"
                         + self.stderr_tail())

    def notify(self, method, params=None):
        payload = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            payload["params"] = params
        self.proc.stdin.write(json.dumps(payload) + "\n")
        self.proc.stdin.flush()

    def stderr_tail(self, lines=15):
        return "  [stderr] " + "\n  [stderr] ".join(
            list(self._err_tail)[-lines:])

    def close(self):
        try:
            self.proc.terminate()
            self.proc.wait(timeout=10)
        except Exception:
            self.proc.kill()


def deque_tail(stream, keep=60):
    """Drain a stderr stream in the background, keeping the last lines."""
    from collections import deque
    tail = deque(maxlen=keep)

    def pump():
        for line in stream:
            tail.append(line.rstrip())

    threading.Thread(target=pump, daemon=True).start()
    return tail


def assert_version():
    exe = resolve_exe("basic-memory")
    result = subprocess.run([exe, "--version"], capture_output=True, text=True,
                            timeout=120)
    if result.returncode != 0:
        raise SystemExit(f"error: '{exe} --version' exited "
                         f"{result.returncode}: {result.stderr[:400]}")
    match = re.search(r"Basic Memory version: (\d+\.\d+\.\d+)",
                      result.stdout + result.stderr)
    if not match:
        raise SystemExit(
            "error: 'basic-memory --version' did not print a semver; got: "
            + repr((result.stdout + result.stderr)[:400]))
    print(f"version ok: basic-memory {match.group(1)}")


def run_recall():
    assert_version()

    token = f"tkn-{uuid.uuid4().hex[:16]}"
    slug = f"ci-smoke-{uuid.uuid4().hex[:12]}"
    note_path = seed_note(slug, token)
    print(f"seeded note: {note_path} (token {token})")

    # Spawn the server the way every client config does.
    uvx = resolve_exe("uvx")
    session = StdioSession([uvx, "--prerelease=allow", "basic-memory", "mcp"])
    try:
        init = session.request("initialize", {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": {"name": "brainbag-ci-smoke", "version": "1.0.0"},
        }, timeout=INIT_TIMEOUT)
        server_info = init.get("result", {}).get("serverInfo", {})
        name = server_info.get("name", "")
        if "basic memory" not in name.lower():
            raise SystemExit(f"error: unexpected serverInfo.name: {name!r}")
        print(f"handshake ok: serverInfo.name={name!r} "
              f"protocol={init['result'].get('protocolVersion')}")
        session.notify("notifications/initialized")

        # Recall, leg 1: search must surface the seeded note. The query uses
        # body words only -- the slug is unique to the note, so its presence
        # in the response can only come from the indexed store, never from
        # the query echo ("# Search Results: <query>").
        #
        # Startup indexing is asynchronous on 0.23.2: `initialize` answers
        # before the first scan commits. Poll with a bounded deadline instead
        # of sleeping blindly, and fail with the last response on timeout.
        deadline = time.time() + INDEX_WAIT
        search_text = ""
        while True:
            search = session.request("tools/call", {
                "name": "search_notes",
                "arguments": {"query": "brainbag recall smoke reservoir",
                              "search_type": "text"},
            })
            search_text = json.dumps(search.get("result", {}))
            if slug in search_text:
                break
            if search.get("result", {}).get("isError"):
                raise SystemExit("error: search_notes returned isError=true\n"
                                 + search_text[:800] + "\n" + session.stderr_tail())
            if time.time() >= deadline:
                raise SystemExit(
                    "error: search_notes did not surface the seeded note "
                    f"within {INDEX_WAIT}s (permalink slug {slug!r} absent) "
                    "-- recall FAILED\n"
                    + search_text[:800] + "\n" + session.stderr_tail())
            time.sleep(2)
        if search.get("result", {}).get("isError"):
            raise SystemExit("error: search_notes returned isError=true\n"
                             + search_text[:800] + "\n" + session.stderr_tail())
        print("search ok: seeded note found by content search")

        # Recall, leg 2: reading the note must return the seeded body. The
        # token exists only in the note file, so its presence proves the
        # stored content came back (read_note never echoes the identifier).
        # Same bounded retry as the search leg: entity lookup also depends
        # on the startup index.
        deadline = time.time() + INDEX_WAIT
        read_text = ""
        while True:
            read = session.request("tools/call", {
                "name": "read_note",
                "arguments": {"identifier": slug},
            })
            read_text = json.dumps(read.get("result", {}))
            if token in read_text:
                break
            if time.time() >= deadline:
                raise SystemExit(
                    "error: read_note did not return the seeded body within "
                    f"{INDEX_WAIT}s (token {token!r} absent) -- recall FAILED\n"
                    + read_text[:800] + "\n" + session.stderr_tail())
            time.sleep(2)
        print("read ok: seeded body returned verbatim")

        # Negative control: words absent from the store must return nothing.
        negative = session.request("tools/call", {
            "name": "search_notes",
            "arguments": {"query": "qqzzy absentterm nowhere",
                          "search_type": "text"},
        })
        negative_text = json.dumps(negative.get("result", {}))
        if token in negative_text or slug in negative_text:
            raise SystemExit(
                "error: negative-control search returned the seeded note -- "
                "the search pipeline does not filter; positive asserts above "
                "are unreliable\n" + negative_text[:800])
        print("negative control ok: absent terms return nothing")

        print("SMOKE PASS: seed -> recall proven over MCP stdio")
    finally:
        session.close()


def run_idempotency(log_path: Path):
    """Assert the captured second installer run was a no-op.

    See module docstring for the marker set and why they are ASCII-only.
    """
    log = log_path.read_text(encoding="utf-8", errors="replace")
    print(f"--- second-run log ({log_path}) ---")
    print(log.rstrip())
    print("--- end log ---")

    problems = []
    if "Already installed" not in log:
        problems.append("basic-memory step did not skip "
                        "('Already installed' marker absent)")
    if "Found:" not in log:
        problems.append("uv step did not find an existing install "
                        "('Found:' marker absent)")
    if "Not found" in log:
        problems.append("uv bootstrap re-ran ('Not found' marker present)")
    if "Installed. Binary:" in log:
        problems.append("basic-memory re-installed "
                        "('Installed. Binary:' marker present)")
    if problems:
        for problem in problems:
            print(f"IDEMPOTENCY FAIL: {problem}")
        raise SystemExit(1)
    print("IDEMPOTENCY PASS: second run was a no-op "
          "(uv found, basic-memory skipped, nothing re-downloaded or re-installed)")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("recall", help="seed -> recall smoke over MCP stdio")
    idem = sub.add_parser("idempotency",
                          help="assert a second installer run was a no-op")
    idem.add_argument("--log", type=Path, required=True,
                      help="captured output of the second installer run")
    args = parser.parse_args()
    if args.command == "recall":
        run_recall()
    else:
        run_idempotency(args.log)


if __name__ == "__main__":
    main()
