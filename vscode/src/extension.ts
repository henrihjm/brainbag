import * as vscode from 'vscode';
import { registerCommands } from './commands';
import { registerParticipant } from './participant';
import { registerStoreTree } from './tree';

/**
 * Extension entry. Every surface registers through a seam in its own module;
 * follow-up PRs fill the real implementations (tree scan, MCP recall,
 * capture, wiring) inside those modules without touching this file.
 */
export function activate(context: vscode.ExtensionContext): void {
  registerStoreTree(context);
  registerCommands(context);
  registerParticipant(context);
}

export function deactivate(): void {}
