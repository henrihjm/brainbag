// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { afterEach, describe, expect, it, vi } from 'vitest'
import { HttpVaultClient } from './HttpVaultClient'
import { VaultError } from './types'

const client = new HttpVaultClient()

afterEach(() => {
  vi.unstubAllGlobals()
})

function okResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response
}

function errorResponse(status: number, body: unknown): Response {
  return {
    ok: false,
    status,
    statusText: 'teapot',
    json: async () => body,
  } as unknown as Response
}

function fetchMockWith(responder: () => Promise<Response>) {
  return vi.fn(
    async (_url: RequestInfo | URL, _init?: RequestInit): Promise<Response> => responder(),
  )
}

describe('HttpVaultClient', () => {
  it('fetches vault status from the dev server', async () => {
    const fetchMock = fetchMockWith(
      async () =>
        okResponse({ vaultPath: '/vault', exists: true, noteCount: 2, suggestedPath: '/s' }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const status = await client.vaultStatus()

    expect(status).toEqual({
      vaultPath: '/vault',
      exists: true,
      noteCount: 2,
      suggestedPath: '/s',
    })
    expect(fetchMock).toHaveBeenCalledWith('/api/vault/status', undefined)
  })

  it('posts the picked path to the dev server', async () => {
    const fetchMock = fetchMockWith(
      async () =>
        okResponse({ vaultPath: '/vault', exists: true, noteCount: 0, suggestedPath: '/s' }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await client.pickVault('/vault')

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/vault/pick')
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toEqual({ path: '/vault' })
  })

  it('reads a note by path query parameter', async () => {
    const fetchMock = fetchMockWith(async () => okResponse({ path: 'a b.md', title: 'A b' }))
    vi.stubGlobal('fetch', fetchMock)

    const note = await client.readNote('a b.md')

    expect(note.title).toBe('A b')
    expect(fetchMock).toHaveBeenCalledWith('/api/note?path=a%20b.md', undefined)
  })

  it('maps a typed error body to a VaultError', async () => {
    vi.stubGlobal(
      'fetch',
      fetchMockWith(
        async () =>
          errorResponse(501, { kind: 'not_implemented', message: 'writes land later' }),
      ),
    )

    const pending = client.listNotes()
    await expect(pending).rejects.toBeInstanceOf(VaultError)
    await expect(pending).rejects.toMatchObject({
      kind: 'not_implemented',
      message: 'writes land later',
    })
  })

  it('falls back to a generic io error for non-JSON bodies', async () => {
    vi.stubGlobal(
      'fetch',
      fetchMockWith(
        async () =>
          ({
            ok: false,
            status: 500,
            statusText: 'boom',
            json: async () => {
              throw new Error('not json')
            },
          }) as unknown as Response,
      ),
    )

    await expect(client.listNotes()).rejects.toMatchObject({
      kind: 'io',
      message: 'Vault request failed: 500 boom',
    })
  })

  it('maps network failures to an unreachable VaultError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit): Promise<Response> => {
        throw new TypeError('Failed to fetch')
      }),
    )

    await expect(client.listNotes()).rejects.toMatchObject({
      kind: 'unreachable',
      message: expect.stringContaining('Vault dev server unreachable'),
    })
  })
})
