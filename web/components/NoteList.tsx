// Browse surface: the note list. Arrow keys move the active row, Enter (or a
// click) opens it — a keyboard-only pass must reach every note.
"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { formatDateTime } from "../lib/format";
import type { NoteSummary } from "../lib/types";

interface NoteListProps {
  notes: NoteSummary[];
  selectedPath?: string | null;
  onOpen: (path: string) => void;
}

export function NoteList({ notes, selectedPath = null, onOpen }: NoteListProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  if (notes.length === 0) {
    return (
      <p className="text-sm text-neutral-500">
        No notes yet — capture your first thought from the Capture tab.
      </p>
    );
  }

  const moveActive = (next: number) => {
    const clamped = Math.min(Math.max(next, 0), notes.length - 1);
    setActiveIndex(clamped);
    itemRefs.current[clamped]?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveActive(activeIndex + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveActive(activeIndex - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      moveActive(0);
    } else if (event.key === "End") {
      event.preventDefault();
      moveActive(notes.length - 1);
    }
  };

  return (
    <ul
      aria-label="Notes"
      onKeyDown={handleKeyDown}
      className="divide-y divide-neutral-100 rounded-xl border border-neutral-200"
    >
      {notes.map((note, index) => {
        const isActive = index === activeIndex;
        const isSelected = note.path === selectedPath;
        return (
          <li key={note.path}>
            <button
              type="button"
              ref={(node) => {
                itemRefs.current[index] = node;
              }}
              tabIndex={isActive ? 0 : -1}
              onFocus={() => setActiveIndex(index)}
              onClick={() => {
                setActiveIndex(index);
                onOpen(note.path);
              }}
              aria-current={isSelected ? "true" : undefined}
              className={`block w-full px-4 py-3 text-left ${
                isSelected ? "bg-neutral-100" : "hover:bg-neutral-50"
              }`}
            >
              <span className="block font-medium">{note.title}</span>
              <span className="mt-0.5 block truncate text-sm text-neutral-500">
                {note.snippet}
              </span>
              <span className="mt-1 block text-xs text-neutral-500">
                {note.path} · modified {formatDateTime(note.mtime)}
                {note.tags.length > 0 && ` · ${note.tags.join(", ")}`}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
