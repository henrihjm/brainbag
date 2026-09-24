import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { Ajv } from 'ajv'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { main, run, USAGE } from './cli.js'
import {
  DEFAULT_GRAPH_DB,
  GRAPH_DB_ENV,
  graphGet,
  graphRelated,
  resolveGraphDbPath,
  startGraphMcpServer,
} from './mcp.js'
import type { EntityDetailResult } from './mcp.js'
import type { GraphMention, GraphRelation, Neighborhood } from './model.js'
import { SqliteGraphStore } from './store.js'

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url))

// The published schema is the cross-language contract; tool output that does
// not conform to it is a failure (spec verification).
const graphSchema = JSON.parse(
  readFileSync(new URL('../schema/graph.schema.json', import.meta.url), 'utf8'),
) as object

function validator(definition: string): (data: unknown) => boolean {
  const ajv = new Ajv({ allErrors: true })
  return ajv.compile({ $ref: `#/definitions/${definition}`, ...graphSchema })
}

describe('resolveGraphDbPath', () => {
  it('prefers the --db flag, then BRAINBAG_GRAPH_DB, then the spec default', () => {
    expect(
      resolveGraphDbPath({ dbFlag: '/tmp/override.sqlite', env: { [GRAPH_DB_ENV]: '/tmp/env.sqlite' } }),
    ).toBe('/tmp/override.sqlite')
    expect(resolveGraphDbPath({ env: { [GRAPH_DB_ENV]: '/tmp/env.sqlite' } })).toBe('/tmp/env.sqlite')
    expect(resolveGraphDbPath({})).toBe(DEFAULT_GRAPH_DB)
  })

  it('defaults to the index co-located with the store (~/basic-memory/.graph)', () => {
    expect(DEFAULT_GRAPH_DB).toMatch(/basic-memory[/\\]\.graph[/\\]index\.sqlite$/)
  })
})

describe('brainbag graph serve-mcp CLI parsing (run stays pure)', () => {
  it('returns the start intent in serveOptions for --db in both flag forms', () => {
    expect(run(['serve-mcp', '--db', '/tmp/idx.sqlite'])).toEqual({
      code: 0,
      stream: 'stdout',
      output: '',
      serveOptions: { db: '/tmp/idx.sqlite' },
    })
    expect(run(['serve-mcp', '--db=/tmp/idx.sqlite']).serveOptions).toEqual({
      db: '/tmp/idx.sqlite',
    })
    // No --db: main() resolves BRAINBAG_GRAPH_DB, then the spec default.
    expect(run(['serve-mcp']).serveOptions).toEqual({ db: undefined })
  })

  it('rejects a valueless --db and unknown arguments with usage on stderr', () => {
    for (const argv of [['serve-mcp', '--db'], ['serve-mcp', '--db', '--other'], ['serve-mcp', '--bogus']]) {
      const result = run(argv)
      expect(result.code).toBe(1)
      expect(result.stream).toBe('stderr')
      expect(result.output).toContain(USAGE)
      expect(result.serveOptions).toBeUndefined()
    }
  })

  it('main() strips the graph group token before dispatching', () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    try {
      expect(main(['graph', '--help'])).toBe(0)
      expect(write).toHaveBeenCalledWith(USAGE)
    } finally {
      write.mockRestore()
    }
  })
})

// The tool handlers against a seeded in-memory store — failure isolation for
// what the over-the-wire integration test can only observe as a whole.
describe('graph tool handlers', () => {
  it('graphRelated returns the structured empty result for an unknown name', async () => {
    const store = new SqliteGraphStore({ dbPath: ':memory:' })
    try {
      const neighborhood = await graphRelated(store, { to: 'no-such-thing' })
      expect(neighborhood.entity).toBeNull()
      expect(neighborhood.related).toEqual([])
    } finally {
      store.close()
    }
  })

  it('graphGet returns the structured empty result for an unknown name', async () => {
    const store = new SqliteGraphStore({ dbPath: ':memory:' })
    try {
      await expect(graphGet(store, { name: 'no-such-thing' })).resolves.toEqual({
        entity: null,
        mentionCount: 0,
        relationCount: 0,
      })
    } finally {
      store.close()
    }
  })
})

