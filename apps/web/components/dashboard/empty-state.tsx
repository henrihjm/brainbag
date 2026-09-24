"use client";

interface EmptyStateProps {
  onLoadDemoData: () => void;
  /** Opens the hidden file picker — the dashboard owns the input element. */
  onImportPick: () => void;
  pending?: boolean;
}

/**
 * First-run state: names why the page is blank and offers both recovery
 * paths — demo data to explore, or a real export import.
 */
export function EmptyState({
  onLoadDemoData,
  onImportPick,
  pending = false,
}: EmptyStateProps) {
  return (
    <div role="status" className="max-w-md">
      <h2 className="font-medium">No sources connected yet</h2>
      <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
        brainbag shows where your learning concentrates once events exist.
        Load demo data to explore, or import a conversation export from an AI
        tool you already use.
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={onLoadDemoData}
          disabled={pending}
          className="rounded-full bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700 disabled:opacity-50 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
        >
          Load demo data
        </button>
        <button
          type="button"
          onClick={onImportPick}
          disabled={pending}
          className="rounded-full border border-neutral-300 px-4 py-2 text-sm font-medium transition-colors hover:border-neutral-500 disabled:opacity-50 dark:border-neutral-700 dark:hover:border-neutral-500"
        >
          Import export file
        </button>
      </div>
    </div>
  );
}
