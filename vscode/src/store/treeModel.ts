// Pure tree model for the brainbag.store sidebar: no `vscode` import, so the
// whole shape of the tree (Recent + hierarchy, filename filtering, calm
// degraded states) unit-tests in plain node against fixture stores.
import { StorePathError, type NoteFileInfo, type StorePathIssue } from './storePaths';

/** Top-level Recent section size (spec: "Recent (top 10 by modification time)"). */
export const RECENT_LIMIT = 10;

/** An action button rendered under a message node; `command` is registered in commands.ts. */
export interface TreeMessageAction {
  title: string;
  command: string;
  args?: unknown[];
}

export type TreeMessageKind =
  | 'not-configured'
  | 'missing'
  | 'not-readable'
  | 'empty'
  | 'no-match'
  | 'unexpected';

export interface TreeMessage {
  kind: TreeMessageKind;
  message: string;
  actions: TreeMessageAction[];
}

/**
 * Every node the store tree can render. Note nodes appear in two places at
 * once (Recent and the hierarchy) — the `section` field plus the id prefix
 * keep their identities distinct for the view.
 */
export type StoreNode =
  | { kind: 'section'; id: 'recent'; label: string; children: StoreNode[] }
  | { kind: 'folder'; id: string; folder: string; label: string; children: StoreNode[] }
  | {
      kind: 'note';
      id: string;
      label: string;
      note: NoteFileInfo;
      section: 'recent' | 'hierarchy' | 'filtered';
    }
  | { kind: 'message'; id: string; message: TreeMessage }
  | { kind: 'action'; id: string; message: TreeMessage; action: TreeMessageAction };

/** Structural seam over StorePaths so loadStoreModel unit-tests without the class. */
export interface StoreModelPaths {
  resolve(): string;
  listNotes(): Promise<NoteFileInfo[]>;
}

export type StoreLoad =
  | { state: 'ready'; resolvedPath: string; notes: NoteFileInfo[] }
  | { state: 'degraded'; message: TreeMessage };

export interface BuildTreeOptions {
  /** Case-insensitive file-name substring; set = the tree narrows to a flat match list. */
  filter?: string;
  recentLimit?: number;
}

// ---------------------------------------------------------------------------
// Building the tree
// ---------------------------------------------------------------------------

export function buildStoreTree(notes: NoteFileInfo[], options: BuildTreeOptions = {}): StoreNode[] {
  const filter = options.filter?.trim();
  if (filter) {
    const matches = notes
      .filter((note) => matchesFilter(note, filter))
      .sort((a, b) => (a.storeRelativePath < b.storeRelativePath ? -1 : 1));
    if (matches.length === 0) return messageNodes(noMatchState(filter));
    return matches.map((note) => noteNode(note, 'filtered'));
  }
  if (notes.length === 0) return [];

  const sorted = notes
    .slice()
    .sort((a, b) => (a.storeRelativePath < b.storeRelativePath ? -1 : 1));
  const recentLimit = options.recentLimit ?? RECENT_LIMIT;
  const recent = sorted
    .slice()
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(0, Math.max(0, recentLimit));

  return [
    { kind: 'section', id: 'recent', label: 'Recent', children: recent.map((note) => noteNode(note, 'recent')) },
    ...buildHierarchy(sorted),
  ];
}

/**
 * Resolves + indexes the store through StorePaths and folds every failure —
 * misconfigured path, missing directory, unreadable permissions, empty
 * store, or an unexpected error — into a calm message descriptor.
 * Filtering is a view concern, applied by buildStoreTree.
 */
export async function loadStoreModel(paths: StoreModelPaths): Promise<StoreLoad> {
  let resolvedPath: string;
  try {
    resolvedPath = paths.resolve();
  } catch (err) {
    if (err instanceof StorePathError) {
      return { state: 'degraded', message: calmStateForIssue('not-configured', err.message) };
    }
    throw err;
  }
  let notes: NoteFileInfo[];
  try {
    notes = await paths.listNotes();
  } catch (err) {
    if (err instanceof StorePathError) {
      return { state: 'degraded', message: calmStateForIssue(kindForIssue(err.kind), err.message) };
    }
    return {
      state: 'degraded',
      message: calmStateForIssue('unexpected', `Could not read the store: ${errorMessage(err)}`),
    };
  }
  if (notes.length === 0) return { state: 'degraded', message: emptyStoreState(resolvedPath) };
  return { state: 'ready', resolvedPath, notes };
}

// ---------------------------------------------------------------------------
// Calm degraded states — message + action descriptors, never error modals
// ---------------------------------------------------------------------------

