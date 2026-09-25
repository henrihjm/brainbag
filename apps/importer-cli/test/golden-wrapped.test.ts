import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { runCli } from '../src/cli.js'
import { findBm } from '../src/bm.js'
import { ChatgptImporter } from '../src/importers/chatgpt.js'
import { ClaudeImporter } from '../src/importers/claude.js'
import { chatgptDatePrefix, predictedChatPath } from '../src/importers/bm-naming.js'
import { snapshotStore } from '../src/store.js'
import type { TestEnv } from './helpers.js'
import { testDeps, type TestHarness } from './helpers.js'

/**
 * Golden-file tests against the REAL `bm import` (spec acceptance criterion 6):
 * real bm runs in a HOME-isolated temp project, and the assertions pin the
 * produced note paths and note shape, plus the wrapper guarantees — manifest
 * equal to the actual store diff, dry-run zero writes, undo byte-equality.
 * Skipped when bm is not installed (CI installs it; see importer-cli.yml).
 */

const bmPath = await findBm(process.env)

const FIXTURES = path.resolve(import.meta.dirname, 'fixtures')
const CHATGPT_FIXTURE = path.join(FIXTURES, 'chatgpt', 'conversations.json')
const CLAUDE_FIXTURE = path.join(FIXTURES, 'claude', 'conversations.json')

interface GoldenEnv extends TestEnv {
  isoHome: string
}

async function makeGoldenEnv(): Promise<GoldenEnv> {
  const isoHome = await mkdtemp(path.join(tmpdir(), 'brainbag-wrapped-golden-'))
  const store = path.join(isoHome, 'basic-memory')
  await mkdir(store, { recursive: true })
  const stateBase = path.join(isoHome, '.local', 'state')
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: isoHome,
    XDG_STATE_HOME: stateBase,
    BRAINBAG_STORE: store,
    BASIC_MEMORY_SEMANTIC_SEARCH_ENABLED: 'false',
    ...(bmPath === null ? {} : { BRAINBAG_BM_PATH: bmPath }),
  }
  const execFileAsync = promisify(execFile)
  // Register the isolated store as bm's default project — the same isolation
  // the bm-smoke test proves works offline with semantic search disabled.
  await execFileAsync(bmPath ?? 'bm', ['project', 'add', 'golden', store, '--default'], { env })
  return {
    isoHome,
    home: isoHome,
    store,
    sourceDir: isoHome,
    fakeBmPath: bmPath ?? 'bm',
    env,
    manifestsDir: path.join(stateBase, 'brainbag', 'manifests'),
    backupsDir: path.join(stateBase, 'brainbag', 'backups'),
  }
}

function wiredDeps(env: GoldenEnv): TestHarness {
  return testDeps(env, {
    importers: {
      chatgpt: new ChatgptImporter({ env: env.env }),
      claude: new ClaudeImporter({ env: env.env }),
    },
  })
}

async function readManifest(env: GoldenEnv): Promise<{
  id: string
  entries: Array<{ file: string; action: string; backup?: string }>
}> {
  const files = (await readdir(env.manifestsDir)).sort()
  expect(files.length, 'at least one manifest written').toBeGreaterThanOrEqual(1)
  const latest = files[files.length - 1]
  if (latest === undefined) throw new Error('unreachable')
  return JSON.parse(await readFile(path.join(env.manifestsDir, latest), 'utf8'))
}

