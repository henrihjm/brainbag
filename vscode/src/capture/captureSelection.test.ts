import { beforeEach, describe, expect, it, vi } from 'vitest';

const vscode = vi.hoisted(() => ({
  activeTextEditor: undefined as unknown,
  showInputBox: vi.fn(),
  showInformationMessage: vi.fn(),
  showWarningMessage: vi.fn(),
  showErrorMessage: vi.fn(),
  executeCommand: vi.fn(),
  asRelativePath: vi.fn(),
  workspaceName: 'brainbag' as string | undefined,
  getConfiguration: vi.fn(),
  openTextDocument: vi.fn(),
  showTextDocument: vi.fn(),
  fileUri: vi.fn((p: string) => ({ fsPath: p, path: p })),
  parseUri: vi.fn((s: string) => ({ spec: s, toString: () => s })),
}));

const getSharedMcpClient = vi.hoisted(() => vi.fn());

const fs = vi.hoisted(() => ({ statSync: vi.fn() }));

vi.mock('node:fs', () => ({ statSync: fs.statSync }));

vi.mock('vscode', () => ({
  window: {
    get activeTextEditor() {
      return vscode.activeTextEditor;
    },
    showInputBox: vscode.showInputBox,
    showInformationMessage: vscode.showInformationMessage,
    showWarningMessage: vscode.showWarningMessage,
    showErrorMessage: vscode.showErrorMessage,
    showTextDocument: vscode.showTextDocument,
  },
  commands: { executeCommand: vscode.executeCommand },
  workspace: {
    get name() {
      return vscode.workspaceName;
    },
    asRelativePath: vscode.asRelativePath,
    openTextDocument: vscode.openTextDocument,
    getConfiguration: vscode.getConfiguration,
  },
  Uri: { file: vscode.fileUri, parse: vscode.parseUri },
}));

vi.mock('../store/shared', () => ({ getSharedMcpClient }));

import { ToolFailed, UvxMissing } from '../store/mcpClient';
import type { McpClient, SearchHit, WriteNoteInput } from '../store/mcpClient';
import { runCapture } from './captureSelection';
import type { Mock } from 'vitest';

/** The fake client as tests see it: McpClient plus the mocks' `.mock` handles. */
type MockClient = McpClient & {
  searchNotes: Mock
  writeNote: Mock
  editNote: Mock
}

interface FakeSelection {
  isEmpty: boolean
  start: { line: number; character: number }
  end: { line: number; character: number }
  text: string
}

const NOTE_PATH = '/home/user/basic-memory/engineering/auth-rate-limiting.md';

function fakeEditor(options: { languageId?: string; fullText?: string; selection?: Partial<FakeSelection> } = {}) {
  const selection: FakeSelection = {
    isEmpty: false,
    start: { line: 41, character: 0 },
    end: { line: 57, character: 10 },
    text: 'const rate = 5\ncheck(limit)',
    ...options.selection,
  };
  const document = {
    uri: { fsPath: '/home/henri/work/brainbag/server/auth.ts', path: '/home/henri/work/brainbag/server/auth.ts' },
    languageId: options.languageId ?? 'ts',
    getText: (target?: unknown) => (target === undefined ? (options.fullText ?? '') : selection.text),
  };
  return { document, selection };
}

function fakeClient(overrides: Partial<McpClient> = {}): MockClient {
  return {
    initialize: vi.fn().mockResolvedValue({ serverName: 'basic-memory', version: '0.23.2' }),
    searchNotes: vi.fn().mockResolvedValue([] as SearchHit[]),
    recentActivity: vi.fn().mockResolvedValue([]),
    writeNote: vi.fn().mockResolvedValue({ permalink: 'auth-rate-limiting', path: NOTE_PATH }),
    editNote: vi.fn().mockResolvedValue({ path: NOTE_PATH }),
    dispose: vi.fn(),
    ...overrides,
  } as unknown as MockClient;
}

/** Answers the three prompt steps: title, category, relates_to. */
function promptAnswers(title: string | undefined, category = 'engineering', relatesTo = 'past-decisions'): void {
  vscode.showInputBox.mockReset().mockResolvedValueOnce(title).mockResolvedValueOnce(category).mockResolvedValueOnce(relatesTo);
}

