import * as vscode from 'vscode';

export const PARTICIPANT_ID = 'brainbag.recall';

const SCAFFOLD_DIGEST =
  'Brainbag recall is being wired up — the `search_notes`-backed digest lands in a follow-up PR. ' +
  'In the meantime, run **Brainbag: Search Notes**.';

/**
 * Registration seam for the recall chat participant (`@brainbag`). The
 * follow-up PR replaces the placeholder digest with real recall; the
 * participant id stays the manifest-declared `brainbag.recall`.
 */
export function registerParticipant(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.chat.createChatParticipant(PARTICIPANT_ID, recallHandler),
  );
}

async function recallHandler(
  _request: vscode.ChatRequest,
  _context: vscode.ChatContext,
  response: vscode.ChatResponseStream,
): Promise<void> {
  response.markdown(SCAFFOLD_DIGEST);
}
