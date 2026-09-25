import * as path from 'node:path';
import { statSync } from 'node:fs';
import * as vscode from 'vscode';
import { DEFAULT_STORE_PATH, StorePaths } from '../store/storePaths';
import { UvxMissing } from '../store/mcpClient';
import type { McpClient, SearchHit } from '../store/mcpClient';
import { getSharedMcpClient } from '../store/shared';
import { buildCaptureBody, formatLineRangeProse, referenceObservation } from './formatter';
import type { CaptureSource } from './formatter';
import { enclosingSymbolName, nearestHeading } from './title';

/** The manifest id for this command (kept literal — importing commands.ts would be a cycle). */
const COMMAND_ID = 'brainbag.captureSelection';

/** Registers the real capture command, replacing its scaffold placeholder. */
export function registerCaptureSelection(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand(COMMAND_ID, () => {
      void runCapture();
    }),
  );
}

/**
 * Selection → Quick Pick (title, category, relates_to) → note. The write goes
 * through the shared MCP client so permalinks, observations, and relations
 * stay the server's job; the formatter only shapes the body.
 */
export async function runCapture(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    void vscode.window.showInformationMessage(
      'Brainbag capture: open a file and select the text to capture first.',
    );
    return;
  }
  const selectionText = editor.document.getText(editor.selection);
  if (editor.selection.isEmpty || !selectionText.trim()) {
    void vscode.window.showInformationMessage(
      'Brainbag capture: select the text to capture first, then run Capture Selection as Note.',
    );
    return;
  }
  try {
    await captureFrom(editor, selectionText);
  } catch (err) {
    showCaptureError(err);
  }
}

async function captureFrom(editor: vscode.TextEditor, selectionText: string): Promise<void> {
  const document = editor.document;
  const selection = editor.selection;
  // A selection ending at column 0 of the next line captured its newline, not
  // another line — count the previous line as the end.
  let lineEnd = selection.end.line + 1;
  if (selection.end.character === 0 && lineEnd > selection.start.line + 1) lineEnd -= 1;
  const lineStart = selection.start.line + 1;

  const derived = await deriveTitle(document, selection.start.line);
  const titleInput = await vscode.window.showInputBox({
    prompt: 'Note title',
    placeHolder: derived ? `Defaults to "${derived}"` : 'e.g. Auth rate-limiting decision',
    value: derived ?? '',
  });
  if (titleInput === undefined) return; // Esc — nothing captured
  const category = await vscode.window.showInputBox({
    prompt: 'Category (folder in the store, optional)',
    placeHolder: 'e.g. engineering',
  });
  if (category === undefined) return;
  const relatesTo = await vscode.window.showInputBox({
    prompt: 'Relates to (a note permalink, optional)',
    placeHolder: 'e.g. auth-rate-limiting',
  });
  if (relatesTo === undefined) return;

  const source: CaptureSource = {
    filePath: vscode.workspace.asRelativePath(document.uri),
    lineStart,
    lineEnd,
    workspaceName: vscode.workspace.name ?? undefined,
    dateISO: localDateISO(),
    deepLink: deepLink(document.uri.fsPath, lineStart),
    languageId: document.languageId,
    selection: selectionText,
  };

  const client = getSharedMcpClient();
  const existing = await findExistingCapture(client, source);
  if (existing) {
    const append = await confirmAppend(
      `"${existing.title}" already captured ${source.filePath} ` +
        `${formatLineRangeProse(source.lineStart, source.lineEnd)}. ` +
        'Append to that note instead of creating a new one?',
    );
    if (!append) return;
    const edited = await client.editNote(existing.permalink, buildCaptureBody(source));
    await offerOpenNote(`Brainbag: appended to "${existing.title}".`, edited.path);
    return;
  }

  const title = titleInput.trim() || derived || 'Captured selection';
  const written = await client.writeNote({
    title,
    folder: category.trim() || undefined,
    content: buildCaptureBody(source),
    relatesTo: relatesTo.trim() ? [relatesTo.trim()] : undefined,
  });
  if (written.action === 'conflict') {
    // Detection can miss (the store's search index lags a fresh write), but the
    // store itself now reports the note exists — offer the same prefer-edit
    // append so the capture is never lost to a duplicate.
    const append = await confirmAppend(
      `A note titled "${title}" already exists in the store. Append to it instead of creating a new one?`,
    );
    if (!append) return;
    const edited = await client.editNote(written.permalink, buildCaptureBody(source));
    await offerOpenNote(`Brainbag: appended to "${title}".`, edited.path);
    return;
  }
  await offerOpenNote(`Brainbag: captured "${source.filePath}" as \`${written.permalink}\`.`, written.path);
}

// -- title prefill -----------------------------------------------------------

/**
 * Markdown captures prefill from the nearest heading; code captures from the
 * innermost symbol at the selection start. Both fall back to the file name.
 */
