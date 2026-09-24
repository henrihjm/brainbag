// Read-only note view: frontmatter, backlinks, and the plain-Markdown body.
"use client";

import { formatDateTime } from "../lib/format";
import type { NoteDetail as NoteDetailData } from "../lib/types";

interface NoteDetailProps {
  note: NoteDetailData;
  onEdit: () => void;
  onClose: () => void;
  onOpenNote: (path: string) => void;
}

export function NoteDetail({ note, onEdit, onClose, onOpenNote }: NoteDetailProps) {
  const frontmatterEntries = Object.entries(note.frontmatter);

  return (
    <article>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{note.title}</h2>
          <p className="mt-1 text-sm text-neutral-500">
            {note.path} · modified {formatDateTime(note.mtime)}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={onEdit}
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-50"
          >
            Edit
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-3 py-1.5 text-sm text-neutral-500 hover:bg-neutral-50"
          >
            Close
          </button>
        </div>
      </div>

      {note.tags.length > 0 && (
        <ul aria-label="Tags" className="mt-3 flex flex-wrap gap-2">
          {note.tags.map((tag) => (
            <li
              key={tag}
              className="rounded-full border border-neutral-200 px-2.5 py-0.5 text-xs text-neutral-600"
            >
              {tag}
            </li>
          ))}
        </ul>
      )}

      {frontmatterEntries.length > 0 && (
        <section aria-labelledby="frontmatter-heading" className="mt-6">
          <h3 id="frontmatter-heading" className="text-sm font-semibold text-neutral-700">
            Frontmatter
          </h3>
          <dl className="mt-2 divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
            {frontmatterEntries.map(([key, value]) => (
              <div key={key} className="flex gap-4 px-3 py-2">
                <dt className="w-32 shrink-0 font-mono text-xs text-neutral-500">{key}</dt>
                <dd className="font-mono text-xs break-all text-neutral-900">
                  {Array.isArray(value) ? value.join(", ") : String(value)}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <section aria-labelledby="body-heading" className="mt-6">
        <h3 id="body-heading" className="text-sm font-semibold text-neutral-700">
          Body
        </h3>
        <pre className="mt-2 overflow-x-auto rounded-lg border border-neutral-200 p-4 font-mono text-sm whitespace-pre-wrap">
          {note.body}
        </pre>
      </section>

      <section aria-labelledby="backlinks-heading" className="mt-6">
        <h3 id="backlinks-heading" className="text-sm font-semibold text-neutral-700">
          Backlinks ({note.backlinks.length})
        </h3>
        {note.backlinks.length === 0 ? (
          <p className="mt-2 text-sm text-neutral-500">Nothing links here yet.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm">
            {note.backlinks.map((path) => (
              <li key={path}>
                <button
                  type="button"
                  onClick={() => onOpenNote(path)}
                  className="text-neutral-900 underline underline-offset-2 hover:bg-neutral-50"
                >
                  {path}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </article>
  );
}
