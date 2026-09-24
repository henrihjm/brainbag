import * as vscode from 'vscode';

import { StorePaths } from './storePaths';
import { errorMessage } from './errors';
import { fetchSearchHits, findNoteForPermalink, searchNotice, toSearchPreviews } from './searchModel';
import { getSharedMcpClient } from './shared';

/**
 * Debounced while the user types; a new keystroke invalidates the previous
 * fetch, so slow cold-start answers never paint over a newer query.
 */
const SEARCH_DEBOUNCE_MS = 300;

type SearchPickItem = vscode.QuickPickItem & { permalink?: string };

/**
 * `brainbag.searchStore` — a Quick Pick over the shared MCP client's
 * `search_notes`. Per-hit previews (title, excerpt, permalink); accepting a
 * hit opens the note file on disk. Failures render as a notice row in the
 * pick itself — never a modal.
 */
export async function runSearchStore(): Promise<void> {
  const pick = vscode.window.createQuickPick<SearchPickItem>();
  pick.placeholder = 'Search your knowledge store — semantic search over every note';
  pick.matchOnDescription = false;
  pick.matchOnDetail = false;

  let token = 0;
  let debounce: NodeJS.Timeout | undefined;

  const fetchFor = (query: string): void => {
    const mine = ++token;
    pick.busy = true;
    void (async () => {
      const outcome = await fetchSearchHits(getSharedMcpClient(), query);
      if (mine !== token) return; // a newer keystroke superseded this answer
      pick.busy = false;
      pick.items = outcome.ok
        ? toSearchPreviews(outcome.hits).map((preview) => ({
            label: preview.label,
            description: preview.description,
            detail: preview.detail,
            permalink: preview.permalink,
          }))
        : [searchNotice(outcome)];
    })();
  };

  pick.onDidChangeValue((value) => {
    if (debounce) clearTimeout(debounce);
    const query = value.trim();
    if (!query) {
      token++; // invalidate any in-flight fetch
      pick.busy = false;
      pick.items = [];
      return;
    }
    debounce = setTimeout(() => {
      debounce = undefined;
      fetchFor(query);
    }, SEARCH_DEBOUNCE_MS);
  });

  pick.onDidAccept(() => {
    const selected = pick.selectedItems[0];
    if (!selected?.permalink) return; // notice row or empty selection — stay open
    pick.hide();
    void openSearchHit(selected.permalink);
  });

  pick.onDidHide(() => {
    token++; // cancel any in-flight fetch
    if (debounce) clearTimeout(debounce);
    pick.dispose();
  });

  pick.show();
}

/**
 * Opens the note a hit points at. Permalinks are server-generated and the
 * index is disk-truth, so the mapping goes through the StorePaths index;
 * a hit that no longer exists on disk surfaces as a calm info message.
 */
export async function openSearchHit(permalink: string): Promise<void> {
  const paths = currentStorePaths();
  let notes;
  try {
    notes = await paths.listNotes();
  } catch (err) {
    void vscode.window.showWarningMessage(`Brainbag: could not read the store to locate the note — ${errorMessage(err)}`);
    return;
  }
  const note = findNoteForPermalink(notes, permalink);
  if (!note) {
    void vscode.window.showInformationMessage(
      `Brainbag: could not locate "${permalink}" on disk under ${paths.resolve()} — the note may have been renamed.`,
    );
    return;
  }
  await vscode.window.showTextDocument(vscode.Uri.file(note.absolutePath), { preview: true });
}

function currentStorePaths(): StorePaths {
  return new StorePaths({
    settingValue: vscode.workspace.getConfiguration('brainbag').get<string>('storePath'),
  });
}