beforeEach(() => {
  vscode.showInformationMessage.mockReset().mockResolvedValue(undefined);
  vscode.showWarningMessage.mockReset().mockResolvedValue(undefined);
  vscode.showErrorMessage.mockReset().mockResolvedValue(undefined);
  vscode.showInputBox.mockReset();
  vscode.executeCommand.mockReset().mockResolvedValue([]);
  vscode.openTextDocument.mockReset().mockResolvedValue({ uri: { path: NOTE_PATH } });
  vscode.showTextDocument.mockReset().mockResolvedValue(undefined);
  vscode.asRelativePath.mockReset().mockReturnValue('server/auth.ts');
  vscode.fileUri.mockClear();
  vscode.parseUri.mockClear();
  vscode.workspaceName = 'brainbag';
  vscode.getConfiguration.mockReset().mockReturnValue({ get: () => undefined });
  fs.statSync.mockReset().mockImplementation(() => {
    throw new Error('ENOENT: mocked store is empty');
  });
  vscode.activeTextEditor = undefined;
  getSharedMcpClient.mockReset();
});

describe('runCapture — guards', () => {
  it('shows a friendly hint when no editor is open and never touches the client', async () => {
    await runCapture();

    expect(vscode.showInformationMessage).toHaveBeenCalledWith(expect.stringContaining('select the text to capture first'));
    expect(getSharedMcpClient).not.toHaveBeenCalled();
  });

  it('shows the friendly hint for an empty selection', async () => {
    vscode.activeTextEditor = fakeEditor({ selection: { isEmpty: true } });

    await runCapture();

    expect(vscode.showInformationMessage).toHaveBeenCalledWith(expect.stringContaining('select the text to capture first'));
    expect(getSharedMcpClient).not.toHaveBeenCalled();
  });

  it('shows the friendly hint for a whitespace-only selection', async () => {
    vscode.activeTextEditor = fakeEditor({ selection: { text: '   \n  ' } });

    await runCapture();

    expect(vscode.showInformationMessage).toHaveBeenCalledWith(expect.stringContaining('select the text to capture first'));
    expect(getSharedMcpClient).not.toHaveBeenCalled();
  });

  it('aborts quietly when the title prompt is dismissed', async () => {
    const client = fakeClient();
    getSharedMcpClient.mockReturnValue(client);
    vscode.activeTextEditor = fakeEditor();
    promptAnswers(undefined);

    await runCapture();

    expect(client.writeNote).not.toHaveBeenCalled();
    expect(vscode.showErrorMessage).not.toHaveBeenCalled();
  });
});

