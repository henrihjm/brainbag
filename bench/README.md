# bench — Brainbag recall quality harness

Deterministic corpus, committed golden set, pluggable search adapters, and
pure-function metrics with CI gates — so recall quality can never silently
regress. Spec: Obvious blueprint "Recall quality harness for brainbag".

## Layout

- `src/bench/adapter.py` — the `SearchAdapter` protocol and `Hit` record: the
  seam every search implementation (upstream Basic Memory, Brainbag hybrid,
  grep, the future vault engine) plugs into.
- `src/bench/metrics.py` — pure ranking/latency metrics: hit@k, MRR, p50/p95.

## Commands

    uv sync                        # create .venv, resolve basic-memory==0.23.2
    uv run pytest                  # unit tests
    uv run ruff check .
    uv run ruff format --check .

The `[tool.uv] prerelease = "allow"` setting in `pyproject.toml` is required:
basic-memory 0.23.x needs pre-release dependencies. Keep it — without it, uv
resolves an older basic-memory or fails outright.

Corpus generator, golden set, the three adapters, the runner/gate CLI, and the
CI workflow land in follow-up tasks per the execution plan.
