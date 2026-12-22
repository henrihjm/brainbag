import type { CaptureDraft } from '../vault/types'
import type { QueuedCapture } from './types'
import type { CaptureQueue } from './CaptureQueue'

/**
 * In-memory CaptureQueue for tests and component development — the mobile
 * counterpart of the root app's MockVaultClient: seeded state, listener fan-out.
 */
export class MockCaptureQueue implements CaptureQueue {
  private items: QueuedCapture[]
  private readonly listeners = new Set<() => void>()

  constructor(items: QueuedCapture[] = []) {
    this.items = [...items]
  }

  peekAll(): Promise<QueuedCapture[]> {
    return Promise.resolve([...this.items])
  }

  enqueue(draft: CaptureDraft): Promise<void> {
    this.items = [...this.items, { draft, queuedAt: Date.now() }]
    this.notify()
    return Promise.resolve()
  }

  remove(id: string): Promise<void> {
    this.items = this.items.filter((item) => item.draft.id !== id)
    this.notify()
    return Promise.resolve()
  }

  count(): Promise<number> {
    return Promise.resolve(this.items.length)
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Test hook: fan a queue change out to subscribers. */
  emit(): void {
    this.notify()
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener()
    }
  }
}
