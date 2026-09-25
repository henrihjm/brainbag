import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const vscode = vi.hoisted(() => {
  const participant = { dispose() {}, followupProvider: undefined as unknown };
  return {
    createChatParticipant: vi.fn(() => participant),
    participant,
    uriFromFile: vi.fn((p: string) => ({ fsPath: p, scheme: 'file' })),
    openTextDocument: vi.fn(async () => ({})),
    showTextDocument: vi.fn(async () => ({})),
    executeCommand: vi.fn(async () => undefined),
  };
});

vi.mock('vscode', () => ({
  chat: { createChatParticipant: vscode.createChatParticipant },
  Uri: { file: vscode.uriFromFile },
  workspace: { openTextDocument: vscode.openTextDocument },
  window: { showTextDocument: vscode.showTextDocument },
  commands: { executeCommand: vscode.executeCommand },
}));

import type { ExtensionContext } from 'vscode';
import { CAPTURE_COMMAND_ID, PARTICIPANT_ID, createRecallHandler, registerParticipant } from './participant';
import { ServerStartFailed, ToolFailed, UvxMissing, type McpClient } from './store/mcpClient';
import { StorePaths } from './store/storePaths';
import { OPEN_NOTE_PROMPT, type RecallDeps } from './recall';

const RATE_LIMITING_HIT = {
  permalink: 'auth-rate-limiting',
  title: 'Auth rate limiting',
  excerpt:
    'We rate limit login attempts.\n- [decision] Token bucket over fixed window\n- relates_to [[session-throttling]]',
  folder: 'engineering',
  observations: ['- [decision] Token bucket over fixed window'],
};

function mockedClient(overrides: Partial<McpClient> = {}): McpClient {
  return {
    initialize: vi.fn(async () => ({ serverName: 'basic-memory', version: '0' })),
    searchNotes: vi.fn(async () => []),
    recentActivity: vi.fn(async () => []),
    writeNote: vi.fn(async () => ({ permalink: '', path: '' })),
    editNote: vi.fn(async () => ({ path: '' })),
    dispose: vi.fn(),
    ...overrides,
  };
}