async function deriveTitle(document: vscode.TextDocument, cursorLine: number): Promise<string | null> {
  if (document.languageId === 'markdown') {
    return nearestHeading(document.getText().split('\n'), cursorLine);
  }
  try {
    const symbols =
      (await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
        'vscode.executeDocumentSymbolProvider',
        document.uri,
      )) ?? [];
    return enclosingSymbolName(symbols, cursorLine) ?? fallbackTitle(document);
  } catch {
    // Symbol providers throw for untitled and unsupported documents; the file
    // name is the designed fallback, not a swallowed failure.
    return fallbackTitle(document);
  }
}

function fallbackTitle(document: vscode.TextDocument): string {
  const base = document.uri.path.split('/').pop() ?? document.uri.path;
  return base.replace(/\.[^.]+$/, '') || base;
}

// -- re-capture detection ----------------------------------------------------

interface ExistingCapture {
  permalink: string
  title: string
}

/**
 * A prior capture of the same file + same lines, found by its reference
 * observation. basic-memory's search index can lag a moment behind a fresh
 * write, so an immediate re-capture may still read as new — the store's
 * prefer-edit convention is the backstop.
 */
async function findExistingCapture(client: McpClient, source: CaptureSource): Promise<ExistingCapture | null> {
  const marker = referenceObservation(source.filePath, source.lineStart, source.lineEnd);
  let hits: SearchHit[];
  try {
    hits = await client.searchNotes(source.filePath, 25);
  } catch (err) {
    // Detection is best-effort: a failed search must not block a valid
    // capture — degrade to a fresh note and leave a breadcrumb in the log.
    console.warn('[brainbag] re-capture detection failed:', err);
    return null;
  }
  const hit = hits.find((candidate) =>
    candidate.observations.some((observation) => normalize(observation) === normalize(marker)),
  );
  return hit ? { permalink: hit.permalink, title: hit.title } : null;
}

function normalize(observation: string): string {
  return observation.trim().replace(/\s+/g, ' ');
}

// -- prefer-edit confirmation -------------------------------------------------

/** The prefer-edit confirmation modal: true when the user chose Append. */
async function confirmAppend(message: string): Promise<boolean> {
  return (await vscode.window.showWarningMessage(message, { modal: true }, 'Append')) === 'Append';
}

// -- success toast + note opening ---------------------------------------------

async function offerOpenNote(message: string, notePath: string): Promise<void> {
  const choice = await vscode.window.showInformationMessage(message, 'Open note');
  if (choice === 'Open note') {
    try {
      await openNotePath(notePath);
    } catch (err) {
      // The capture itself succeeded — an open failure must not read as
      // "capture failed". Name the candidate paths so the note is findable.
      const reason = err instanceof Error ? err.message : String(err);
      console.error('[brainbag] opening the captured note failed:', reason);
      void vscode.window.showErrorMessage(`Brainbag captured the note, but could not open it: ${reason}`);
    }
  }
}

/** Exported for the extension-host smoke runner. */
export async function openNotePath(notePath: string): Promise<void> {
  const document = await vscode.workspace.openTextDocument(resolveNoteUri(notePath));
  await vscode.window.showTextDocument(document);
}

/**
 * The server usually returns an absolute path; a store-relative one is
 * relative to the SERVER's project root (its own basic-memory config), which
 * can differ from brainbag.storePath — the extension cannot point the server
 * elsewhere (the spawn is fixed). Prefer the configured store, fall back to
 * the default one, and fail naming both candidates.
 */
function resolveNoteUri(notePath: string): vscode.Uri {
  if (path.isAbsolute(notePath)) return vscode.Uri.file(notePath);
  const setting = vscode.workspace.getConfiguration('brainbag').get<string>('storePath') ?? DEFAULT_STORE_PATH;
  const roots = [setting, DEFAULT_STORE_PATH]
    .map((value) => {
      try {
        return new StorePaths({ settingValue: value }).resolve();
      } catch {
        return undefined; // an invalid storePath must not hide the note
      }
    })
    .filter((root, index, all): root is string => root !== undefined && all.indexOf(root) === index);
  const candidates = roots.map((root) => path.join(root, notePath));
  const existing = candidates.find((candidate) => {
    try {
      return statSync(candidate).isFile();
    } catch {
      return false;
    }
  });
  if (existing !== undefined) return vscode.Uri.file(existing);
  throw new Error(
    candidates.length > 0
      ? `the note is not at ${candidates.join(' and not at ')} — the MCP server may be writing to a different store than brainbag.storePath`
      : `"${setting}" is not an absolute brainbag.storePath`,
  );
}

// -- error rendering ----------------------------------------------------------

function showCaptureError(err: unknown): void {
  if (err instanceof UvxMissing) {
    void vscode.window.showErrorMessage(`Brainbag capture failed. ${err.message} ${err.hint}`);
    return;
  }
  const message = err instanceof Error ? err.message : String(err);
  void vscode.window.showErrorMessage(`Brainbag capture failed: ${message}`);
}

// -- small helpers -------------------------------------------------------------

/** vscode://file/<absolute path>:<line> — the spec's deep-link form. */
function deepLink(absolutePath: string, line: number): string {
  return vscode.Uri.parse(`vscode://file${absolutePath}:${line}`).toString();
}

/** Local calendar date as YYYY-MM-DD — toISOString would use UTC. */
export function localDateISO(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
