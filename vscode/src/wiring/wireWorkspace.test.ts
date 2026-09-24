import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as os from 'node:os';
import * as path from 'node:path';
import { executeWiring, registerWireWorkspace, scopeFor, userSettingsFile, WIRE_COMMAND_ID } from './wireWorkspace';
import type { WiringDeps } from './wireWorkspace';
import type { WiringIo, WiringOutcome } from './wire';

const vscode = vi.hoisted(() => {
  const subscriptions: { dispose(): unknown }[] = [];
  const registered: { id: string; handler: (...args: unknown[]) => unknown }[] = [];
  const state = {
    appName: 'Visual Studio Code' as string,
    folders: [{ uri: { fsPath: '/ws' }, name: 'ws', index: 0 }] as
      | { uri: { fsPath: string }; name: string; index: number }[]
      | undefined,
  };
  return {
    commands: {
      registerCommand: vi.fn((id: string, handler: (...args: unknown[]) => unknown) => {
        registered.push({ id, handler });
        return { dispose: () => undefined };
      }),
    },
    window: {
      showInformationMessage: vi.fn<(message?: string) => Promise<undefined>>(async () => undefined),
      showErrorMessage: vi.fn<(message?: string) => Promise<undefined>>(async () => undefined),
    },
    workspace: {
      get workspaceFolders() {
        return state.folders;
      },
    },
    env: {
      get appName() {
        return state.appName;
      },
    },
    Uri: { file: (p: string) => ({ fsPath: p }) },
    __state: state,
    __subscriptions: subscriptions,
    __registered: registered,
  };
});

vi.mock('vscode', () => vscode);

interface TestDeps extends WiringDeps {
  files: Map<string, string>;
  written: { path: string; content: string }[];
  summaries: WiringOutcome[];
  guidance: string[];
}

function makeDeps(overrides: Partial<WiringIo> = {}): TestDeps {
  const files = new Map<string, string>();
  const written: { path: string; content: string }[] = [];
  const summaries: WiringOutcome[] = [];
  const guidance: string[] = [];
  const io: WiringIo = {
    pathExists: async (p) => files.has(p),
    readFile: async (p) => {
      const hit = files.get(p);
      if (hit === undefined) throw new Error(`ENOENT: ${p}`);
      return hit;
    },
    writeFile: async (p, content) => {
      written.push({ path: p, content });
      files.set(p, content);
    },
    mkdirp: async () => undefined,
    uvxOnPath: async () => true,
    initializeServer: async () => ({ serverName: 'basic-memory', version: '0.23.2' }),
    ...overrides,
  };
  return {
    io,
    files,
    written,
    summaries,
    guidance,
    showSummary: async (outcome) => {
      summaries.push(outcome);
    },
    showGuidance: async (message) => {
      guidance.push(message);
    },
  };
}

beforeEach(() => {
  vscode.__state.appName = 'Visual Studio Code';
  vscode.__state.folders = [{ uri: { fsPath: '/ws' }, name: 'ws', index: 0 }];
});

describe('scopeFor', () => {
  it("maps the '--user' argument to user scope and anything else to workspace", () => {
    expect(scopeFor('--user')).toBe('user');
    expect(scopeFor(undefined)).toBe('workspace');
    expect(scopeFor('')).toBe('workspace');
    expect(scopeFor('--User')).toBe('workspace');
  });
});