export function calmStateForIssue(kind: TreeMessageKind, message: string): TreeMessage {
  switch (kind) {
    case 'not-configured':
      return {
        kind,
        message,
        actions: [openSettingsAction()],
      };
    case 'missing':
      return {
        kind,
        message,
        actions: [openSettingsAction(), retryAction()],
      };
    case 'not-readable':
      return {
        kind,
        message,
        actions: [retryAction()],
      };
    default:
      return {
        kind,
        message,
        actions: [retryAction()],
      };
  }
}

export function emptyStoreState(storePath: string): TreeMessage {
  return {
    kind: 'empty',
    message: `The store at ${storePath} is empty — capture a selection or drop Markdown files in to get started.`,
    actions: [
      { title: 'Capture Selection as Note', command: 'brainbag.captureSelection' },
      { title: 'Open Store Folder', command: 'brainbag.openStoreFolder', args: [storePath] },
    ],
  };
}

export function noMatchState(filter: string): TreeMessage {
  return {
    kind: 'no-match',
    message: `No notes match “${filter}”.`,
    actions: [
      { title: 'Clear Filter', command: 'brainbag.filterStore', args: [{ clear: true }] },
      { title: 'Search Notes', command: 'brainbag.searchStore' },
    ],
  };
}

/** A degraded state renders as one message row followed by one row per action. */
export function messageNodes(message: TreeMessage): StoreNode[] {
  return [
    { kind: 'message', id: `message:${message.kind}`, message },
    ...message.actions.map((action) => actionNode(message, action)),
  ];
}

function actionNode(message: TreeMessage, action: TreeMessageAction): StoreNode {
  return {
    kind: 'action',
    id: `action:${message.kind}:${action.command}`,
    message,
    action,
  };
}

function kindForIssue(issue: StorePathIssue): TreeMessageKind {
  if (issue === 'NOT_ABSOLUTE') return 'not-configured';
  if (issue === 'MISSING') return 'missing';
  return 'not-readable';
}

function openSettingsAction(): TreeMessageAction {
  return { title: 'Open Store Settings', command: 'brainbag.openStoreSettings', args: ['brainbag.storePath'] };
}

function retryAction(): TreeMessageAction {
  return { title: 'Retry', command: 'brainbag.refreshStore' };
}

// ---------------------------------------------------------------------------
// Filtering + pure formatting helpers
// ---------------------------------------------------------------------------

export function matchesFilter(note: NoteFileInfo, filter: string): boolean {
  const needle = filter.trim().toLowerCase();
  if (!needle) return true;
  return note.fileName.toLowerCase().includes(needle);
}

/** "just now" → "Xm/Xh/Xd ago" → ISO date; pinned by tests, rendered in the view. */
export function formatRelativeAge(mtimeMs: number, nowMs: number): string {
  const diff = Math.max(0, nowMs - mtimeMs);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return 'just now';
  if (diff < hour) return `${Math.floor(diff / minute)}m ago`;
  if (diff < day) return `${Math.floor(diff / hour)}h ago`;
  if (diff < 7 * day) return `${Math.floor(diff / day)}d ago`;
  return new Date(mtimeMs).toISOString().slice(0, 10);
}

function noteNode(note: NoteFileInfo, section: 'recent' | 'hierarchy' | 'filtered'): StoreNode {
  return {
    kind: 'note',
    id: `${section}:${note.storeRelativePath}`,
    label: note.fileName,
    note,
    section,
  };
}

function buildHierarchy(notes: NoteFileInfo[]): StoreNode[] {
  const root: FolderDraft = { folders: new Map(), notes: [] };
  for (const note of notes) {
    const segments = note.folder ? note.folder.split('/') : [];
    let draft = root;
    for (const segment of segments) {
      let child = draft.folders.get(segment);
      if (!child) {
        child = { folders: new Map(), notes: [] };
        draft.folders.set(segment, child);
      }
      draft = child;
    }
    draft.notes.push(note);
  }
  return renderDraft(root, '');
}

interface FolderDraft {
  folders: Map<string, FolderDraft>;
  notes: NoteFileInfo[];
}

function renderDraft(draft: FolderDraft, prefix: string): StoreNode[] {
  const folderNodes: StoreNode[] = [...draft.folders.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([segment, child]) => {
      const folder = prefix ? `${prefix}/${segment}` : segment;
      return {
        kind: 'folder' as const,
        id: `folder:${folder}`,
        folder,
        label: segment,
        children: renderDraft(child, folder),
      };
    });
  const noteNodes = draft.notes
    .slice()
    .sort((a, b) => (a.storeRelativePath < b.storeRelativePath ? -1 : 1))
    .map((note) => noteNode(note, 'hierarchy'));
  return [...folderNodes, ...noteNodes];
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
