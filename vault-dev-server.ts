// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Connect, Plugin } from 'vite'
import { VaultError, type VaultStatus } from './src/vault/types'

/**
 * Dev-only vault backend for plain-browser mode (`npm run dev` without Tauri).
 * Mounted as Vite middleware so the UI talks to one origin with the same
 * VaultClient contract as the packaged app.
 *
 * Read-only in this milestone: status, pick, list, read. Writes, search, and
 * MCP detection land with the Rust core PR — the frontmatter engine owns file
 * mutation, and a naive JS writer could corrupt basic-memory's frontmatter.
 * Unimplemented routes answer 501 with a typed VaultError body.
 *
 * Vault selection: PT_VAULT_DIR env var at server start, else ~/basic-memory,
 * else overridden at runtime via POST /api/vault/pick.
 */

const SUGGESTED_PATH = path.join(os.homedir(), 'basic-memory')
let vaultDir = process.env.PT_VAULT_DIR ?? SUGGESTED_PATH

interface DevNote {
  path: string
  title: string
  tags: string[]
  body: string
  updatedAt: number
}

export function vaultDevServer(): Plugin {
  return {
    name: 'pt-vault-dev-server',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void handleVaultRequest(req, res, next)
      })
    },
  }
}

async function handleVaultRequest(
  req: IncomingMessage,
  res: ServerResponse,
  next: Connect.NextFunction,
): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (!url.pathname.startsWith('/api/')) {
    next()
    return
  }
  try {
    await route(req, res, url)
  } catch (cause) {
    const error = toVaultError(cause)
    res.statusCode = statusFor(error)
    json(res, { kind: error.kind, message: error.message })
  }
}

async function route(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  if (req.method === 'GET' && url.pathname === '/api/vault/status') {
    json(res, await vaultStatus())
    return
  }
  if (req.method === 'POST' && url.pathname === '/api/vault/pick') {
    const body = await readJson(req)
    const requested = readStringField(body, 'path')
    if (requested === null || requested.trim() === '') {
      throw new VaultError('invalid_input', 'Missing "path" in pick request.')
    }
    if (!(await isDirectory(requested))) {
      throw new VaultError('io', `Not a folder: ${requested}`)
    }
    vaultDir = requested
    json(res, await vaultStatus())
    return
  }
  if (req.method === 'GET' && url.pathname === '/api/notes') {
    json(res, await listNotes())
    return
  }
  if (req.method === 'GET' && url.pathname === '/api/note') {
    json(res, await readNote(resolveInsideVault(readPathParam(url))))
    return
  }
  throw new VaultError(
    'not_implemented',
    `${req.method} ${url.pathname} is not implemented by the dev server in this milestone; ` +
      'write flows, search, and MCP detection land with the Rust core PR.',
  )
}

async function vaultStatus(): Promise<VaultStatus> {
  const exists = await isDirectory(vaultDir)
  const noteCount = exists ? (await listNotes()).length : 0
  return { vaultPath: vaultDir, exists, noteCount, suggestedPath: SUGGESTED_PATH }
}

async function listNotes(): Promise<DevNote[]> {
  if (!(await isDirectory(vaultDir))) {
    throw new VaultError('io', `Vault folder not found: ${vaultDir}`)
  }
  const notes = await Promise.all((await collectMarkdownFiles(vaultDir)).map(readNote))
  return notes.sort((a, b) => b.updatedAt - a.updatedAt)
}

async function collectMarkdownFiles(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const absolute = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await collectMarkdownFiles(absolute)))
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      files.push(absolute)
    }
  }
  return files
}

async function readNote(absolutePath: string): Promise<DevNote> {
  const [raw, stat] = await Promise.all([
    fs.readFile(absolutePath, 'utf8'),
    fs.stat(absolutePath),
  ])
  const { frontmatter, body } = splitFrontmatter(raw)
  return {
    path: path.relative(vaultDir, absolutePath),
    title: deriveTitle(frontmatter, body, absolutePath),
    tags: deriveTags(frontmatter),
    body,
    updatedAt: Math.floor(stat.mtimeMs / 1000),
  }
}

function resolveInsideVault(notePath: string | null): string {
  if (notePath === null || notePath.trim() === '') {
    throw new VaultError('invalid_input', 'Missing "path" query parameter.')
  }
  const vaultRoot = path.resolve(vaultDir)
  const absolute = path.resolve(vaultRoot, notePath)
  // Guard against path traversal outside the vault root.
  if (!absolute.startsWith(vaultRoot + path.sep)) {
    throw new VaultError('invalid_input', `Path escapes the vault: ${notePath}`)
  }
  return absolute
}

function readPathParam(url: URL): string | null {
  return url.searchParams.get('path')
}

/** Dev-fixture frontmatter reading: title, tags, and body only. The real engine is Rust. */
function splitFrontmatter(raw: string): { frontmatter: string; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw)
  if (!match) {
    return { frontmatter: '', body: raw }
  }
  return { frontmatter: match[1] ?? '', body: raw.slice(match[0].length) }
}

function deriveTitle(frontmatter: string, body: string, absolutePath: string): string {
  const explicit = /^title:\s*(.+?)\s*$/m.exec(frontmatter)
  if (explicit?.[1]) {
    return stripQuotes(explicit[1])
  }
  const heading = /^#\s+(.+?)\s*$/m.exec(body)
  if (heading?.[1]) {
    return heading[1]
  }
  return path.basename(absolutePath, '.md')
}

function deriveTags(frontmatter: string): string[] {
  const inline = /^tags:\s*\[(.*)\]\s*$/m.exec(frontmatter)
  if (inline) {
    return (inline[1] ?? '')
      .split(',')
      .map((tag) => stripQuotes(tag.trim()))
      .filter(Boolean)
  }
  const tags: string[] = []
  let inList = false
  for (const line of frontmatter.split(/\r?\n/)) {
    if (/^tags:\s*$/.test(line)) {
      inList = true
      continue
    }
    if (inList) {
      const item = /^\s+-\s+(.+?)\s*$/.exec(line)
      if (item?.[1]) {
        tags.push(stripQuotes(item[1]))
        continue
      }
      inList = false
    }
  }
  return tags
}

function stripQuotes(value: string): string {
  return value.replace(/^['"]|['"]$/g, '')
}

async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await fs.stat(target)).isDirectory()
  } catch {
    return false
  }
}

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (chunk: Buffer) => {
      data += chunk.toString()
    })
    req.on('end', () => {
      if (data.trim() === '') {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(data) as unknown)
      } catch (cause) {
        reject(new VaultError('invalid_input', `Invalid JSON body: ${String(cause)}`))
      }
    })
    req.on('error', reject)
  })
}

function readStringField(body: unknown, field: string): string | null {
  if (typeof body === 'object' && body !== null && field in body) {
    const value = (body as Record<string, unknown>)[field]
    if (typeof value === 'string') {
      return value
    }
  }
  return null
}

function toVaultError(cause: unknown): VaultError {
  if (cause instanceof VaultError) {
    return cause
  }
  const message = cause instanceof Error ? cause.message : String(cause)
  if (/ENOENT|not exist/i.test(message)) {
    return new VaultError('io', `Vault file not found: ${message}`)
  }
  return new VaultError('io', message)
}

function statusFor(error: VaultError): number {
  if (error.kind === 'not_implemented') return 501
  if (error.kind === 'invalid_input') return 400
  return 500
}

function json(res: ServerResponse, payload: unknown): void {
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(payload))
}