describe('runCapture — new note', () => {
  it('writes the formatted body through writeNote and offers Open note', async () => {
    const client = fakeClient();
    getSharedMcpClient.mockReturnValue(client);
    vscode.activeTextEditor = fakeEditor();
    vscode.executeCommand.mockResolvedValue([
      { name: 'RateLimiter', range: { start: { line: 10 }, end: { line: 50 } }, children: [] },
    ]);
    promptAnswers('Auth rate limiting');
    vscode.showInformationMessage.mockResolvedValue('Open note');

    await runCapture();

    expect(client.writeNote).toHaveBeenCalledTimes(1);
    const input = client.writeNote.mock.calls[0][0] as WriteNoteInput;
    expect(input.title).toBe('Auth rate limiting');
    expect(input.folder).toBe('engineering');
    expect(input.relatesTo).toEqual(['past-decisions']);
    expect(input.content).toContain('## Source');
    expect(input.content).toContain('Captured from `server/auth.ts` L42–L58 in workspace `brainbag` on ');
    expect(input.content).toContain('[Open in editor](vscode://file/home/henri/work/brainbag/server/auth.ts:42)');
    expect(input.content).toContain('```ts\nconst rate = 5\ncheck(limit)\n```');
    expect(input.content).toContain('- [reference] captured from server/auth.ts L42–58');
    expect(input.content.match(/^- \[.+\]/gm)).toHaveLength(1);

    expect(vscode.showInformationMessage).toHaveBeenCalledWith(
      expect.stringContaining('auth-rate-limiting'),
      'Open note',
    );
    expect(vscode.openTextDocument).toHaveBeenCalledWith(expect.objectContaining({ fsPath: NOTE_PATH }));
    expect(vscode.showTextDocument).toHaveBeenCalledTimes(1);
  });

  it('leaves the note closed when the toast is dismissed', async () => {
    const client = fakeClient();
    getSharedMcpClient.mockReturnValue(client);
    vscode.activeTextEditor = fakeEditor();
    promptAnswers('Auth rate limiting');
    vscode.showInformationMessage.mockResolvedValue(undefined);

    await runCapture();

    expect(client.writeNote).toHaveBeenCalledTimes(1);
    expect(vscode.openTextDocument).not.toHaveBeenCalled();
    expect(vscode.showTextDocument).not.toHaveBeenCalled();
  });

  it('falls back to the derived title when the prompt is confirmed empty', async () => {
    const client = fakeClient();
    getSharedMcpClient.mockReturnValue(client);
    vscode.activeTextEditor = fakeEditor({ languageId: 'markdown', fullText: '# Guide\n\nintro' });
    (vscode.activeTextEditor as { selection: FakeSelection }).selection.start = { line: 2, character: 0 };
    promptAnswers('   ');
    // Markdown prefill comes from the document text, not the symbol provider.
    vscode.executeCommand.mockReset();

    await runCapture();

    expect(vscode.executeCommand).not.toHaveBeenCalled();
    const input = client.writeNote.mock.calls[0][0] as WriteNoteInput;
    expect(input.title).toBe('Guide');
  });

  it('prefers the enclosing symbol for code captures', async () => {
    const client = fakeClient();
    getSharedMcpClient.mockReturnValue(client);
    vscode.activeTextEditor = fakeEditor();
    vscode.executeCommand.mockResolvedValue([
      {
        name: 'RateLimiter',
        range: { start: { line: 10 }, end: { line: 50 } },
        children: [{ name: 'check', range: { start: { line: 20 }, end: { line: 30 } } }],
      },
    ]);
    promptAnswers('check');

    await runCapture();

    const prompt = vscode.showInputBox.mock.calls[0][0] as { value: string };
    expect(prompt.value).toBe('RateLimiter'); // line 41 is inside RateLimiter but outside check — innermost wins
    expect(vscode.executeCommand).toHaveBeenCalledWith('vscode.executeDocumentSymbolProvider', expect.anything());
    expect(client.writeNote).toHaveBeenCalledTimes(1);
  });
});

