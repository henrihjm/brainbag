import * as vscode from 'vscode';
import { BasicMemoryMcpClient } from './mcpClient';

/**
 * One shared MCP client per window: the extension host runs once per window,
 * so a module singleton is exactly one stdio server per editor. Features get
 * it via `getSharedMcpClient()`; the dispose hook registered in `activate()`
 * kills the server when the window closes.
 */
let shared: BasicMemoryMcpClient | undefined;

export function getSharedMcpClient(): BasicMemoryMcpClient {
  if (!shared) {
    shared = new BasicMemoryMcpClient();
  }
  return shared;
}

/**
 * Registers the shared client's cleanup. Call once from `activate()`; the
 * spawn itself stays lazy until the first request.
 */
export function registerSharedMcpClient(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    new vscode.Disposable(() => {
      shared?.dispose();
      shared = undefined;
    }),
  );
}