describe('userSettingsFile', () => {
  it('resolves per-platform user-data dirs for known app variants', () => {
    const home = os.homedir();
    expect(userSettingsFile('linux', 'Visual Studio Code', home, {})).toBe(
      `${home}/.config/Code/User/settings.json`,
    );
    expect(userSettingsFile('linux', 'Visual Studio Code - Insiders', home, {})).toBe(
      `${home}/.config/Code - Insiders/User/settings.json`,
    );
    expect(userSettingsFile('darwin', 'Visual Studio Code', home, {})).toBe(
      `${home}/Library/Application Support/Code/User/settings.json`,
    );
    expect(userSettingsFile('win32', 'Visual Studio Code', home, { APPDATA: 'C:\\AppData' })).toBe(
      path.join('C:\\AppData', 'Code', 'User', 'settings.json'),
    );
  });

  it('honors portable installs and falls back to Code for unknown variants', () => {
    const home = os.homedir();
    expect(userSettingsFile('linux', 'VSCodium', home, {})).toContain('VSCodium');
    expect(userSettingsFile('linux', 'Some Fork', home, {})).toBe(`${home}/.config/Code/User/settings.json`);
    expect(userSettingsFile('linux', 'Visual Studio Code', home, { VSCODE_PORTABLE: '/portable' })).toBe(
      '/portable/user-data/User/settings.json',
    );
    // win32 without APPDATA → no usable base, calm undefined instead of a guess.
    expect(userSettingsFile('win32', 'Visual Studio Code', home, {})).toBeUndefined();
  });
});

describe('registerWireWorkspace', () => {
  it("registers brainbag.wireWorkspace and tracks it in context.subscriptions", () => {
    const context = { subscriptions: [] as { dispose(): unknown }[] };
    registerWireWorkspace(context as never, makeDeps());

    expect(vscode.commands.registerCommand).toHaveBeenCalledWith(WIRE_COMMAND_ID, expect.any(Function));
    expect(context.subscriptions).toHaveLength(1);
  });
});

describe('executeWiring — workspace flow', () => {
  it('merges into the first workspace folder and shows the summary', async () => {
    const deps = makeDeps();
    await executeWiring('workspace', deps);

    expect(deps.guidance).toHaveLength(0);
    expect(deps.summaries).toHaveLength(1);
    expect(deps.written).toHaveLength(1);
    expect(deps.written[0].path).toBe('/ws/.vscode/mcp.json');
    expect(deps.summaries[0].checks).toHaveLength(3);
  });

  it('guides instead of erroring when no folder is open', async () => {
    vscode.__state.folders = undefined;
    const deps = makeDeps();
    await executeWiring('workspace', deps);

    expect(deps.summaries).toHaveLength(0);
    expect(deps.written).toHaveLength(0);
    expect(deps.guidance[0]).toContain('open a folder first');
    expect(deps.guidance[0]).toContain('--user');
  });

  it('routes --user to the resolved user settings.json', async () => {
    const deps = makeDeps();
    await executeWiring('user', deps);

    expect(deps.written[0].path).toBe(`${os.homedir()}/.config/Code/User/settings.json`);
    expect(deps.summaries).toHaveLength(1);
  });

  it('answers an unresolvable user path with guidance, never an error modal', async () => {
    vscode.__state.appName = 'Unknown Build';
    const winDeps = makeDeps();
    // Unknown appName falls back to 'Code' — force the unresolvable path on win32 instead.
    const originalPlatform = process.platform;
    const savedAppdata = process.env.APPDATA;
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    delete process.env.APPDATA;
    try {
      await executeWiring('user', winDeps);
      expect(winDeps.guidance[0]).toContain("couldn't locate your user settings file");
      expect(winDeps.summaries).toHaveLength(0);
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
      if (savedAppdata === undefined) delete process.env.APPDATA;
      else process.env.APPDATA = savedAppdata;
    }
  });
});

describe('executeWiring — unexpected failures', () => {
  it('shows one calm error message instead of a stack trace', async () => {
    const deps = makeDeps({
      readFile: async () => {
        throw new Error('EACCES: permission denied');
      },
    });
    vscode.__state.folders = [{ uri: { fsPath: '/ws' }, name: 'ws', index: 0 }];
    // Pre-seed the target so readFile is reached (permission failure on an existing file).
    deps.files.set('/ws/.vscode/mcp.json', '{}');
    await executeWiring('workspace', deps);

    expect(vscode.window.showErrorMessage).toHaveBeenCalledTimes(1);
    expect(vi.mocked(vscode.window.showErrorMessage).mock.calls[0][0]).toContain('Brainbag wiring failed');
    expect(vi.mocked(vscode.window.showErrorMessage).mock.calls[0][0]).toContain('EACCES');
    expect(deps.summaries).toHaveLength(0);
  });
});
