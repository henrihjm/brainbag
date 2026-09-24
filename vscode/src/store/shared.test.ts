import { describe, expect, it, vi } from 'vitest';

vi.mock('vscode', () => {
  class FakeDisposable {
    constructor(dispose: () => void) {
      this.dispose = dispose;
    }
    dispose: () => void;
  }
  return { Disposable: FakeDisposable };
});

import type { ExtensionContext } from 'vscode';
import { getSharedMcpClient, registerSharedMcpClient } from './shared';

function fakeContext(): ExtensionContext {
  return { subscriptions: [] } as unknown as ExtensionContext;
}

describe('the shared per-window MCP client', () => {
  it('hands out the same instance to every caller', () => {
    const context = fakeContext();
    registerSharedMcpClient(context);

    expect(getSharedMcpClient()).toBe(getSharedMcpClient());
  });

  it('registers exactly one dispose hook per context', () => {
    const context = fakeContext();
    registerSharedMcpClient(context);

    expect(context.subscriptions).toHaveLength(1);
    // Getting the client must never throw — it spawns lazily, later.
    expect(() => getSharedMcpClient()).not.toThrow();
  });

  it('disposing the context disposes the client and drops the singleton', () => {
    const context = fakeContext();
    registerSharedMcpClient(context);

    const first = getSharedMcpClient();
    const disposeSpy = vi.spyOn(first, 'dispose');
    context.subscriptions.forEach((subscription) => subscription.dispose());

    expect(disposeSpy).toHaveBeenCalledOnce();
    // The next client handed out is a fresh instance, not the disposed one.
    expect(getSharedMcpClient()).not.toBe(first);
  });
});
