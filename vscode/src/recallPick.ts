import * as vscode from 'vscode';

import { describeStoreError, plainText, searchRecall, type RecallDeps } from './recall';
import { defaultRecallDeps } from './participant';

/**
 * The Quick Pick surface of the recall engine (`brainbag.searchStore`): same
 * searchRecall call and error copy as `@brainbag`, rendered as a pick list —
 * the digest logic is not duplicated here.
 *
 * Where Copilot Chat isn't installed, recall answers here instead — this
 * command never depends on a chat host. Registration lives in commands.ts
 * (one guarded registration per command id).
 */
export async function runSearchStorePick(deps: RecallDeps = defaultRecallDeps()): Promise<void> {
  const query = await vscode.window.showInputBox({
    title: 'Brainbag: Search Notes',
    prompt: 'Search the knowledge store',
    placeHolder: 'e.g. auth rate limiting',
  });
  if (query === undefined || !query.trim()) return; // dismissed

  let picked: HitPick | undefined;
  try {
    const digest = await searchRecall(deps, query.trim());
    if (digest.hits.length === 0) {
      await vscode.window.showInformationMessage(`No notes matched “${query.trim()}”.`);
      return;
    }
    picked = await vscode.window.showQuickPick(
      digest.hits.map((hit, index) => toPick(hit, digest.hitPaths[index])),
      { placeHolder: `${digest.hits.length} notes matched “${query.trim()}” — pick one to open`, matchOnDetail: true },
    );
    if (!picked?.path) return;
  } catch (err) {
    // Same calm copy the chat participant shows — window messages render
    // plain text, so the markdown is stripped.
    await vscode.window.showErrorMessage(plainText(describeStoreError(err)));
    return;
  }
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(picked.path)));
}

interface HitPick extends vscode.QuickPickItem {
  /** Absolute note path; null when the permalink didn't resolve to a file. */
  path: string | null;
}

function toPick(hit: { title: string; permalink: string; folder: string; excerpt: string }, path: string | null): HitPick {
  const firstLine = hit.excerpt.split('\n').find((line) => line.trim()) ?? '';
  return {
    label: hit.title || hit.permalink,
    description: hit.folder,
    detail: firstLine,
    path,
  };
}
