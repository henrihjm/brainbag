"use client";

import Link from "next/link";
import { useState } from "react";
import { ObservationList } from "./ObservationList";
import { RelationList } from "./RelationList";
import { BacklinkPanel } from "./BacklinkPanel";
import { MarkdownEditor } from "./MarkdownEditor";
import { MarkdownText } from "./MarkdownText";
import { DeleteNoteButton } from "./DeleteNoteButton";
import { formatTimestamp } from "@/lib/ui/format";
import type { Entity } from "@/lib/store";

/**
 * Note detail (spec): rendered markdown ⇄ source editor toggle, provenance
 * block, observations grouped by category, navigable relations, backlinks,
 * and confirmed delete. Parse-error notes force source mode.
 */
export function NoteDetail({ entity }: { entity: Entity }) {
  const [current, setCurrent] = useState(entity);
  const [mode, setMode] = useState<"rendered" | "source">(entity.parseError ? "source" : "rendered");

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <p className="font-mono text-[11px] uppercase tracking-widest text-muted">Note</p>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">{current.title}</h1>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMode(mode === "rendered" ? "source" : "rendered")}
              className="inline-flex h-8 items-center rounded-md border border-hairline px-3 text-sm text-foreground transition-colors hover:bg-neutral-50"
            >
              {mode === "rendered" ? "Edit source" : "View rendered"}
            </button>
            <DeleteNoteButton notePath={current.path} title={current.title} />
          </div>
        </div>

        {/* Provenance block — where this memory came from and when it last changed. */}
        <div className="flex flex-col gap-1 rounded-md border border-hairline px-4 py-3">
          <p className="font-mono text-xs text-muted">{current.path}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
            <span>
              type <span className="font-mono text-xs text-foreground">{current.type}</span>
            </span>
            {current.permalink ? (
              <span>
                permalink <span className="font-mono text-xs text-foreground">{current.permalink}</span>
              </span>
            ) : null}
            <span>
              modified <span className="font-mono text-xs text-foreground">{formatTimestamp(current.updatedAt)}</span>
            </span>
          </div>
          {current.tags.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1 font-mono text-[11px] text-muted">
              {current.tags.map((tag) => (
                <Link key={tag} href={`/notes?tag=${encodeURIComponent(tag)}`} className="hover:text-foreground hover:underline underline-offset-4">
                  #{tag}
                </Link>
              ))}
            </div>
          ) : null}
        </div>

        {current.parseError ? (
          <p role="alert" className="text-sm text-foreground">
            This note could not be parsed, so it opens in raw source mode. It is flagged in Health.
          </p>
        ) : null}
      </div>

      {mode === "source" ? (
        <MarkdownEditor
          key={current.path + current.fingerprint?.mtimeMs}
          notePath={current.path}
          initialRaw={current.raw}
          initialFingerprint={current.fingerprint ?? { mtimeMs: 0, size: 0 }}
          parseError={current.parseError}
          onSaved={setCurrent}
          onDiscard={setCurrent}
        />
      ) : (
        <div className="flex flex-col gap-8">
          {current.content.trim() === "" && current.observations.length === 0 ? (
            <p className="text-sm text-muted">This note has no prose content, observations, or relations.</p>
          ) : (
            <>
              {current.content.trim() !== "" ? <MarkdownText text={current.content} /> : null}

              {current.observations.length > 0 ? (
                <div className="flex flex-col gap-3">
                  <p className="font-mono text-[11px] uppercase tracking-widest text-muted">Observations</p>
                  <ObservationList observations={current.observations} />
                </div>
              ) : null}

              <div className="flex flex-col gap-3">
                <p className="font-mono text-[11px] uppercase tracking-widest text-muted">Relations</p>
                <RelationList relations={current.relations} />
              </div>

              <BacklinkPanel backlinks={current.backlinks} />
            </>
          )}
        </div>
      )}
    </div>
  );
}
