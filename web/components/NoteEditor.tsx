// Plain-text Markdown editor with the spec's concurrent-writer states:
// clean → editing → saved, plus the two honest states when another writer
// (an MCP client, Obsidian, git sync) touched the file:
// - conflict (PUT returned 409): side-by-side draft vs. what is on disk now,
//   nothing overwritten; re-apply the draft onto the latest, or discard.
// - external change (window focus probe found a different baseHash): badge
//   with "load fresh" or "keep my draft".
"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ConflictError, errorMessage } from "../lib/api";
import type { NoteDetail as NoteDetailData, SaveInput } from "../lib/types";

export type EditorStatus =
  | { kind: "clean" }
  | { kind: "saved" }
  | { kind: "conflict"; onDisk: NoteDetailData }
  | { kind: "external-change"; fresh: NoteDetailData };

interface NoteEditorProps {
  note: NoteDetailData;
  /** Wired to PUT /api/notes/{path} by the parent. */
  save: (path: string, input: SaveInput, baseHash: string) => Promise<NoteDetailData>;
  /** Refetch the note (external-change probe, discard). */
  reload: () => Promise<NoteDetailData>;
  onSaved: (note: NoteDetailData) => void;
  onDirtyChange: (dirty: boolean) => void;
  onClose: () => void;
}

export function NoteEditor({
  note,
  save,
  reload,
  onSaved,
  onDirtyChange,
  onClose,
}: NoteEditorProps) {
  const [draft, setDraft] = useState(note.body);
  const [baseline, setBaseline] = useState(note.baseHash);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<EditorStatus>({ kind: "clean" });
  const [error, setError] = useState<string | null>(null);

  // Refs mirror draft/baseline/saving for the focus probe, which must not
  // re-subscribe (and thus reset) on every keystroke. Mirroring happens in an
  // effect — ref writes are not allowed during render.
  const draftRef = useRef(draft);
  const baselineRef = useRef(baseline);
  const savingRef = useRef(false);
  useEffect(() => {
    draftRef.current = draft;
    baselineRef.current = baseline;
    savingRef.current = saving;
  }, [draft, baseline, saving]);

  const dirty = draft !== note.body;
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  // Warn before closing the tab with unsaved work; internal navigation warns
  // via AppShell (dirty prop).
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const performSave = useCallback(
    async (baseHash: string) => {
      setSaving(true);
      setError(null);
      try {
        const saved = await save(note.path, { body: draftRef.current }, baseHash);
        onSaved(saved);
        setDraft(saved.body);
        setBaseline(saved.baseHash);
        setStatus({ kind: "saved" });
      } catch (cause) {
        if (cause instanceof ConflictError) {
          setStatus({ kind: "conflict", onDisk: cause.onDisk });
        } else {
          setError(errorMessage(cause));
        }
      } finally {
        setSaving(false);
      }
    },
    [note.path, save, onSaved],
  );

  const discardToDisk = useCallback(async () => {
    setError(null);
    try {
      const fresh = await reload();
      setDraft(fresh.body);
      setBaseline(fresh.baseHash);
      setStatus({ kind: "clean" });
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, [reload]);

  const adoptFresh = useCallback((fresh: NoteDetailData) => {
    setDraft(fresh.body);
    setBaseline(fresh.baseHash);
    setStatus({ kind: "clean" });
  }, []);

  // External-change probe on window focus: compare the on-disk hash against
  // our baseline. A background probe failing while the server is briefly
  // unreachable is deliberately quiet — saving still surfaces errors loudly.
  useEffect(() => {
    const check = () => {
      if (savingRef.current) return;
      reload()
        .then((fresh) => {
          if (fresh.baseHash === baselineRef.current) return;
          if (fresh.body === draftRef.current) {
            // Same content, different hash (e.g. mtime-only change): adopt it.
            setBaseline(fresh.baseHash);
            setStatus({ kind: "clean" });
          } else {
            setStatus({ kind: "external-change", fresh });
          }
        })
        .catch(() => undefined);
    };
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, [reload]);

  const inConflict = status.kind === "conflict";

  return (
    <section aria-label="Note editor">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{note.title}</h2>
          <p className="mt-1 text-sm text-neutral-500">{note.path}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 rounded-md px-3 py-1.5 text-sm text-neutral-500 hover:bg-neutral-50"
        >
          Close editor
        </button>
      </div>

      <StatusArea status={status} error={error} onAdoptFresh={adoptFresh} onKeepDraft={() => setStatus({ kind: "clean" })} />

      {inConflict ? (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-neutral-900 p-3">
            <h3 className="text-sm font-semibold">Your draft</h3>
            <textarea
              aria-label="Your draft"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              rows={16}
              className="mt-2 w-full resize-y rounded-md border border-neutral-300 p-3 font-mono text-sm outline-none focus:border-neutral-900"
            />
          </div>
          <div className="rounded-lg border border-neutral-200 p-3 bg-neutral-50">
            <h3 className="text-sm font-semibold">On disk</h3>
            <pre className="mt-2 overflow-x-auto rounded-md border border-neutral-200 bg-white p-3 font-mono text-sm whitespace-pre-wrap">
              {status.onDisk.body}
            </pre>
          </div>
        </div>
      ) : (
        <textarea
          aria-label="Note body"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={16}
          className="mt-4 w-full resize-y rounded-lg border border-neutral-200 p-4 font-mono text-sm outline-none focus:border-neutral-900"
        />
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {inConflict ? (
          <>
            <button
              type="button"
              disabled={saving}
              onClick={() => performSave(status.onDisk.baseHash)}
              className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              Save draft onto latest
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={discardToDisk}
              className="rounded-md border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-50"
            >
              Discard my draft
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={!dirty || saving}
              onClick={() => performSave(baseline)}
              className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save"}
            </button>
            {dirty && (
              <button
                type="button"
                onClick={discardToDisk}
                className="rounded-md px-3 py-2 text-sm text-neutral-500 hover:bg-neutral-50"
              >
                Discard changes
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function StatusArea({
  status,
  error,
  onAdoptFresh,
  onKeepDraft,
}: {
  status: EditorStatus;
  error: string | null;
  onAdoptFresh: (fresh: NoteDetailData) => void;
  onKeepDraft: () => void;
}) {
  if (error) {
    return (
      <p role="alert" className="mt-3 text-sm text-neutral-900 font-medium">
        {error}
      </p>
    );
  }

  if (status.kind === "external-change") {
    return (
      <div
        role="status"
        className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-neutral-900 px-3 py-2 text-sm"
      >
        <span className="font-medium">Changed outside</span>
        <span className="text-neutral-500">
          Another writer saved this note while you were editing.
        </span>
        <button
          type="button"
          onClick={() => onAdoptFresh(status.fresh)}
          className="rounded-md border border-neutral-300 px-2.5 py-1 hover:bg-neutral-50"
        >
          Load fresh
        </button>
        <button
          type="button"
          onClick={onKeepDraft}
          className="rounded-md px-2.5 py-1 text-neutral-500 hover:bg-neutral-50"
        >
          Keep my draft
        </button>
      </div>
    );
  }

  const message: ReactNode | null =
    status.kind === "saved"
      ? "Saved."
      : status.kind === "conflict"
        ? "The note changed on disk — nothing was overwritten."
        : null;
  if (message === null) return null;
  return (
    <p role="status" className="mt-3 text-sm text-neutral-500">
      {message}
    </p>
  );
}
