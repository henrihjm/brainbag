// Capture surface: title + one-liner + optional tags/category, straight to
// POST /api/notes, then a confirmation with a link into the new note.
"use client";

import { useState, type FormEvent } from "react";
import { errorMessage } from "../lib/api";
import { parseTagList } from "../lib/format";
import type { CaptureInput, NoteDetail } from "../lib/types";

interface CaptureBoxProps {
  capture: (input: CaptureInput) => Promise<NoteDetail>;
  onOpenNote: (path: string) => void;
}

export function CaptureBox({ capture, onOpenNote }: CaptureBoxProps) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tags, setTags] = useState("");
  const [category, setCategory] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [captured, setCaptured] = useState<NoteDetail | null>(null);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle || saving) return;
    setSaving(true);
    setError(null);
    capture({
      title: trimmedTitle,
      body: body.trim(),
      tags: parseTagList(tags),
      category: category.trim() || undefined,
    })
      .then((note) => {
        setCaptured(note);
        setTitle("");
        setBody("");
        setTags("");
        setCategory("");
      })
      .catch((cause: unknown) => setError(errorMessage(cause)))
      .finally(() => setSaving(false));
  };

  if (captured) {
    return (
      <div
        role="status"
        aria-label="Capture confirmation"
        className="max-w-xl rounded-xl border border-neutral-200 p-6"
      >
        <h2 className="text-lg font-semibold tracking-tight">Captured.</h2>
        <p className="mt-1 text-sm text-neutral-500">
          “{captured.title}” was written to{" "}
          <span className="font-mono text-xs">{captured.path}</span>.
        </p>
        <div className="mt-4 flex gap-3">
          <button
            type="button"
            onClick={() => onOpenNote(captured.path)}
            className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white"
          >
            Open note
          </button>
          <button
            type="button"
            onClick={() => setCaptured(null)}
            className="rounded-md border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-50"
          >
            Capture another
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} aria-label="Capture a note" className="max-w-xl space-y-4">
      <div>
        <label htmlFor="capture-title" className="block text-sm font-medium">
          Title
        </label>
        <input
          id="capture-title"
          type="text"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          required
          className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
        />
      </div>
      <div>
        <label htmlFor="capture-body" className="block text-sm font-medium">
          Thought <span className="font-normal text-neutral-400">(one line is enough)</span>
        </label>
        <textarea
          id="capture-body"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          rows={3}
          className="mt-1 w-full resize-y rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
        />
      </div>
      <div>
        <label htmlFor="capture-tags" className="block text-sm font-medium">
          Tags <span className="font-normal text-neutral-400">(comma-separated)</span>
        </label>
        <input
          id="capture-tags"
          type="text"
          value={tags}
          onChange={(event) => setTags(event.target.value)}
          className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
        />
      </div>
      <div>
        <label htmlFor="capture-category" className="block text-sm font-medium">
          Category <span className="font-normal text-neutral-400">(e.g. decision)</span>
        </label>
        <input
          id="capture-category"
          type="text"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
        />
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-neutral-900">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={saving || title.trim().length === 0}
        className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        {saving ? "Capturing…" : "Capture"}
      </button>
    </form>
  );
}
