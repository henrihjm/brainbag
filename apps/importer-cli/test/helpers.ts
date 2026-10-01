// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { chmod, mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Writable } from 'node:stream'
import type { CliDeps } from '../src/cli.js'
import { classifyTargets, executeNativePlan } from '../src/executor.js'
import type { Importer, SourceId } from '../src/types.js'

export async function makeTempDir(prefix: string): Promise<string> {
  return mkdtemp(path.join(tmpdir(), `brainbag-${prefix}-`))
}

export interface TestEnv {
  home: string
  store: string
  sourceDir: string
  fakeBmPath: string
  env: NodeJS.ProcessEnv
  manifestsDir: string
  backupsDir: string
}

/** Isolated home + store + fake bm executable; the env resolves all three. */
export async function makeTestEnv(): Promise<TestEnv> {
  const home = await makeTempDir('home')
  const store = path.join(home, 'basic-memory')
  const sourceDir = path.join(home, 'source')
  const binDir = path.join(home, 'bin')
  const fakeBmPath = path.join(binDir, 'bm')
  await Promise.all([
    mkdir(store, { recursive: true }),
    mkdir(sourceDir, { recursive: true }),
    mkdir(binDir, { recursive: true }),
  ])
  await writeFile(fakeBmPath, '#!/bin/sh\nexit 0\n')
  await chmod(fakeBmPath, 0o755)
  const stateBase = path.join(home, '.local', 'state')
  return {
    home,
    store,
    sourceDir,
    fakeBmPath,
    env: {
      XDG_STATE_HOME: stateBase,
      BRAINBAG_STORE: store,
      BRAINBAG_BM_PATH: fakeBmPath,
    },
    manifestsDir: path.join(stateBase, 'brainbag', 'manifests'),
    backupsDir: path.join(stateBase, 'brainbag', 'backups'),
  }
}

export function collectStream(): { stream: NodeJS.WritableStream; text: () => string } {
  const chunks: Buffer[] = []
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(chunk as Buffer)
      callback()
    },
  })
  return { stream, text: () => Buffer.concat(chunks).toString('utf8') }
}

/** A `now` that advances one minute per call, so manifest ids sort chronologically. */
export function nowSequence(start = new Date('2026-09-24T12:00:00Z')): () => Date {
  let tick = 0
  return () => new Date(start.getTime() + tick++ * 60_000)
}

export interface TestHarness {
  deps: CliDeps
  stdout: () => string
  stderr: () => string
  reindexCalls: Array<{ bmPath: string; storePath: string }>
}

export function testDeps(env: TestEnv, overrides: Partial<CliDeps> = {}): TestHarness {
  const out = collectStream()
  const err = collectStream()
  const reindexCalls: Array<{ bmPath: string; storePath: string }> = []
  const deps: CliDeps = {
    env: env.env,
    home: env.home,
    stdout: out.stream,
    stderr: err.stream,
    tty: false,
    now: nowSequence(),
    resolveBm: async () => env.fakeBmPath,
    spawnReindex: async (bmPath, storePath) => {
      reindexCalls.push({ bmPath, storePath })
    },
    importers: {},
    ...overrides,
  }
  return { deps, stdout: out.text, stderr: err.text, reindexCalls }
}

export interface SyntheticDraft {
  sourceItem: string
  targetPath: string
  content: string
}

/** Shorthand for drafts whose target path equals their vault-relative path. */
export function syntheticImporterDrafts(
  items: Array<{ rel: string; content: string }>,
): SyntheticDraft[] {
  return items.map((item) => ({
    sourceItem: item.rel,
    targetPath: item.rel,
    content: item.content,
  }))
}

/**
 * The in-test importer proving the framework: plan via the shared classifier,
 * run via the native executor — exactly what a real native importer will do.
 */
export function syntheticImporter(drafts: SyntheticDraft[]): Importer {
  const source: SourceId = 'md'
  return {
    source,
    async plan(_input, opts) {
      const notes = await classifyTargets(opts.storePath, drafts, opts.overwrite)
      return { source, notes, skipped: [] }
    },
    async run(plan, opts, on) {
      return executeNativePlan(plan, opts, on)
    },
  }
}

export async function writeStoreFile(
  store: string,
  rel: string,
  content: string,
): Promise<string> {
  const abs = path.join(store, rel)
  await mkdir(path.dirname(abs), { recursive: true })
  await writeFile(abs, content, 'utf8')
  return abs
}
