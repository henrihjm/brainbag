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

## Store

Captures write directly to the Basic Memory store at `~/basic-memory`
(never through the REST API, never inside this repo — AGENTS.md).
