import { beforeEach, describe, expect, it, vi } from 'vitest';

const vscode = vi.hoisted(() => ({
  createChatParticipant: vi.fn(),
}));

vi.mock('vscode', () => ({
  chat: { createChatParticipant: vscode.createChatParticipant },
}));

import type { ExtensionContext } from 'vscode';
import { PARTICIPANT_ID, registerParticipant } from './participant';

describe('registerParticipant', () => {
  beforeEach(() => {
    vscode.createChatParticipant.mockReset().mockReturnValue({ dispose() {} });
  });

  it('creates the manifest-declared participant id', () => {
    registerParticipant({ subscriptions: [] } as unknown as ExtensionContext);

    expect(vscode.createChatParticipant).toHaveBeenCalledTimes(1);
    expect(vscode.createChatParticipant.mock.calls[0][0]).toBe('brainbag.recall');
  });

  it('registers the participant for disposal on context teardown', () => {
    const context = { subscriptions: [] as unknown[] };
    registerParticipant(context as unknown as ExtensionContext);

    expect(context.subscriptions).toHaveLength(1);
  });

  it('the scaffold handler streams a calm digest, not raw tool output', async () => {
    registerParticipant({ subscriptions: [] } as unknown as ExtensionContext);

    const handler = vscode.createChatParticipant.mock.calls[0][1];
    const markdown = vi.fn();
    await handler({}, {}, { markdown });

    expect(markdown).toHaveBeenCalledTimes(1);
    expect(markdown.mock.calls[0][0]).toContain('being wired up');
    expect(PARTICIPANT_ID).toBe('brainbag.recall');
  });
});
