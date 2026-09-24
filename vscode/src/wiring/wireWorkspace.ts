import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { getSharedMcpClient } from '../store/shared';
import { runWiring, renderSummary, type WiringIo, type WiringOutcome, type WireScope } from './wire';

export const WIRE_COMMAND_ID = 'brainbag.wireWorkspace';

/**
 * Command registration for one-click workspace wiring. The body delegates to
 * the pure orchestrator in `./wire`; this glue only resolves paths, provides
 * real IO, and renders the summary. Injectable via `deps` for tests.
 */
export function registerWireWorkspace(
  context: vscode.ExtensionContext,
  deps: WiringDeps = defaultDeps(),
): void {
  context.subscriptions.push(
    vscode.commands.registerCommand(WIRE_COMMAND_ID, (arg?: unknown) =>
      // Returned so executeCommand awaits the flow (it never rejects);
      // the command palette tolerates a floating promise the same way.
      executeWiring(scopeFor(arg), deps),
    ),
  );
}

export interface WiringDeps {
  io: WiringIo;
  showSummary(outcome: WiringOutcome): Promise<void>;
  /** Calm, actionable one-liner for resolvable-but-blocked situations. */
  showGuidance(message: string): Thenable<unknown>;
}

/** `--user` targets the user's settings.json; anything else wires the workspace. */
export function scopeFor(arg: unknown): WireScope {
  return arg === '--user' ? 'user' : 'workspace';
}

/**
 * Runs one wiring flow end to end for `scope`. Never rejects for an expected
 * degraded state — those reach the user as guidance; truly unexpected errors
 * surface as one calm message line.
 */
export async function executeWiring(scope: WireScope, deps: WiringDeps): Promise<void> {
  try {
    const target = await resolveTarget(scope);
    if ('error' in target) {
      await deps.showGuidance(target.error);
      return;
    }
    const outcome = await runWiring(deps.io, { scope, file: target.file });
    await deps.showSummary(outcome);
  } catch (err) {
    // Unexpected (permission errors, …): still no stack traces — one calm line.
    void vscode.window.showErrorMessage(
      `Brainbag wiring failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

type ResolvedTarget = { file: string } | { error: string };

async function resolveTarget(scope: WireScope): Promise<ResolvedTarget> {
  if (scope === 'user') {
    const settings = userSettingsFile(process.platform, vscode.env.appName, os.homedir(), process.env);
    if (!settings) {
      return {
        error:
          "couldn't locate your user settings file — open 'Preferences: Open User Settings (JSON)' " +
          'and paste the mcp block from the brainbag configs/vscode.md',
      };
    }
    return { file: settings };
  }
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    return {
      error:
        'open a folder first — workspace wiring writes .vscode/mcp.json; ' +
        'for store-everywhere wiring run "Brainbag: Wire Workspace to Store" with the --user argument',
    };
  }
  return { file: path.join(folder.uri.fsPath, '.vscode', 'mcp.json') };
}

// ---------------------------------------------------------------------------
// User settings location
// ---------------------------------------------------------------------------

/** Maps `vscode.env.appName` to its user-data directory name. */
const APP_NAME_DIRS: Record<string, string> = {
  'Visual Studio Code': 'Code',
  'Visual Studio Code - Insiders': 'Code - Insiders',
  'Visual Studio Code - OSS': 'Code - OSS',
  VSCodium: 'VSCodium',
};

/**
 * Resolves the user-level `settings.json` (where user MCP servers ride under
 * the `mcp` key). Portable installs (`VSCODE_PORTABLE`) win; otherwise the
 * standard per-platform user-data dir for the running app variant. Returns
 * undefined when the platform gives no usable base (calm fallback, no guess).
 */
export function userSettingsFile(
  platform: NodeJS.Platform,
  appName: string,
  home: string,
  env: NodeJS.ProcessEnv,
): string | undefined {
  if (env.VSCODE_PORTABLE) {
    return path.join(env.VSCODE_PORTABLE, 'user-data', 'User', 'settings.json');
  }
  const dir = APP_NAME_DIRS[appName] ?? 'Code';
  let base: string | undefined;
  if (platform === 'win32') {
    base = env.APPDATA ? path.join(env.APPDATA, dir, 'User') : undefined;
  } else if (platform === 'darwin') {
    base = path.join(home, 'Library', 'Application Support', dir, 'User');
  } else {
    base = path.join(home, '.config', dir, 'User');
  }
  return base ? path.join(base, 'settings.json') : undefined;
}

// ---------------------------------------------------------------------------
// Real IO
// ---------------------------------------------------------------------------

function defaultDeps(): WiringDeps {
  return {
    io: defaultIo(),
    showSummary: showSummaryInWindow,
    showGuidance: (message) => {
      // Fire-and-forget — a toast hint must not block the flow either.
      void vscode.window.showInformationMessage(`Brainbag wiring — ${message}`);
      return Promise.resolve();
    },
  };
}

function defaultIo(): WiringIo {
  return {
    pathExists: async (file) => {
      try {
        await fs.access(file);
        return true;
      } catch {
        return false;
      }
    },
    readFile: (file) => fs.readFile(file, 'utf8'),
    writeFile: (file, content) => fs.writeFile(file, content, 'utf8'),
    mkdirp: async (dir) => {
      await fs.mkdir(dir, { recursive: true });
    },
    uvxOnPath: checkUvxOnPath,
    initializeServer: () => getSharedMcpClient().initialize(),
  };
}

/** Probes `uvx --version` — cheap, no server boot; false on ENOENT or a bad exit. */
function checkUvxOnPath(): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn('uvx', ['--version'], { stdio: 'ignore' });
    const timer = setTimeout(() => {
      child.kill();
      resolve(false);
    }, 10_000);
    child.on('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });
}

/** One line per check in a toast; offers to open the file it touched. */
function showSummaryInWindow(outcome: WiringOutcome): Promise<void> {
  const button = outcome.fileChanged
    ? outcome.scope === 'user'
      ? 'Open settings.json'
      : 'Open mcp.json'
    : undefined;
  // Fire-and-forget: the wiring flow ends when the summary is shown — it must
  // not wait on a toast choice that may never come (buttoned toasts do not
  // auto-dismiss, e.g. in the extension-host test instance).
  void vscode.window
    .showInformationMessage(renderSummary(outcome), ...(button ? [button] : []))
    .then(
      async (picked) => {
        if (picked === button && button) {
          const document = await vscode.workspace.openTextDocument(vscode.Uri.file(outcome.file));
          await vscode.window.showTextDocument(document);
        }
      },
      (error: unknown) => {
        void vscode.window.showErrorMessage(`Brainbag wiring — ${String(error)}`);
      },
    );
  return Promise.resolve();
}
