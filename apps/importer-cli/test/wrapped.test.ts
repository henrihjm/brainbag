import { chmod, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { runCli, type CliDeps } from '../src/cli.js'
import { ChatgptImporter } from '../src/importers/chatgpt.js'
import { ClaudeImporter } from '../src/importers/claude.js'
import { chatgptDatePrefix, predictedChatPath } from '../src/importers/bm-naming.js'
import { snapshotStore } from '../src/store.js'
import type { ImportOptions, SourceRef } from '../src/types.js'
import { makeTempDir, testDeps, writeStoreFile, type TestEnv } from './helpers.js'

const execFileAsync = promisify(execFile)

/**
 * Unit tests for the wrapped ChatGPT/Claude importers against a scripted bm
 * test double (see FAKE_BM below). They verify the wrapper mechanics —
 * plan classification, conflict filtering, diff manifests, backups, undo,
 * partial failure — independently of real basic-memory, which the golden
 * tests (golden-wrapped.test.ts) cover against the real bm binary.
 */

const FIXTURES = path.resolve(import.meta.dirname, 'fixtures')
const CHATGPT_FIXTURE = path.join(FIXTURES, 'chatgpt', 'conversations.json')
const CLAUDE_FIXTURE = path.join(FIXTURES, 'claude', 'conversations.json')
const CLAUDE_PROJECTS_FIXTURE = path.join(FIXTURES, 'claude', 'projects.json')

interface WrappedEnv extends TestEnv {
  callsFile: string
}

/**
 * bm test double: writes the same note paths bm 0.23.2 writes (calibrated in
 * bm-naming.ts), logs its invocations, and supports scripted failure modes:
 * FAKE_BM_FAIL_AFTER=n exits 1 after n notes; FAKE_BM_DELETE=<rel> deletes a
 * pre-existing store file first.
 */
const FAKE_BM = `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const args = process.argv.slice(2)
const store = process.env.FAKE_BM_STORE
if (process.env.FAKE_BM_CALLS) fs.appendFileSync(process.env.FAKE_BM_CALLS, args.join(' ') + '\\n')
if (process.env.FAKE_BM_DELETE) fs.rmSync(path.join(store, process.env.FAKE_BM_DELETE), { force: true })
const failAfter = process.env.FAKE_BM_FAIL_AFTER !== undefined ? Number(process.env.FAKE_BM_FAIL_AFTER) : Infinity
let written = 0
const note = (rel, content) => {
  if (written >= failAfter) {
    process.stderr.write('fake bm: scripted failure after ' + written + ' notes\\n')
    process.exit(1)
  }
  const abs = path.join(store, rel)
  fs.mkdirSync(path.dirname(abs), { recursive: true })
  fs.writeFileSync(abs, content)
  written += 1
}
const clean = (t) => {
  const cleaned = t
    .replace(/[\\s\\-.:/\\\\[\\]()]+/g, '_')
    .split('')
    .filter((c) => /[\\p{L}\\p{N}_]/u.test(c))
    .join('')
  return cleaned.length > 0 ? cleaned.slice(0, 100) : 'untitled'
}
const ymdChatgpt = (secs) => {
  const d = new Date((Number(secs) || 86400) * 1000)
  return '' + d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0')
}
if (args[0] !== 'import') process.exit(2)
if (args[1] === 'chatgpt') {
  const data = JSON.parse(fs.readFileSync(args[2], 'utf8'))
  const folder = args[4] ?? 'conversations'
  for (const c of data) {
    note(path.join(folder, ymdChatgpt(c.create_time) + '-' + clean(c.title) + '.md'), '# ' + c.title + '\\n\\nimported by fake bm\\n')
  }
} else if (args[1] === 'claude' && args[2] === 'conversations') {
  const data = JSON.parse(fs.readFileSync(args[3], 'utf8'))
  const folder = args[5] ?? 'conversations'
  for (const c of data) {
    const ymd = String(c.created_at).slice(0, 10).replace(/-/g, '')
    note(path.join(folder, ymd + '-' + clean(c.name) + '.md'), '# ' + c.name + '\\n\\nimported by fake bm\\n')
  }
} else if (args[1] === 'claude' && args[2] === 'projects') {
  const data = JSON.parse(fs.readFileSync(args[3], 'utf8'))
  const base = args[5] ?? 'projects'
  for (const p of data) {
    const dir = clean(p.name)
    if (p.prompt_template) note(path.join(base, dir, 'prompt-template.md'), p.prompt_template + '\\n')
    for (const doc of p.docs ?? []) {
      note(path.join(base, dir, 'docs', clean(doc.filename) + '.md'), doc.content + '\\n')
    }
  }
} else {
  process.exit(2)
}
process.exit(0)
`

async function makeWrappedEnv(): Promise<WrappedEnv> {
  const home = await makeTempDir('wrapped')
  const store = path.join(home, 'basic-memory')
  const sourceDir = path.join(home, 'source')
  const binDir = path.join(home, 'bin')
  const fakeBmPath = path.join(binDir, 'bm')
  const callsFile = path.join(home, 'bm-calls.log')
  await Promise.all([mkdir(store, { recursive: true }), mkdir(sourceDir, { recursive: true }), mkdir(binDir, { recursive: true })])
  await writeFile(fakeBmPath, FAKE_BM)
  await chmod(fakeBmPath, 0o755)
  const stateBase = path.join(home, '.local', 'state')
  return {
    home,
    store,
    sourceDir,
    fakeBmPath,
    callsFile,
    env: {
      XDG_STATE_HOME: stateBase,
      BRAINBAG_STORE: store,
      BRAINBAG_BM_PATH: fakeBmPath,
      FAKE_BM_STORE: store,
      FAKE_BM_CALLS: callsFile,
    },
    manifestsDir: path.join(stateBase, 'brainbag', 'manifests'),
    backupsDir: path.join(stateBase, 'brainbag', 'backups'),
  }
}

let env: WrappedEnv

beforeEach(async () => {
  env = await makeWrappedEnv()
})

function wiredDeps(overrides: Partial<CliDeps> = {}): ReturnType<typeof testDeps> {
  return testDeps(env, {
    importers: {
      chatgpt: new ChatgptImporter({ env: env.env }),
      claude: new ClaudeImporter({ env: env.env }),
    },
    ...overrides,
  })
}

function importOpts(sourcePath: string, overrides: Partial<ImportOptions> = {}): ImportOptions {
  return {
    folder: undefined,
    overwrite: false,
    storePath: env.store,
    sourcePath,
    manifestId: 'imp_test_00000000',
    backupsDir: env.backupsDir,
    ...overrides,
  }
}

function sourceOf(file: string): SourceRef {
  return { path: file }
}

async function readManifest(): Promise<{ id: string; entries: Array<{ file: string; action: string; backup?: string }> }> {
  const files = await readdir(env.manifestsDir)
  expect(files.length, 'exactly one manifest written').toBe(1)
  const only = files[0]
  if (only === undefined) throw new Error('unreachable')
  return JSON.parse(await readFile(path.join(env.manifestsDir, only), 'utf8'))
}

describe('wrapped ChatGPT importer (fake bm)', () => {
  it('plans create/skip per predicted bm path without touching anything', async () => {
    await writeStoreFile(env.store, 'conversations/20231114-Rust_basics.md', 'existing note')
    const importer = new ChatgptImporter({ env: env.env })
    const before = await snapshotStore(env.store)
    const plan = await importer.plan(sourceOf(CHATGPT_FIXTURE), importOpts(CHATGPT_FIXTURE))
    expect(await snapshotStore(env.store)).toEqual(before)

    expect(plan.source).toBe('chatgpt')
    expect(plan.notes).toHaveLength(2)
    const first = plan.notes[0]
    const second = plan.notes[1]
    expect(first).toMatchObject({
      targetPath: predictedChatPath('conversations', chatgptDatePrefix(1699976000), 'Rust basics'),
      action: 'skip',
      reason: 'note already exists (use --overwrite to update it)',
    })
    expect(second).toMatchObject({
      targetPath: predictedChatPath('conversations', chatgptDatePrefix(1700000000), 'Second chat / with punctuation!'),
      action: 'create',
    })
  })

  it('dry-run prints the plan and writes nothing', async () => {
    const harness = wiredDeps()
    const before = await snapshotStore(env.store)
    const code = await runCli(['import', 'chatgpt', CHATGPT_FIXTURE, '--dry-run'], harness.deps)
    expect(code).toBe(0)
    expect(await snapshotStore(env.store)).toEqual(before)
    expect(await readdir(env.manifestsDir).catch(() => [])).toEqual([])
    expect(harness.stdout()).toContain('Dry run')
    expect(harness.stdout()).toContain('Rust_basics')
  })

  it('imports and records a manifest equal to the store diff', async () => {
    const harness = wiredDeps()
    const code = await runCli(['import', 'chatgpt', CHATGPT_FIXTURE], harness.deps)
    expect(code).toBe(0)
    expect(harness.stdout()).toContain('created 2, updated 0')

    const manifest = await readManifest()
    const storeFiles = [...(await snapshotStore(env.store)).keys()].sort()
    expect(manifest.entries.map((e) => e.file).sort()).toEqual(storeFiles)
    expect(manifest.entries.every((e) => e.action === 'created')).toBe(true)
    // bm always receives a materialized conversations.json (uniform path for
    // zip and bare-json sources), with conflicts already filtered out.
    const calls = await readFile(env.callsFile, 'utf8')
    expect(calls).toMatch(/^import chatgpt \S+ --folder conversations\n$/)
  })

  it('skips existing notes by filtering them out of what bm receives', async () => {
    const existing = 'conversations/20231114-Rust_basics.md'
    await writeStoreFile(env.store, existing, 'user edited this note')
    const harness = wiredDeps()
    const code = await runCli(['import', 'chatgpt', CHATGPT_FIXTURE], harness.deps)
    expect(code).toBe(0)
    expect(harness.stdout()).toContain('created 1, updated 0, skipped 1')
    expect(await readFile(path.join(env.store, existing), 'utf8')).toBe('user edited this note')
    const manifest = await readManifest()
    expect(manifest.entries.map((e) => e.file)).not.toContain(existing)
  })

  it('with --overwrite updates the note, backs it up, and undo restores it', async () => {
    const existing = 'conversations/20231114-Rust_basics.md'
    const preImport = 'user edited this note\n'
    await writeStoreFile(env.store, existing, preImport)
    const harness = wiredDeps()
    const code = await runCli(['import', 'chatgpt', CHATGPT_FIXTURE, '--overwrite'], harness.deps)
    expect(code).toBe(0)
    expect(harness.stdout()).toContain('created 1, updated 1')

    const manifest = await readManifest()
    const updated = manifest.entries.find((e) => e.file === existing)
    expect(updated?.action).toBe('updated')
    const backupRel = updated?.backup
    expect(backupRel).toBeDefined()
    const backupBytes = await readFile(path.join(env.backupsDir, backupRel ?? ''))
    expect(backupBytes.toString('utf8')).toBe(preImport)

    const undoHarness = wiredDeps()
    expect(await runCli(['undo'], undoHarness.deps)).toBe(0)
    const restored = await snapshotStore(env.store)
    // The created note is removed and the updated one restored — only the
    // pre-import note remains.
    expect(restored.size).toBe(1)
    expect(restored.get(existing)).toBe(
      createHash('sha256').update(preImport, 'utf8').digest('hex'),
    )
  }, 20_000)

  it('demotes collisions to the last conversation, matching bm last-write-wins', async () => {
    const colliding = path.join(env.sourceDir, 'colliding.json')
    const conversation = (title: string, body: string): unknown => ({
      title,
      create_time: 1699976000.0,
      update_time: 1699976100.0,
      mapping: {
        root: { id: 'root', parent: null, children: ['m1'] },
        m1: {
          id: 'm1',
          parent: 'root',
          children: [],
          message: { id: 'm1', author: { role: 'user' }, create_time: 1699976001.0, content: { content_type: 'text', parts: [body] } },
        },
      },
      current_node: 'm1',
    })
    await writeFile(colliding, JSON.stringify([conversation('Same Title', 'first'), conversation('Same Title', 'second')]))
    const importer = new ChatgptImporter({ env: env.env })
    const plan = await importer.plan(sourceOf(colliding), importOpts(colliding))
    expect(plan.notes[0]).toMatchObject({ action: 'skip' })
    expect(plan.notes[0]?.reason).toContain('shares its predicted note path')
    expect(plan.notes[1]).toMatchObject({ action: 'create' })
  })

  it('survives a mid-run bm failure with a truthful manifest undo can restore', async () => {
    env.env.FAKE_BM_FAIL_AFTER = '1'
    const harness = wiredDeps()
    const code = await runCli(['import', 'chatgpt', CHATGPT_FIXTURE], harness.deps)
    expect(code).toBe(1)
    expect(harness.stderr()).toContain('bm import failed')
    expect(harness.stderr()).toContain('records what was written')

    const manifest = await readManifest()
    expect(manifest.entries).toHaveLength(1)
    expect(manifest.entries[0]).toMatchObject({ action: 'created' })

    const beforeUndo = await snapshotStore(env.store)
    const undoHarness = wiredDeps()
    expect(await runCli(['undo'], undoHarness.deps)).toBe(0)
    expect((await snapshotStore(env.store)).size).toBe(beforeUndo.size - 1)
  }, 20_000)

  it('accepts a zip carrying conversations.json and numbered shard zips', async () => {
    const zipPath = path.join(env.sourceDir, 'chatgpt-export.zip')
    await writeFile(zipPath, await buildZip([[CONVERSATIONS_JSON_NAME, await readFile(CHATGPT_FIXTURE)]]))
    const harness = wiredDeps()
    const code = await runCli(['import', 'chatgpt', zipPath], harness.deps)
    expect(code).toBe(0)
    expect(harness.stdout()).toContain('created 2')

    const shardZip = path.join(env.sourceDir, 'chatgpt-shards.zip')
    const shardA = Buffer.from(JSON.stringify([{ title: 'Shard A', create_time: 1699976000.0, mapping: { root: { id: 'root', parent: null, children: [] } }, current_node: 'root' }]))
    const shardB = Buffer.from(JSON.stringify([{ title: 'Shard B', create_time: 1700000000.0, mapping: { root: { id: 'root', parent: null, children: [] } }, current_node: 'root' }]))
    const inner = await buildZip([
      ['conversations-001.json', shardB],
      ['conversations-000.json', shardA],
    ])
    await writeFile(shardZip, await buildZip([['data.zip', inner]]))
    const shardHarness = wiredDeps()
    const shardCode = await runCli(['import', 'chatgpt', shardZip], shardHarness.deps)
    expect(shardCode).toBe(0)
    expect(shardHarness.stdout()).toContain('created 2')
    const notes = (await snapshotStore(env.store))
    expect(notes.has('conversations/20231114-Shard_A.md')).toBe(true)
    expect(notes.has('conversations/20231114-Shard_B.md')).toBe(true)
  }, 30_000)

  it('validates the whole export before bm runs', async () => {
    const malformed = path.join(env.sourceDir, 'malformed.json')
    await writeFile(malformed, JSON.stringify([{ title: 'Ok', mapping: {} }, { create_time: 1.0, mapping: {} }]))
    const harness = wiredDeps()
    const code = await runCli(['import', 'chatgpt', malformed], harness.deps)
    expect(code).toBe(1)
    expect(harness.stderr()).toContain('conversation 1')
    expect(harness.stderr()).toContain('nothing was written')
    await expect(readFile(env.callsFile)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await snapshotStore(env.store)).toEqual(new Map())
  })
})

describe('wrapped Claude importer (fake bm)', () => {
  it('imports conversations and the sibling projects.json, all in one manifest', async () => {
    await execFileAsync('cp', [CLAUDE_PROJECTS_FIXTURE, path.join(env.sourceDir, 'projects.json')])
    const harness = wiredDeps()
    const code = await runCli(['import', 'claude', CLAUDE_FIXTURE], harness.deps)
    expect(code).toBe(0)
    expect(harness.stdout()).toContain('created 4')

    const manifest = await readManifest()
    const files = manifest.entries.map((e) => e.file).sort()
    expect(files).toEqual([
      'conversations/20250101-Claude_test_chat.md',
      'conversations/20250202-Second_conversation.md',
      'projects/Research/docs/Guide_file_txt.md',
      'projects/Research/prompt-template.md',
    ])
    const calls = await readFile(env.callsFile, 'utf8')
    expect(calls).toContain('claude conversations')
    expect(calls).toContain('claude projects')
  }, 20_000)

  it('finds projects.json inside a zip export', async () => {
    const zipPath = path.join(env.sourceDir, 'claude-export.zip')
    await writeFile(
      zipPath,
      await buildZip([
        ['conversations.json', await readFile(CLAUDE_FIXTURE)],
        ['projects.json', await readFile(CLAUDE_PROJECTS_FIXTURE)],
      ]),
    )
    const harness = wiredDeps()
    const code = await runCli(['import', 'claude', zipPath], harness.deps)
    expect(code).toBe(0)
    expect(harness.stdout()).toContain('created 4')
  }, 20_000)

  it('locks a whole project when any of its notes exists (no --overwrite)', async () => {
    await execFileAsync('cp', [CLAUDE_PROJECTS_FIXTURE, path.join(env.sourceDir, 'projects.json')])
    await writeStoreFile(env.store, 'projects/Research/docs/Guide_file_txt.md', 'existing doc')
    const harness = wiredDeps()
    const code = await runCli(['import', 'claude', CLAUDE_FIXTURE], harness.deps)
    expect(code).toBe(0)
    // Conversations imported; both project notes skipped as a locked group.
    expect(harness.stdout()).toContain('created 2, updated 0, skipped 2')
    expect(
      await readFile(path.join(env.store, 'projects/Research/docs/Guide_file_txt.md'), 'utf8'),
    ).toBe('existing doc')

    const overwriteHarness = wiredDeps()
    expect(await runCli(['import', 'claude', CLAUDE_FIXTURE, '--overwrite'], overwriteHarness.deps)).toBe(0)
    // bm rewrites the two conversations with identical bytes, so the post-diff
    // honestly reports no change for them; the project notes produce the
    // entries: the prompt template is new, the doc is updated.
    expect(overwriteHarness.stdout()).toContain('created 1, updated 1')
  }, 30_000)

  it('reports bm deleting a pre-existing file as restorable, and undo restores it', async () => {
    await execFileAsync('cp', [CLAUDE_PROJECTS_FIXTURE, path.join(env.sourceDir, 'projects.json')])
    const victim = 'projects/Research/prompt-template.md'
    await writeStoreFile(env.store, victim, 'pre-import prompt')
    env.env.FAKE_BM_DELETE = victim
    const harness = wiredDeps()
    const code = await runCli(['import', 'claude', CLAUDE_FIXTURE], harness.deps)
    expect(code).toBe(1)
    expect(harness.stderr()).toContain('should never touch')

    const manifest = await readManifest()
    const deleted = manifest.entries.find((e) => e.file === victim)
    expect(deleted?.action).toBe('updated')
    expect(deleted?.backup).toBeDefined()
    await expect(readFile(path.join(env.store, victim))).rejects.toMatchObject({ code: 'ENOENT' })

    const undoHarness = wiredDeps()
    expect(await runCli(['undo'], undoHarness.deps)).toBe(0)
    expect(await readFile(path.join(env.store, victim), 'utf8')).toBe('pre-import prompt')
  }, 30_000)
})

const CONVERSATIONS_JSON_NAME = 'conversations.json'

/** Minimal stored-entry zip builder (crc32 computed properly; no compression). */
async function buildZip(entries: Array<[string, Buffer]>): Promise<Buffer> {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const [name, data] of entries) {
    const crc = crc32(data)
    const nameBytes = Buffer.from(name, 'utf8')
    const local = Buffer.alloc(30 + nameBytes.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    local.writeUInt16LE(0, 28)
    nameBytes.copy(local, 30)
    locals.push(local, data)

    const central = Buffer.alloc(46 + nameBytes.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt16LE(0, 12)
    central.writeUInt16LE(0, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(nameBytes.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(offset, 42)
    nameBytes.copy(central, 46)
    centrals.push(central)
    offset += local.length + data.length
  }
  const centralDir = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralDir.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)
  return Buffer.concat([...locals, centralDir, eocd])
}

const CRC_TABLE = new Uint32Array(
  Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  }),
)

function crc32(data: Buffer): number {
  let crc = 0xffffffff
  for (const byte of data) {
    const index = (crc ^ byte) & 0xff
    crc = (CRC_TABLE[index] ?? 0) ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}