describe.skipIf(bmPath === null)('wrapped golden (real bm)', () => {
  it(
    'ChatGPT: dry-run writes nothing, import matches bm naming, manifest equals the store diff',
    async () => {
      const env = await makeGoldenEnv()

      // Dry run: zero writes, plan names the predicted bm paths.
      const dry = wiredDeps(env)
      const dryCode = await runCli(['import', 'chatgpt', CHATGPT_FIXTURE, '--dry-run'], dry.deps)
      expect(dryCode).toBe(0)
      expect(await snapshotStore(env.store)).toEqual(new Map())
      expect(dry.stdout()).toContain(
        predictedChatPath('conversations', chatgptDatePrefix(1699976000), 'Rust basics'),
      )

      // Real import.
      const harness = wiredDeps(env)
      const code = await runCli(['import', 'chatgpt', CHATGPT_FIXTURE], harness.deps)
      expect(code).toBe(0)
      expect(harness.stdout()).toContain('created 2, updated 0')

      // Golden: bm wrote the paths we predicted, with the bm note shape.
      const rustPath = predictedChatPath('conversations', chatgptDatePrefix(1699976000), 'Rust basics')
      const note = await readFile(path.join(env.store, rustPath), 'utf8')
      expect(note).toContain('type: conversation')
      expect(note).toContain('# Rust basics')
      const userAt = note.indexOf('### User')
      const assistantAt = note.indexOf('### Assistant')
      expect(userAt).toBeGreaterThanOrEqual(0)
      expect(assistantAt).toBeGreaterThan(userAt)
      expect(note.indexOf('What is Rust?')).toBeGreaterThan(userAt)
      expect(note).not.toContain('visually hidden setup note')

      // Manifest equals the actual store diff, entry for entry.
      const manifest = await readManifest(env)
      const storeFiles = [...(await snapshotStore(env.store)).keys()].sort()
      expect(manifest.entries.map((e) => e.file).sort()).toEqual(storeFiles)
      expect(manifest.entries.every((e) => e.action === 'created')).toBe(true)
    },
    180_000,
  )

  it(
    'ChatGPT: undo restores the pre-import store byte-for-byte',
    async () => {
      const env = await makeGoldenEnv()
      const harness = wiredDeps(env)
      expect(await runCli(['import', 'chatgpt', CHATGPT_FIXTURE], harness.deps)).toBe(0)
      expect((await snapshotStore(env.store)).size).toBe(2)

      const undo = wiredDeps(env)
      expect(await runCli(['undo'], undo.deps)).toBe(0)
      expect(await snapshotStore(env.store)).toEqual(new Map())
    },
    180_000,
  )

  it(
    'ChatGPT: --overwrite updates in place and undo restores the pre-import bytes',
    async () => {
      const env = await makeGoldenEnv()
      const first = wiredDeps(env)
      expect(await runCli(['import', 'chatgpt', CHATGPT_FIXTURE], first.deps)).toBe(0)
      const rustPath = predictedChatPath('conversations', chatgptDatePrefix(1699976000), 'Rust basics')
      const bmBytes = await readFile(path.join(env.store, rustPath), 'utf8')

      // Simulate a user edit, then re-import with --overwrite.
      await writeFile(path.join(env.store, rustPath), `user edit\n${bmBytes}`)
      const second = wiredDeps(env)
      expect(await runCli(['import', 'chatgpt', CHATGPT_FIXTURE, '--overwrite'], second.deps)).toBe(0)
      const manifest = await readManifest(env)
      const updated = manifest.entries.find((e) => e.file === rustPath)
      expect(updated?.action).toBe('updated')
      expect(updated?.backup).toBeDefined()

      // Undo puts the user's edited bytes back, not bm's re-import.
      const undo = wiredDeps(env)
      expect(await runCli(['undo'], undo.deps)).toBe(0)
      const restored = await snapshotStore(env.store)
      expect(restored.get(rustPath)).toBe(
        createHash('sha256').update(`user edit\n${bmBytes}`, 'utf8').digest('hex'),
      )
    },
    240_000,
  )

  it(
    'Claude: conversations plus sibling projects.json land with bm paths in one manifest',
    async () => {
      const env = await makeGoldenEnv()
      // The committed fixtures/claude/projects.json sits beside the
      // conversations fixture, so sibling discovery picks it up — the import
      // covers both conversations and both project notes in one manifest.
      const harness = wiredDeps(env)
      const code = await runCli(['import', 'claude', CLAUDE_FIXTURE], harness.deps)
      expect(code).toBe(0)
      expect(harness.stdout()).toContain('created 4')

      const convNote = await readFile(
        path.join(env.store, 'conversations/20250101-Claude_test_chat.md'),
        'utf8',
      )
      expect(convNote).toContain('type: conversation')
      expect(convNote).toContain('# Claude test chat')
      expect(convNote).toContain('What is Basic Memory?')
      expect(convNote.indexOf('What is Basic Memory?')).toBeLessThan(
        convNote.indexOf('A plain-Markdown note store over MCP.'),
      )

      const prompt = await readFile(path.join(env.store, 'projects/Research/prompt-template.md'), 'utf8')
      expect(prompt).toContain('research assistant')
      const doc = await readFile(path.join(env.store, 'projects/Research/docs/Guide_file_txt.md'), 'utf8')
      expect(doc).toContain('body text')

      const manifest = await readManifest(env)
      const storeFiles = [...(await snapshotStore(env.store)).keys()].sort()
      expect(manifest.entries.map((e) => e.file).sort()).toEqual(storeFiles)
    },
    180_000,
  )

  it(
    'Claude: undo restores the pre-import store byte-for-byte',
    async () => {
      const env = await makeGoldenEnv()
      const harness = wiredDeps(env)
      expect(await runCli(['import', 'claude', CLAUDE_FIXTURE], harness.deps)).toBe(0)
      // Two conversations plus the two project notes from the sibling
      // projects.json the fixture carries.
      expect((await snapshotStore(env.store)).size).toBe(4)

      const undo = wiredDeps(env)
      expect(await runCli(['undo'], undo.deps)).toBe(0)
      expect(await snapshotStore(env.store)).toEqual(new Map())
    },
    180_000,
  )
})
