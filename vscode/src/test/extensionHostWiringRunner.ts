import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';

const EXTENSION_ID = 'brainbag.brainbag-vscode';

/**
 * Executed inside the test instance of VS Code by @vscode/test-electron:
 * dogfoods `brainbag.wireWorkspace` twice against the launched workspace and
 * verifies the acceptance invariant — run 1 merges the block, run 2 is a
 * byte-for-byte no-op, and comments plus unrelated servers survive both.
 *
 * Environment knobs (set by wiringIntegration.test.ts or the dogfood script):
 * - BRAINBAG_WIRING_OUT — where to write the before/after evidence JSON.
 * - BRAINBAG_WIRING_EXPECT — JSON array of substrings that must survive.
 * - BRAINBAG_DOGFOOD_PAUSE_MS — pause after each run (screenshot windows for
 *   the visual evidence; writes /tmp/bb-dogfood-N markers at each pause).
 */
export async function run(): Promise<void> {
  const extension = vscode.extensions.getExtension(EXTENSION_ID);
  if (!extension) {
    throw new Error(`extension ${EXTENSION_ID} not found in the test instance`);
  }
  await extension.activate();

  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    throw new Error('no workspace folder — launch VS Code with the fixture workspace');
  }
  const mcpPath = path.join(folder.uri.fsPath, '.vscode', 'mcp.json');
  const before = await fs.readFile(mcpPath, 'utf8');

  // Run 1 — merges the basic-memory block.
  await vscode.commands.executeCommand('brainbag.wireWorkspace');
  const afterRun1 = await fs.readFile(mcpPath, 'utf8');
  if (afterRun1 === before) {
    throw new Error('run 1 left the file unchanged — the merge did not happen');
  }
  expectContains(afterRun1, ['"basic-memory"', '--prerelease=allow'], 'run 1');

  // Run 2 — the install.sh virtue: byte-for-byte no-op.
  await vscode.commands.executeCommand('brainbag.wireWorkspace');
  const afterRun2 = await fs.readFile(mcpPath, 'utf8');
  if (afterRun2 !== afterRun1) {
    throw new Error('run 2 changed the file — idempotency broken');
  }

  const expected = process.env.BRAINBAG_WIRING_EXPECT;
  if (expected) {
    expectContains(afterRun2, JSON.parse(expected) as string[], 'run 2 (preservation)');
  }

  const out = process.env.BRAINBAG_WIRING_OUT;
  if (out) {
    await fs.writeFile(out, JSON.stringify({ before, afterRun1, afterRun2 }, null, 2));
  }

  const pause = Number(process.env.BRAINBAG_DOGFOOD_PAUSE_MS ?? '0');
  if (pause > 0) {
    // Toast from run 1 is up; give the capture loop its window.
    await markAndPause(1, pause);
    // Show the wired file — the shot proves comments survived.
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(mcpPath)));
    // Toast from run 2 ("no change") over the preserved file.
    await vscode.commands.executeCommand('brainbag.wireWorkspace');
    const afterRun3 = await fs.readFile(mcpPath, 'utf8');
    if (afterRun3 !== afterRun1) {
      throw new Error('run 3 changed the file — idempotency broken');
    }
    await markAndPause(2, pause);
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
  }
}

async function markAndPause(n: number, ms: number): Promise<void> {
  await fs.writeFile(path.join(os.tmpdir(), `bb-dogfood-${n}`), String(Date.now()));
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function expectContains(haystack: string, needles: string[], label: string): void {
  for (const needle of needles) {
    if (!haystack.includes(needle)) {
      throw new Error(`${label}: expected the file to contain "${needle}" — content not preserved`);
    }
  }
}