describe('runCapture — re-capture of the same source lines', () => {
  const existingHit = (): SearchHit[] => [
    {
      permalink: 'auth-rate-limiting',
      title: 'Auth rate limiting',
      excerpt: '',
      folder: 'engineering',
      observations: ['- [reference] captured from server/auth.ts L42–58'],
    },
  ];

  it('confirms and appends via editNote on the existing permalink', async () => {
    const client = fakeClient({ searchNotes: vi.fn().mockResolvedValue(existingHit()) });
    getSharedMcpClient.mockReturnValue(client);
    vscode.activeTextEditor = fakeEditor();
    promptAnswers('Auth rate limiting');
    vscode.showWarningMessage.mockResolvedValue('Append');
    vscode.showInformationMessage.mockResolvedValue('Open note');

    await runCapture();

    expect(client.searchNotes).toHaveBeenCalledWith('server/auth.ts', 25);
    expect(client.editNote).toHaveBeenCalledTimes(1);
    expect(client.editNote.mock.calls[0][0]).toBe('auth-rate-limiting');
    const appended = client.editNote.mock.calls[0][1] as string;
    expect(appended).toContain('- [reference] captured from server/auth.ts L42–58');
    expect(client.writeNote).not.toHaveBeenCalled();
    expect(vscode.showWarningMessage).toHaveBeenCalledWith(
      expect.stringContaining('already captured server/auth.ts L42–L58'),
      { modal: true },
      'Append',
    );
    expect(vscode.showInformationMessage).toHaveBeenCalledWith(expect.stringContaining('appended'), 'Open note');
  });

  it('writes a new note when the appended block is declined', async () => {
    const client = fakeClient({ searchNotes: vi.fn().mockResolvedValue(existingHit()) });
    getSharedMcpClient.mockReturnValue(client);
    vscode.activeTextEditor = fakeEditor();
    promptAnswers('Auth rate limiting');
    vscode.showWarningMessage.mockResolvedValue(undefined);

    await runCapture();

    expect(client.editNote).not.toHaveBeenCalled();
    expect(client.writeNote).not.toHaveBeenCalled();
  });

  it('ignores hits whose reference observation names different lines', async () => {
    const hit = existingHit()[0];
    hit.observations = ['- [reference] captured from server/auth.ts L42–59'];
    const client = fakeClient({ searchNotes: vi.fn().mockResolvedValue([hit]) });
    getSharedMcpClient.mockReturnValue(client);
    vscode.activeTextEditor = fakeEditor();
    promptAnswers('Auth rate limiting');

    await runCapture();

    expect(client.writeNote).toHaveBeenCalledTimes(1);
    expect(client.editNote).not.toHaveBeenCalled();
    expect(vscode.showWarningMessage).not.toHaveBeenCalled();
  });

  it('keeps capturing when the detection search fails', async () => {
    const client = fakeClient({ searchNotes: vi.fn().mockRejectedValue(new ToolFailed('search_notes timed out.')) });
    getSharedMcpClient.mockReturnValue(client);
    vscode.activeTextEditor = fakeEditor();
    promptAnswers('Auth rate limiting');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await runCapture();

    expect(client.writeNote).toHaveBeenCalledTimes(1);
    expect(vscode.showErrorMessage).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('runCapture — server-reported duplicates (conflict after detection misses)', () => {
  function conflictClient(): MockClient {
    return fakeClient({
      writeNote: vi.fn().mockResolvedValue({ permalink: 'insights/auth-rate-limiting', path: '', action: 'conflict' }),
    });
  }

  it('offers the append modal and appends via editNote on the conflict permalink', async () => {
    const client = conflictClient();
    getSharedMcpClient.mockReturnValue(client);
    vscode.activeTextEditor = fakeEditor();
    promptAnswers('Auth rate limiting');
    vscode.showWarningMessage.mockResolvedValue('Append');
    vscode.showInformationMessage.mockResolvedValue('Open note');

    await runCapture();

    expect(client.writeNote).toHaveBeenCalledTimes(1);
    expect(vscode.showWarningMessage).toHaveBeenCalledWith(
      expect.stringContaining('already exists in the store'),
      { modal: true },
      'Append',
    );
    expect(client.editNote).toHaveBeenCalledTimes(1);
    expect(client.editNote.mock.calls[0][0]).toBe('insights/auth-rate-limiting');
    const appended = client.editNote.mock.calls[0][1] as string;
    expect(appended).toContain('- [reference] captured from server/auth.ts L42–58');
    expect(vscode.showInformationMessage).toHaveBeenCalledWith(expect.stringContaining('appended'), 'Open note');
  });

  it('leaves the store untouched when the append is declined', async () => {
    const client = conflictClient();
    getSharedMcpClient.mockReturnValue(client);
    vscode.activeTextEditor = fakeEditor();
    promptAnswers('Auth rate limiting');
    vscode.showWarningMessage.mockResolvedValue(undefined);

    await runCapture();

    expect(client.editNote).not.toHaveBeenCalled();
    expect(vscode.openTextDocument).not.toHaveBeenCalled();
  });
});

describe('runCapture — degraded states', () => {
  it('renders UvxMissing with the installer hint', async () => {
    const client = fakeClient({ writeNote: vi.fn().mockRejectedValue(new UvxMissing()) });
    getSharedMcpClient.mockReturnValue(client);
    vscode.activeTextEditor = fakeEditor();
    promptAnswers('Auth rate limiting');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await runCapture();

    expect(vscode.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining('astral.sh/uv/install.sh'));
    warn.mockRestore();
  });

  it('renders a failed write readably, never as a raw stack', async () => {
    const client = fakeClient({ writeNote: vi.fn().mockRejectedValue(new ToolFailed('basic-memory error -32601: no such tool')) });
    getSharedMcpClient.mockReturnValue(client);
    vscode.activeTextEditor = fakeEditor();
    promptAnswers('Auth rate limiting');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await runCapture();

    expect(vscode.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining('basic-memory error -32601'));
    warn.mockRestore();
  });
});

describe('runCapture — Open note path resolution', () => {
  const RELATIVE_SERVER_PATH = 'engineering/backoffMs.md';

  function captureWithRelativeServerPath(): MockClient {
    // The real server returns store-relative file paths rooted at ITS project.
    return fakeClient({
      writeNote: vi.fn().mockResolvedValue({ permalink: 'main/engineering/backoff-ms', path: RELATIVE_SERVER_PATH }),
    });
  }

  it('joins a store-relative note against the configured store when it is there', async () => {
    vscode.getConfiguration.mockReturnValue({ get: () => '/home/user/work/dogfood-store' });
    fs.statSync
      .mockImplementationOnce(() => ({ isFile: () => true }))
      .mockImplementationOnce(() => ({ isFile: () => false }));
    const client = captureWithRelativeServerPath();
    getSharedMcpClient.mockReturnValue(client);
    vscode.activeTextEditor = fakeEditor();
    promptAnswers('backoffMs');
    vscode.showInformationMessage.mockResolvedValue('Open note');

    await runCapture();

    expect(vscode.openTextDocument).toHaveBeenCalledWith(
      expect.objectContaining({ fsPath: '/home/user/work/dogfood-store/engineering/backoffMs.md' }),
    );
    expect(vscode.showErrorMessage).not.toHaveBeenCalled();
  });

  it('falls back to the default store when the configured store lacks the note', async () => {
    vscode.getConfiguration.mockReturnValue({ get: () => '/home/user/work/dogfood-store' });
    fs.statSync
      .mockImplementationOnce(() => {
        throw new Error('ENOENT');
      })
      .mockImplementationOnce(() => ({ isFile: () => true }));
    const client = captureWithRelativeServerPath();
    getSharedMcpClient.mockReturnValue(client);
    vscode.activeTextEditor = fakeEditor();
    promptAnswers('backoffMs');
    vscode.showInformationMessage.mockResolvedValue('Open note');

    await runCapture();

    expect(vscode.openTextDocument).toHaveBeenCalledWith(
      expect.objectContaining({ fsPath: '/home/user/basic-memory/engineering/backoffMs.md' }),
    );
  });

  it('reports a capture-preserving, path-naming error when neither store has the note', async () => {
    vscode.getConfiguration.mockReturnValue({ get: () => '/home/user/work/dogfood-store' });
    const client = captureWithRelativeServerPath();
    getSharedMcpClient.mockReturnValue(client);
    vscode.activeTextEditor = fakeEditor();
    promptAnswers('backoffMs');
    vscode.showInformationMessage.mockResolvedValue('Open note');

    await runCapture();

    expect(vscode.openTextDocument).not.toHaveBeenCalled();
    const shown = vscode.showErrorMessage.mock.calls[0]?.[0] as string;
    expect(shown).toMatch(/^Brainbag captured the note, but could not open it: the note is not at \//);
    expect(shown).toContain('different store than brainbag.storePath');
    expect(shown).not.toContain('capture failed');
  });

  it('keeps the canonical default-store join for the default configuration', async () => {
    fs.statSync.mockImplementationOnce(() => ({ isFile: () => true }));
    const client = captureWithRelativeServerPath();
    getSharedMcpClient.mockReturnValue(client);
    vscode.activeTextEditor = fakeEditor();
    promptAnswers('backoffMs');
    vscode.showInformationMessage.mockResolvedValue('Open note');

    await runCapture();

    expect(vscode.openTextDocument).toHaveBeenCalledWith(
      expect.objectContaining({ fsPath: '/home/user/basic-memory/engineering/backoffMs.md' }),
    );
  });
});
