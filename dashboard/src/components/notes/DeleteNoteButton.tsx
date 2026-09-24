"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError, deleteNote } from "@/lib/client/api";

/**
 * Confirmed delete (spec: "Delete = delete the file, confirmed, with git
 * history named as the recovery path"). No trash system — the confirm dialog
 * says where recovery lives.
 */
export function DeleteNoteButton({ notePath, title }: { notePath: string; title: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="inline-flex h-8 items-center rounded-md border border-hairline px-3 text-sm text-muted transition-colors hover:border-foreground hover:text-foreground"
      >
        Delete
      </button>
    );
  }

  const confirmDelete = async () => {
    setDeleting(true);
    setError(null);
    try {
      await deleteNote(notePath);
      router.push("/notes");
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Deleting failed — try again.");
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-md border border-hairline px-4 py-3" role="alertdialog" aria-label={`Delete ${title}`}>
      <p className="text-sm leading-6 text-foreground">
        Delete <span className="font-medium">“{title}”</span>? This permanently removes the Markdown file.
      </p>
      <p className="text-sm text-muted">
        The store is a git-syncable notes folder — git history is the recovery path. Relations pointing at this
        note will surface as dangling links in Health, never silently edited.
      </p>
      {error ? <p className="text-sm text-foreground">{error}</p> : null}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => void confirmDelete()}
          disabled={deleting}
          className="inline-flex h-8 items-center rounded-md bg-foreground px-3 text-sm font-medium text-background transition-opacity hover:opacity-80 disabled:opacity-50"
        >
          {deleting ? "Deleting…" : "Delete note"}
        </button>
        <button
          type="button"
          onClick={() => setConfirming(false)}
          className="text-sm text-muted underline underline-offset-4 hover:text-foreground"
        >
          Keep note
        </button>
      </div>
    </div>
  );
}
