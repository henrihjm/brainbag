import { describe, expect, it } from 'vitest'
import { MockCaptureQueue } from './MockCaptureQueue'
import type { CaptureDraft } from '../vault/types'
import type { QueuedCapture } from './types'

function makeDraft(id: string): CaptureDraft {
  return { id, title: `Note ${id}`, text: 'body', folder: 'captures' }
}

function seeded(items: QueuedCapture[]): MockCaptureQueue {
  return new MockCaptureQueue(items)
}

describe('MockCaptureQueue', () => {
  it('counts zero when empty', async () => {
    await expect(new MockCaptureQueue().count()).resolves.toBe(0)
  })

  it('enqueues in order, oldest first', async () => {
    const queue = new MockCaptureQueue()
    await queue.enqueue(makeDraft('first'))
    await queue.enqueue(makeDraft('second'))
    const items = await queue.peekAll()
    expect(items.map((item) => item.draft.id)).toEqual(['first', 'second'])
    await expect(queue.count()).resolves.toBe(2)
  })

  it('removes by draft id — only after a server ack', async () => {
    const queue = seeded([{ draft: makeDraft('first'), queuedAt: 1 }])
    await queue.remove('first')
    await expect(queue.count()).resolves.toBe(0)
    await queue.remove('never-queued')
    await expect(queue.count()).resolves.toBe(0)
  })

  it('notifies subscribers on enqueue and remove, until unsubscribed', async () => {
    const queue = new MockCaptureQueue()
    const events: number[] = []
    const unsubscribe = queue.subscribe(() => {
      queue.count().then((count) => events.push(count))
    })
    await queue.enqueue(makeDraft('a'))
    await queue.remove('a')
    unsubscribe()
    await queue.enqueue(makeDraft('b'))
    expect(events).toEqual([1, 0])
  })
})
