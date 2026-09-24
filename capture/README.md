# brainbag capture

The capture CLI for the capture pipeline: any thought filed as a well-formed
note in under five seconds, without opening an editor.

## Status — scaffold

This workspace is the scaffold sibling of the capture-pipeline release train
(9 PRs). It ships the toolchain only: TypeScript strict + ESM on Node 20,
ESLint, Vitest, and a `brainbag` bin stub that parses arguments and answers
`--help` / `--version`. The pipeline itself (classifier → templates → dedupe →
file/inbox) lands in sibling PRs.

## Commands

    npm run lint        ESLint (flat config)
    npm run typecheck   tsc --noEmit (strict)
    npm test            Vitest
    npm run build       tsc → dist/

The bin is `brainbag` (dist/index.js after build):
`node dist/index.js --help`.

## Configuration

Config lives at `~/.config/brainbag/config.toml` (or
`$XDG_CONFIG_HOME/brainbag/config.toml`), created by the installer. Layers,
lowest to highest: spec defaults < config.toml < runtime overrides. Every key
is optional; the spec defaults are `store.path = "~/basic-memory"`,
`inbox = "inbox"`, `filing.confidence_threshold = 0.62`, `dedupe = true`,
`dedupe_similarity = 0.85`, `clipboard.command = "pbpaste"`, and a poller
section (`imap.gmail.com:993`, mailbox `[Gmail]/brainbag`, subject tag
`#brainbag`, 60 s interval, state in `~/.local/state/brainbag/`). Path values
must be absolute or start with `~/` — they are expanded against the real home
directory at load, never resolved against the working directory (the store
stays out of this repo — AGENTS.md). Unknown keys and out-of-range values are
hard errors, not silent fallbacks.

## Store

Captures write directly to the Basic Memory store at `~/basic-memory`
(never through the REST API, never inside this repo — AGENTS.md).
