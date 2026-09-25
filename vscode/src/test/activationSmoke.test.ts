import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { runTests } from '@vscode/test-electron';
import { describe, expect, it } from 'vitest';

// src/test/ when type-checked and compiled (CJS), and the same source
// directory at vitest runtime — vitest's transform defines __dirname too.
const here = __dirname;
const packageRoot = path.resolve(here, '..', '..');
const extensionTestsPath = path.join(
  packageRoot,
  'out',
  'test',
  'extensionHostSmokeRunner.js',
);

/**
 * Launches a real VS Code instance against the compiled extension and runs
 * src/test/extensionHostSmokeRunner.ts inside its extension host. On Linux
 * the process needs a display — run under `xvfb-run -a` in CI.
 */
describe('activation smoke (extension host)', () => {
  it('activates, registers the four commands, opens a captured note, and creates the recall participant', async () => {
    if (
      process.platform === 'linux' &&
      !process.env.DISPLAY &&
      spawnSync('which', ['Xvfb']).status !== 0
    ) {
      throw new Error(
        'no display and no Xvfb available — run the suite under xvfb-run -a',
      );
    }

    // runTests resolves with the VS Code process exit code (0 on success)
    // and rejects with TestRunFailedError when the in-host runner throws.
    const exitCode = await runTests({
      extensionDevelopmentPath: packageRoot,
      extensionTestsPath,
      launchArgs: ['--disable-extensions', '--disable-gpu', '--disable-dev-shm-usage'],
    });
    expect(exitCode).toBe(0);
  }, 300_000);
});