describe('recall handler (mocked McpClient)', () => {
  let storeDir: string;
  let client: McpClient;
  let handler: (prompt: string, command?: string) => Promise<unknown>;
  let response: { markdown: ReturnType<typeof vi.fn>; reference: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    storeDir = await mkdtemp(path.join(tmpdir(), 'brainbag-participant-'));
    await mkdir(path.join(storeDir, 'engineering'), { recursive: true });
    await writeFile(path.join(storeDir, 'engineering', 'auth-rate-limiting.md'), 'note body');

    client = mockedClient();
    response = { markdown: vi.fn(), reference: vi.fn() };
    // One handler instance per test: the "open note" followup reads the
    // digest cached by the previous turn inside the same closure.
    handler = createHandler(deps());
    vscode.uriFromFile.mockClear();
    vscode.openTextDocument.mockClear();
    vscode.showTextDocument.mockClear();
    vscode.executeCommand.mockClear();
  });

  function deps(): RecallDeps {
    return {
      client: () => client,
      storePaths: () => new StorePaths({ settingValue: storeDir }),
    };
  }

  function createHandler(d: RecallDeps) {
    const raw = createRecallHandler(d).handler;
    return async (prompt: string, command?: string) =>
      await raw({ prompt, command } as never, {} as never, response as never, undefined as never);
  }

  async function run(prompt: string, command?: string) {
    return handler(prompt, command);
  }

  it('streams a digest of the top hits and attaches clickable references', async () => {
    (client.searchNotes as ReturnType<typeof vi.fn>).mockResolvedValue([RATE_LIMITING_HIT]);

    await run('rate limiting');

    expect(client.searchNotes).toHaveBeenCalledWith('rate limiting', 5);
    const body = response.markdown.mock.calls.map((call) => call[0]).join('\n');
    expect(body).toContain('Found 1 note matching **rate limiting**');
    expect(body).toContain('### Auth rate limiting');
    expect(body).toContain('`engineering/auth-rate-limiting` · decision');
    expect(body).toContain('> We rate limit login attempts.');
    expect(body).toContain('Links: [[session-throttling]]');
    expect(vscode.uriFromFile).toHaveBeenCalledWith(path.join(storeDir, 'engineering', 'auth-rate-limiting.md'));
    expect(response.reference).toHaveBeenCalledTimes(1);
  });

  it('renders a calm empty state with no references when nothing matches', async () => {
    await run('quantum widgets');

    const body = response.markdown.mock.calls.map((call) => call[0]).join('\n');
    expect(body).toContain('No notes matched **quantum widgets**');
    expect(response.reference).not.toHaveBeenCalled();
  });

  it('surfaces a missing uvx as an inline chat error carrying the install hint', async () => {
    (client.searchNotes as ReturnType<typeof vi.fn>).mockRejectedValue(new UvxMissing());

    const result = await run('rate limiting');

    expect(response.markdown).not.toHaveBeenCalled(); // the error replaces the digest
    const error = (result as { errorDetails: { message: string } }).errorDetails.message;
    expect(error).toContain("Brainbag can't reach the knowledge store");
    expect(error).toContain('astral.sh/uv');
    expect(error).toContain('**Brainbag: Wire Workspace to Store**');
  });

  it('surfaces server and tool failures with the wiring hint, never a stack', async () => {
    (client.searchNotes as ReturnType<typeof vi.fn>).mockRejectedValue(new ServerStartFailed('basic-memory exited'));
    const failed = await run('rate limiting');
    expect((failed as { errorDetails: { message: string } }).errorDetails.message).toContain('Wire Workspace');

    (client.searchNotes as ReturnType<typeof vi.fn>).mockRejectedValue(new ToolFailed('tool boom'));
    const toolFailed = await run('rate limiting');
    expect((toolFailed as { errorDetails: { message: string } }).errorDetails.message).toContain('tool boom');
    expect(response.markdown).not.toHaveBeenCalled();
  });

  it('renders a broken storePath setting as a calm configuration error', async () => {
    const { handler } = createRecallHandler({
      client: () => client,
      storePaths: () => new StorePaths({ settingValue: 'relative/path' }),
    });

    const result = await handler({ prompt: 'q' } as never, {} as never, response as never, undefined as never);
    const error = (result as { errorDetails: { message: string } }).errorDetails.message;
    expect(error).toContain('`brainbag.storePath`');
  });

  it('/recent lists recent activity through the shared engine', async () => {
    (client.recentActivity as ReturnType<typeof vi.fn>).mockResolvedValue([
      { permalink: 'auth-rate-limiting', title: 'Auth rate limiting', at: '2026-09-01T10:00:00Z' },
    ]);

    await run('', 'recent');

    expect(client.recentActivity).toHaveBeenCalledWith(5);
    const body = response.markdown.mock.calls.map((call) => call[0]).join('\n');
    expect(body).toContain('Recently updated in your store:');
    expect(body).toContain('**Auth rate limiting**');
    expect(vscode.uriFromFile).toHaveBeenCalledWith(path.join(storeDir, 'engineering', 'auth-rate-limiting.md'));
  });

  it('/capture announces and launches the capture command, degrading when absent', async () => {
    await run('', 'capture');

    expect(vscode.executeCommand).toHaveBeenCalledWith(CAPTURE_COMMAND_ID);
    let body = response.markdown.mock.calls.map((call) => call[0]).join('\n');
    expect(body).toContain('Capturing your selection');

    vscode.executeCommand.mockRejectedValueOnce(new Error('command not registered'));
    await run('', 'capture');
    body = response.markdown.mock.calls.map((call) => call[0]).join('\n');
    expect(body).toContain("Capture isn't wired up in this build yet");
  });

  it('the followup "open note" opens the top hit of the last digest', async () => {
    (client.searchNotes as ReturnType<typeof vi.fn>).mockResolvedValue([RATE_LIMITING_HIT]);
    await run('rate limiting'); // primes lastDigest

    await run(OPEN_NOTE_PROMPT);

    expect(vscode.openTextDocument).toHaveBeenCalledWith(
      expect.objectContaining({ fsPath: path.join(storeDir, 'engineering', 'auth-rate-limiting.md') }),
    );
    expect(vscode.showTextDocument).toHaveBeenCalledTimes(1);
    const body = response.markdown.mock.calls.map((call) => call[0]).join('\n');
    expect(body).toContain('Opened **Auth rate limiting**');
  });

  it('the followup "open note" degrades calmly before any search', async () => {
    await run(OPEN_NOTE_PROMPT);

    expect(vscode.openTextDocument).not.toHaveBeenCalled();
    const body = response.markdown.mock.calls.map((call) => call[0]).join('\n');
    expect(body).toContain('Search first');
  });

  it('the followup "open note" degrades calmly when the note file vanished', async () => {
    (client.searchNotes as ReturnType<typeof vi.fn>).mockResolvedValue([
      { ...RATE_LIMITING_HIT, permalink: 'renamed-note' },
    ]);
    await run('q');

    await run(OPEN_NOTE_PROMPT);

    expect(vscode.openTextDocument).not.toHaveBeenCalled();
    const body = response.markdown.mock.calls.map((call) => call[0]).join('\n');
    expect(body).toContain("Couldn't find");
    expect(body).toContain('renamed-note');
  });

  it('an empty prompt shows the usage line', async () => {
    await run('');
    const body = response.markdown.mock.calls.map((call) => call[0]).join('\n');
    expect(body).toContain('/search <query>');
  });
});

describe('registerParticipant', () => {
  beforeEach(() => {
    vscode.createChatParticipant.mockClear();
    vscode.participant.followupProvider = undefined;
  });

  it('creates the manifest-declared participant id and wires followups', () => {
    registerParticipant({ subscriptions: [] } as unknown as ExtensionContext);

    expect(vscode.createChatParticipant).toHaveBeenCalledTimes(1);
    expect((vscode.createChatParticipant.mock.calls as unknown[][])[0][0]).toBe(PARTICIPANT_ID);
    expect(PARTICIPANT_ID).toBe('brainbag.recall');

    const provider = vscode.participant.followupProvider as {
      provideFollowups(): Array<{ prompt: string; label?: string }>;
    };
    const followups = provider.provideFollowups();
    expect(followups.map((f) => f.prompt)).toEqual([OPEN_NOTE_PROMPT, 'capture current selection']);
    expect(followups.every((f) => f.label)).toBe(true);
  });

  it('registers the participant for disposal on context teardown', () => {
    const context = { subscriptions: [] as unknown[] };
    registerParticipant(context as unknown as ExtensionContext);

    expect(context.subscriptions).toHaveLength(1);
  });
});
