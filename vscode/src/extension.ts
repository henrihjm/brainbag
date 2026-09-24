import * as vscode from 'vscode';
import { registerCommands } from './commands';
import { registerParticipant } from './participant';
import { registerSharedMcpClient } from './store/shared';
import { registerStoreTree } from './tree';

/**
 * Extension entry. Every surface registers through a seam in its own module;
 * follow-up PRs fill the real implementations (tree scan, MCP recall,
 * capture, wiring) inside those modules without touching this file.
 */
export function activate(context: vscode.ExtensionContext): void {
  // The shared MCP client's dispose hook — the spawn itself stays lazy until
  // the first surface actually talks to the store.
  registerSharedMcpClient(context);
  registerStoreTree(context);
  registerCommands(context);
  registerParticipant(context);
}

export function deactivate(): void {}
