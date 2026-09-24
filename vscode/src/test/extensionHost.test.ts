import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import path from 'node:path';
import { runTests } from '@vscode/test-electron';
import { afterAll, describe, expect, it } from 'vitest';
import { parseLoose } from '../wiring/mcpJsonc';

// src/test/ when type-checked and compiled (CJS), and the same source
// directory at vitest runtime — vitest's transform defines __dirname too.
const here = __dirname;
const packageRoot = path.resolve(here, '..', '..');

const extensionTestPath = (runner: string): string =>
  path.join(packageRoot, 'out', 'test', runner);

/**
 * Both extension-host tests live in one file and run sequentially: @vscode/
 * test-electron refuses to start a second VS Code while one is already
 * running ("only supported if no other instance of Code is running"), so
 * parallel vitest workers would flake. Unit-test files still parallelize.
 */
function requireDisplay(): void {
  if (process.platform === 'linux' && !process.env.DISPLAY && spawnSync('which', ['Xvfb']).status !== 0) {
    throw new Error('no display and no Xvfb available — run the suite under xvfb-run -a');
  }
}

const FIXTURE_MCP_JSON = `{
  // Copilot's own search helper
  "perplexity": {
    "command": "npx",
    "args": ["-y", "@perplexity/mcp"]
  },
  "servers": {
    "github": {
      "command": "docker",
      "args": ["run", "ghcr.io/github-mcp"]
    }
  }
}`;

/** Substrings that must survive wiring — the comment and unrelated servers. */
const EXPECTED_SURVIVORS = ['// Copilot', '"perplexity"', '"github"'];

let fixtureRoot = '';
let resultsFile = '';

afterAll(async () => {
  if (fixtureRoot) await fs.rm(fixtureRoot, { recursive: true, force: true });
  if (resultsFile) await fs.rm(resultsFile, { force: true });
});

describe('activation smoke (extension host)', () => {
  it('activates, registers the four commands, and creates the recall participant', async () => {
    requireDisplay();

    // runTests resolves with the VS Code process exit code (0 on success)
    // and rejects with TestRunFailedError when the in-host runner throws.
    const exitCode = await runTests({
      extensionDevelopmentPath: packageRoot,
      extensionTestsPath: extensionTestPath('extensionHostSmokeRunner.js'),
      launchArgs: ['--disable-extensions', '--disable-gpu', '--disable-dev-shm-usage'],
    });
    expect(exitCode).toBe(0);
  }, 300_000);
});

describe('wiring integration (extension host)', () => {
  it('merges the block, preserves the file, and is idempotent', async () => {
    requireDisplay();

    fixtureRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'bb-wiring-it-'));
    await fs.mkdir(path.join(fixtureRoot, '.vscode'), { recursive: true });
    await fs.writeFile(path.join(fixtureRoot, '.vscode', 'mcp.json'), FIXTURE_MCP_JSON);
    resultsFile = path.join(os.tmpdir(), `bb-wiring-results-${process.pid}.json`);

    const exitCode = await runTests({
      extensionDevelopmentPath: packageRoot,
      extensionTestsPath: extensionTestPath('extensionHostWiringRunner.js'),
      launchArgs: [fixtureRoot, '--disable-extensions', '--disable-gpu', '--disable-dev-shm-usage'],
      extensionTestsEnv: {
        BRAINBAG_WIRING_OUT: resultsFile,
        BRAINBAG_WIRING_EXPECT: JSON.stringify(EXPECTED_SURVIVORS),
      },
    });
    expect(exitCode).toBe(0);

    const raw = await fs.readFile(resultsFile, 'utf8');
    const results = JSON.parse(raw) as { before: string; afterRun1: string; afterRun2: string };

    // Run 1 merged the exact block; run 2 did not change a byte.
    expect(results.afterRun1).not.toBe(results.before);
    expect(results.afterRun2).toBe(results.afterRun1);

    // The merged document keeps its comments — parse it JSONC-loosely.
    const merged = parseLoose(results.afterRun1) as {
      servers: Record<string, { command: string; args: string[] }>;
    };
    expect(merged.servers['basic-memory']).toEqual({
      command: 'uvx',
      args: ['--prerelease=allow', 'basic-memory', 'mcp'],
    });
    expect(merged.servers.github).toEqual({
      command: 'docker',
      args: ['run', 'ghcr.io/github-mcp'],
    });
    expect(results.afterRun1).toContain('// Copilot');
  }, 300_000);
});
