"use client";

import { useState } from "react";
import type { SyncStatus } from "@/lib/store";

/**
 * State-model: "Sync stale" — a quiet status line, never an error. When the
 * basic-memory CLI is unreachable the suggested sync command is copyable
 * (spec: copy the suggested command; index staleness is a status, not an error).
 */
export function SyncStatusBadge({ sync }: { sync: SyncStatus }) {
  const [copied, setCopied] = useState(false);

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText("basic-memory sync");
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex items-center gap-2 text-sm text-muted">
      <span aria-hidden className="inline-block h-1.5 w-1.5 rounded-full bg-neutral-300" />
      {sync.available ? (
        <span>basic-memory sync: reachable</span>
      ) : (
        <>
          <span>basic-memory sync: not reachable — MCP clients may lag until a sync runs</span>
          <button
            type="button"
            onClick={copyCommand}
            className="font-mono text-[11px] uppercase tracking-widest text-foreground underline underline-offset-4 hover:opacity-70"
          >
            {copied ? "Copied" : "Copy sync command"}
          </button>
        </>
      )}
    </div>
  );
}
