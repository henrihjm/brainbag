// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { beforeEach, describe, expect, it, vi } from 'vitest'

const { invokeMock, listenMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  listenMock: vi.fn(async (..._args: unknown[]) => () => undefined),
}))

vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }))
vi.mock('@tauri-apps/api/event', () => ({ listen: listenMock }))

import { TauriVaultClient } from './TauriVaultClient'

describe('TauriVaultClient', () => {
  const client = new TauriVaultClient()

  beforeEach(() => {
    invokeMock.mockReset()
  })

  it('maps vaultStatus to the vault_status command', async () => {
    invokeMock.mockResolvedValue({
      vaultPath: '/vault',
      exists: true,
      noteCount: 1,
      suggestedPath: '/s',
    })

    await expect(client.vaultStatus()).resolves.toEqual({
      vaultPath: '/vault',
      exists: true,
      noteCount: 1,
      suggestedPath: '/s',
    })
    expect(invokeMock).toHaveBeenCalledWith('vault_status')
  })

  it('maps CRUD calls to their IPC commands', async () => {
    const note = { path: 'a.md', title: 'A', tags: [], body: '', updatedAt: 1 }
    invokeMock.mockResolvedValue(note)

    await expect(client.readNote('a.md')).resolves.toEqual(note)
    expect(invokeMock).toHaveBeenLastCalledWith('read_note', { path: 'a.md' })

    await expect(
      client.writeNote('a.md', { tags: ['x'], body: 'Body' }),
    ).resolves.toEqual(note)
    expect(invokeMock).toHaveBeenLastCalledWith('write_note', {
      path: 'a.md',
      doc: { tags: ['x'], body: 'Body' },
    })

    invokeMock.mockResolvedValue(undefined)
    await expect(client.deleteNote('a.md')).resolves.toBeUndefined()
    expect(invokeMock).toHaveBeenLastCalledWith('delete_note', { path: 'a.md' })
  })

  it('subscribes to vault-change events and stops on unsubscribe', async () => {
    const handler = vi.fn()
    const unsubscribe = await client.onVaultChanged(handler)

    expect(listenMock).toHaveBeenCalledWith('vault-changed', expect.any(Function))

    const registered = listenMock.mock.calls[0][1] as (event: { payload: unknown }) => void
    registered({ payload: { kind: 'modified', path: 'a.md', at: 5 } })

    expect(handler).toHaveBeenCalledWith({ kind: 'modified', path: 'a.md', at: 5 })

    unsubscribe()
    expect(typeof unsubscribe).toBe('function')
  })
})
