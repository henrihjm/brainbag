"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createEntity, ApiError } from "@/lib/client/api";
import { parseObservationLines } from "@/lib/client/parse-observations";
import { noteHref } from "@/lib/note-path";

/**
 * Create-note flow (spec: title, type, folder, tags, initial observations).
 * Lands a real Markdown file via POST /api/entities, then opens it.
 */
export function NewNoteDialog({
  openInitially = false,
  folders,
}: {
  openInitially?: boolean;
  folders: string[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(openInitially);
  const [title, setTitle] = useState("");
  const [type, setType] = useState("note");
  const [folder, setFolder] = useState("");
  const [tags, setTags] = useState("");
  const [observationsText, setObservationsText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-9 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background transition-opacity hover:opacity-80"
      >
        New note
      </button>
    );
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const { observations, errors } = parseObservationLines(observationsText);
    if (title.trim() === "") {
      setError("Title is required.");
      return;
    }
    if (errors.length > 0) {
      setError(errors.join(" "));
      return;
    }
    setSaving(true);
    try {
      const { path } = await createEntity({
        title: title.trim(),
        type: type.trim() || "note",
        tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
        content: "",
        observations,
        relations: [],
        folder: folder.trim(),
      });
      setOpen(false);
      router.push(noteHref(path));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Creating the note failed — try again.");
      setSaving(false);
    }
  };

  const inputClass =
    "h-9 w-full rounded-md border border-hairline bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-foreground";

  return (
    <form onSubmit={submit} className="flex w-full flex-col gap-4 rounded-md border border-hairline p-5" aria-label="New note">
      <p className="font-mono text-[11px] uppercase tracking-widest text-muted">New note</p>

      <label className="flex flex-col gap-1 text-sm">
        <span className="text-foreground">Title</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} placeholder="Authentication notes" autoFocus />
      </label>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-foreground">Type</span>
          <input value={type} onChange={(e) => setType(e.target.value)} className={inputClass} placeholder="note" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-foreground">Folder</span>
          <input
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
            className={inputClass}
            list="new-note-folders"
            placeholder="projects"
          />
          <datalist id="new-note-folders">
            {folders.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </label>
      </div>

      <label className="flex flex-col gap-1 text-sm">
        <span className="text-foreground">Tags <span className="text-muted">(comma-separated)</span></span>
        <input value={tags} onChange={(e) => setTags(e.target.value)} className={inputClass} placeholder="security, auth" />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="text-foreground">Initial observations <span className="text-muted">(one per line)</span></span>
        <textarea
          value={observationsText}
          onChange={(e) => setObservationsText(e.target.value)}
          rows={3}
          className="rounded-md border border-hairline bg-background px-3 py-2 font-mono text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-foreground"
          placeholder={"- [decision] File-first integration #architecture\n- [preference] White minimal UI #design"}
        />
      </label>

      {error ? (
        <p role="alert" className="text-sm text-foreground">
          {error}
        </p>
      ) : null}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex h-9 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background transition-opacity hover:opacity-80 disabled:opacity-50"
        >
          {saving ? "Creating…" : "Create note"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-sm text-muted underline underline-offset-4 hover:text-foreground"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