// ---------------------------------------------------------------------------
// Integration: spawn the real CLI (`brainbag graph serve-mcp`) as a child
// process, speak MCP over its stdio — initialize handshake first, then tool
// calls — mirroring the repo's install.sh spot-check pattern. The bundle runs
// from inside the package tree so the externalized native/SDK imports resolve.
// The index is seeded through the GraphStore API (the build command lands in a
// later PR; the full fixture corpus arrives in a later task).
// ---------------------------------------------------------------------------

function makeFixture(graph: SqliteGraphStore): void {
  // a-project -[relates_to]-> host-note -[mentions]-> {a-person, a-tool}
  graph.upsertEntity({ id: 'host-note', type: 'note', name: 'Host Note', confidence: 1 })
  graph.upsertEntity({
    id: 'a-person',
    type: 'person',
    name: 'Ada Operator',
    aliases: ['Ada'],
    confidence: 1,
  })
  graph.upsertEntity({ id: 'a-tool', type: 'tool', name: 'basic-memory', confidence: 1 })
  graph.upsertEntity({ id: 'a-project', type: 'project', name: 'Graph Engine', confidence: 1 })
  const mention = (entity: string, line: number): GraphMention => ({
    entity,
    note: 'host-note',
    line,
    signal: 'wikilink',
    confidence: 1,
  })
  graph.recordMention(mention('a-person', 4))
  graph.recordMention(mention('a-tool', 7))
  const relation: GraphRelation = {
    subject: 'a-project',
    predicate: 'relates_to',
    object: 'host-note',
    note: 'host-note',
    line: 12,
    confidence: 1,
  }
  graph.recordRelation(relation)
}

