"use client";

import { useState } from "react";
import { ApiError } from "@/lib/client/api";
import type { Entity, Fingerprint } from "@/lib/store";

type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved" }
  | { kind: "conflict" }
  | { kind: "error"; message: string };

/**
 * Raw source editor (spec: "raw Markdown edit with save"). Saves go through
 * PATCH writeRaw with the read-time fingerprint — a 409 (external change)
 * renders the conflict banner with both recoveries and never overwrites
 * silently. "Reload their version" and "Discard my edit" both re-read the
 * file from disk; the local edits are discarded only by explicit choice.
 */
export function MarkdownEditor({
  notePath,
  initialRaw,
  initialFingerprint,
  parseError,
  onSaved,
  onDiscard,
}: {
  notePath: string;
  initialRaw: string;
  initialFingerprint: Fingerprint;
  parseError?: string;
  onSaved: (entity: Entity) => void;
  onDiscard: (entity: Entity) => void;
}) {
  const [raw, setRaw] = useState(initialRaw);
  const [fingerprint, setFingerprint] = useState(initialFingerprint);
  const [saveState, setSaveState] = useState<SaveState>({ kind: "idle" });

  const reloadFromStore = async (nextState: SaveState) => {
    try {
      const response = await fetch(`/api/notes/${notePath.split("/").map(encodeURIComponent).join("/")}`);
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { message?: string } | null;
        setSaveState({ kind: "error", message: body?.message ?? `Reloading the note failed (status ${response.status}).` });
        return;
      }
      const { entity } = (await response.json()) as { entity: Entity };
      setRaw(entity.raw);
      if (entity.fingerprint) setFingerprint(entity.fingerprint);
      setSaveState(nextState);
      onDiscard(entity);
    } catch {
      setSaveState({ kind: "error", message: "Reloading the note failed — the server may be down." });
    }
  };

  const save = async () => {
    setSaveState({ kind: "saving" });
    try {
      const response = await fetch(`/api/notes/${notePath.split("/").map(encodeURIComponent).join("/")}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ raw, ifUnchangedSince: fingerprint }),
      });
      if (response.ok) {
        const { entity } = (await response.json()) as { entity: Entity };
        if (entity.fingerprint) setFingerprint(entity.fingerprint);
        setSaveState({ kind: "saved" });
        onSaved(entity);
        return;
      }
      const body = (await response.json().catch(() => null)) as { message?: string } | null;
      if (response.status === 409) {
        setSaveState({ kind: "conflict" });
      } else {
        setSaveState({ kind: "error", message: body?.message ?? `Saving failed (status ${response.status}). Your edit is still here.` });
      }
    } catch (e) {
      setSaveState({
        kind: "error",
        message: e instanceof ApiError ? e.message : "Saving failed — the server may be down. Your edit is still here.",
      });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {parseError ? (
        <p role="alert" className="rounded-md border border-hairline px-4 py-3 text-sm text-foreground">
          This note could not be parsed ({parseError}). Fix the raw source below and save to repair it.
        </p>
      ) : null}

      {saveState.kind === "conflict" ? (
        <div role="alert" className="flex flex-col gap-3 rounded-md border border-hairline bg-neutral-50 px-4 py-3">
          <p className="text-sm leading-6 text-foreground">
            This note changed on disk since you opened it — likely basic-memory or another client. Your edit was{" "}
            <span className="font-medium">not overwritten</span>.
          </p>
          <p className="font-mono text-[11px] uppercase tracking-widest text-muted">conflict · not overwritten</p>
          <p className="text-sm text-muted">
            Reload to see their version, or discard your edit. Either way your in-editor changes are dropped.
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void reloadFromStore({ kind: "idle" })}
              className="inline-flex h-8 items-center rounded-md bg-foreground px-3 text-sm font-medium text-background transition-opacity hover:opacity-80"
            >
              Reload their version
            </button>
            <button
              type="button"
              onClick={() => void reloadFromStore({ kind: "idle" })}
              className="text-sm text-muted underline underline-offset-4 hover:text-foreground"
            >
              Discard my edit
            </button>
          </div>
        </div>
      ) : null}

      {saveState.kind === "error" ? (
        <p role="alert" className="rounded-md border border-hairline px-4 py-3 text-sm text-foreground">
          {saveState.message}
        </p>
      ) : null}

      <textarea
        value={raw}
        onChange={(e) => setRaw(e.target.value)}
        rows={20}
        spellCheck={false}
        aria-label="Note source"
        className="w-full rounded-md border border-hairline bg-background px-4 py-3 font-mono text-xs leading-5 text-foreground focus:outline-none focus:ring-1 focus:ring-foreground"
      />

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => void save()}
          disabled={saveState.kind === "saving"}
          className="inline-flex h-9 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background transition-opacity hover:opacity-80 disabled:opacity-50"
        >
          {saveState.kind === "saving" ? "Saving…" : "Save"}
        </button>
        {saveState.kind === "saved" ? <span className="text-sm text-muted">Saved to disk.</span> : null}
      </div>
    </div>
  );
}