describe('graph MCP server over stdio (integration)', () => {
  let bundleDir: string
  let bundlePath: string
  let dbPath: string

  beforeAll(async () => {
    mkdirSync(join(PACKAGE_ROOT, 'node_modules'), { recursive: true })
    bundleDir = mkdtempSync(join(PACKAGE_ROOT, 'node_modules', '.vitest-mcp-'))
    bundlePath = join(bundleDir, 'cli.mjs')
    await build({
      entryPoints: [join(PACKAGE_ROOT, 'src', 'cli.ts')],
      outfile: bundlePath,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
      // Native module and the SDK resolve from the package's node_modules at
      // runtime; everything else is bundled.
      external: ['better-sqlite3', '@modelcontextprotocol/sdk'],
      sourcemap: false,
      logLevel: 'silent',
    })

    dbPath = join(bundleDir, 'index.sqlite')
    const store = new SqliteGraphStore({ dbPath })
    try {
      makeFixture(store)
    } finally {
      store.close()
    }
  }, 60_000)

  afterAll(() => {
    rmSync(bundleDir, { recursive: true, force: true })
  })

  async function startServer(): Promise<Client> {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [bundlePath, 'graph', 'serve-mcp', '--db', dbPath],
      stderr: 'pipe',
    })
    const client = new Client({ name: 'vitest-graph-client', version: '0.0.0' })
    await client.connect(transport) // performs the MCP initialize handshake
    return client
  }

  async function callTool(
    client: Client,
    name: string,
    args: Record<string, unknown>,
  ): Promise<CallToolResult> {
    const result = (await client.callTool({ name, arguments: args })) as CallToolResult
    expect(result.isError).toBeFalsy()
    return result
  }

  it('completes the initialize handshake and serves exactly the two graph_* tools', async () => {
    const client = await startServer()
    try {
      const tools = await client.listTools()
      expect(tools.tools.map((tool) => tool.name).sort()).toEqual(['graph_get', 'graph_related'])
      for (const tool of tools.tools) {
        expect(tool.inputSchema).toMatchObject({ type: 'object' })
      }
      expect(tools.tools.find((tool) => tool.name === 'graph_related')?.inputSchema).toMatchObject({
        required: ['to'],
      })
      expect(tools.tools.find((tool) => tool.name === 'graph_get')?.inputSchema).toMatchObject({
        required: ['name'],
      })
    } finally {
      await client.close()
    }
  }, 30_000)

  it('graph_related depth 1 returns a schema-conforming neighborhood over the wire', async () => {
    const client = await startServer()
    try {
      const result = await callTool(client, 'graph_related', { to: 'a-project' })
      expect(result.structuredContent).toBeDefined()
      const neighborhood = result.structuredContent as unknown as Neighborhood
      expect(validator('neighborhood')(neighborhood)).toBe(true)
      expect(neighborhood.entity).toMatchObject({ id: 'a-project', type: 'project' })
      expect(neighborhood.depth).toBe(1)
      expect(neighborhood.related).toHaveLength(1)
      expect(neighborhood.related[0]).toMatchObject({
        via: 'relates_to',
        entity: { id: 'host-note' },
        provenance: ['host-note.md:12'],
      })
    } finally {
      await client.close()
    }
  }, 30_000)

  it('graph_related depth 2 reaches co-mention neighbors through the note node', async () => {
    const client = await startServer()
    try {
      const result = await callTool(client, 'graph_related', { to: 'a-project', depth: 2 })
      const neighborhood = result.structuredContent as unknown as Neighborhood
      expect(validator('neighborhood')(neighborhood)).toBe(true)
      // The neighborhood is cumulative: hop-1 (host-note) stays alongside the
      // hop-2 co-mention neighbors reached through it.
      const byId = new Map(neighborhood.related.map((entry) => [entry.entity.id, entry]))
      expect(byId.get('host-note')).toMatchObject({
        via: 'relates_to',
        entity: { id: 'host-note' },
        provenance: ['host-note.md:12'],
      })
      expect(byId.get('a-person')).toMatchObject({
        via: 'mentions',
        entity: { id: 'a-person' },
        provenance: ['host-note.md:4'],
      })
      expect(byId.get('a-tool')).toMatchObject({
        via: 'mentions',
        entity: { id: 'a-tool' },
        provenance: ['host-note.md:7'],
      })
    } finally {
      await client.close()
    }
  }, 30_000)

  it('graph_related honors the type filter', async () => {
    const client = await startServer()
    try {
      const result = await callTool(client, 'graph_related', {
        to: 'a-project',
        depth: 2,
        types: ['tool'],
      })
      const neighborhood = result.structuredContent as unknown as Neighborhood
      expect(neighborhood.related.map((entry) => entry.entity.id)).toEqual(['a-tool'])
    } finally {
      await client.close()
    }
  }, 30_000)

  it('graph_related returns the structured empty result for an unknown name', async () => {
    const client = await startServer()
    try {
      const result = await callTool(client, 'graph_related', { to: 'no-such-thing' })
      const neighborhood = result.structuredContent as unknown as Neighborhood
      expect(validator('neighborhood')(neighborhood)).toBe(true)
      expect(neighborhood.entity).toBeNull()
      expect(neighborhood.related).toEqual([])
      expect(neighborhood.store.path).toBe(dbPath)
    } finally {
      await client.close()
    }
  }, 30_000)

  it('graph_get resolves permalinks, aliases, and titles with mention/relation counts', async () => {
    const client = await startServer()
    try {
      const byPermalink = (await callTool(client, 'graph_get', {
        name: 'host-note',
      })).structuredContent as unknown as EntityDetailResult
      expect(validator('entity')(byPermalink.entity)).toBe(true)
      expect(byPermalink.entity).toMatchObject({ id: 'host-note', type: 'note' })
      // detail() counts provenance rows: mentions OF the entity and relations
      // touching it. Nothing wikilinks to host-note; a-project relates_to it.
      expect(byPermalink.mentionCount).toBe(0)
      expect(byPermalink.relationCount).toBe(1)

      const byAlias = (await callTool(client, 'graph_get', { name: 'Ada' }))
        .structuredContent as unknown as EntityDetailResult
      expect(byAlias.entity).toMatchObject({ id: 'a-person', type: 'person' })
      expect(byAlias.mentionCount).toBe(1)
      expect(byAlias.relationCount).toBe(0)

      const byTitle = (await callTool(client, 'graph_get', { name: 'Host Note' }))
        .structuredContent as unknown as EntityDetailResult
      expect(byTitle.entity).toMatchObject({ id: 'host-note' })
    } finally {
      await client.close()
    }
  }, 30_000)

  it('graph_get answers an unknown name with a null entity and zero counts', async () => {
    const client = await startServer()
    try {
      const result = await callTool(client, 'graph_get', { name: 'no-such-thing' })
      const detail = result.structuredContent as unknown as EntityDetailResult
      expect(detail).toEqual({ entity: null, mentionCount: 0, relationCount: 0 })
    } finally {
      await client.close()
    }
  }, 30_000)

  it('rejects non-conforming arguments with error results, not silent success', async () => {
    const client = await startServer()
    try {
      // Schema violations surface as isError results (the SDK validates the
      // registered input schema before the handler runs) — never a clamped
      // traversal or a crash.
      const tooBigDepth = (await client.callTool({
        name: 'graph_related',
        arguments: { to: 'a-project', depth: 9 },
      })) as CallToolResult
      expect(tooBigDepth.isError).toBe(true)
      expect(JSON.stringify(tooBigDepth.content)).toMatch(/depth/i)

      const unknownType = (await client.callTool({
        name: 'graph_related',
        arguments: { to: 'a-project', types: ['organization'] },
      })) as CallToolResult
      expect(unknownType.isError).toBe(true)

      const missingName = (await client.callTool({
        name: 'graph_get',
        arguments: {},
      })) as CallToolResult
      expect(missingName.isError).toBe(true)
    } finally {
      await client.close()
    }
  }, 30_000)

  it('starts against a missing index and serves empty results (build-first is explicit)', async () => {
    const emptyDb = join(bundleDir, 'empty-index.sqlite')
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [bundlePath, 'graph', 'serve-mcp', '--db', emptyDb],
      stderr: 'pipe',
    })
    const client = new Client({ name: 'vitest-graph-client-empty', version: '0.0.0' })
    await client.connect(transport)
    try {
      const result = (await client.callTool({
        name: 'graph_get',
        arguments: { name: 'anything' },
      })) as CallToolResult
      expect(result.isError).toBeFalsy()
      expect(result.structuredContent).toEqual({
        entity: null,
        mentionCount: 0,
        relationCount: 0,
      })
    } finally {
      await client.close()
    }
  }, 30_000)

  it('in-process handle: start connects over the given transport and close is idempotent', async () => {
    class FakeTransport implements Transport {
      closed = false

      async start(): Promise<void> {}

      async send(): Promise<void> {}

      async close(): Promise<void> {
        this.closed = true
        this.onclose?.()
      }

      onclose?: () => void
      onerror?: (error: Error) => void
      onmessage?: never
    }
    const transport = new FakeTransport()
    const handle = await startGraphMcpServer({ dbPath: ':memory:', transport })
    expect(handle.waitClosed()).toBeInstanceOf(Promise)
    await handle.close()
    await handle.close() // idempotent
    expect(transport.closed).toBe(true)
  }, 30_000)
})

// Guard the bundling seam itself: the spawned entry must be plain JS that
// node runs without a loader (spawnSync exercises exactly what the tests do).
describe('mcp bundle', () => {
  it('bundles the CLI entry to plain runnable JS', async () => {
    mkdirSync(join(PACKAGE_ROOT, 'node_modules'), { recursive: true })
    const dir = mkdtempSync(join(PACKAGE_ROOT, 'node_modules', '.vitest-mcp-'))
    try {
      const outfile = join(dir, 'cli.mjs')
      await build({
        entryPoints: [join(PACKAGE_ROOT, 'src', 'cli.ts')],
        outfile,
        bundle: true,
        platform: 'node',
        format: 'esm',
        target: 'node20',
        external: ['better-sqlite3', '@modelcontextprotocol/sdk'],
        sourcemap: false,
        logLevel: 'silent',
      })
      const probe = spawnSync(process.execPath, [outfile, '--help'], { encoding: 'utf8' })
      expect(probe.status).toBe(0)
      expect(probe.stdout).toContain('serve-mcp')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)
})
