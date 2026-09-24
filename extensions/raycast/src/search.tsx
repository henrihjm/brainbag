// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { Action, ActionPanel, Icon, List } from "@raycast/api";
import { useEffect, useRef, useState } from "react";
import { BmNotFoundDetail } from "./components/BmNotFoundDetail";
import { BmNotFoundError, resolveBm } from "./core/resolve";
import { searchNotes } from "./core/search";
import type { SearchNoteHit } from "./core/search";
import { getExtensionPreferences } from "./preferences";

const SEARCH_DEBOUNCE_MS = 250;

type ResolveState =
  | { status: "resolving" }
  | { status: "ready" }
  | { status: "error"; error: BmNotFoundError };

export default function SearchCommand() {
  const { bmPath } = getExtensionPreferences();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchNoteHit[]>([]);
  const [failure, setFailure] = useState<string>();
  const [isLoading, setLoading] = useState(false);
  const [resolveState, setResolveState] = useState<ResolveState>({
    status: "resolving",
  });
  const [resolveNonce, setResolveNonce] = useState(0);
  const latestRun = useRef(0);

  useEffect(() => {
    let cancelled = false;
    setResolveState({ status: "resolving" });
    resolveBm(bmPath)
      .then(() => {
        if (!cancelled) setResolveState({ status: "ready" });
      })
      .catch((err: unknown) => {
        if (!cancelled && err instanceof BmNotFoundError)
          setResolveState({ status: "error", error: err });
      });
    return () => {
      cancelled = true;
    };
  }, [bmPath, resolveNonce]);

  // Debounced per-keystroke search; a runId guard drops results from stale runs.
  useEffect(() => {
    if (resolveState.status !== "ready") return;
    const q = query.trim();
    const runId = ++latestRun.current;
    if (!q) {
      setHits([]);
      setFailure(undefined);
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const bm = await resolveBm(bmPath);
          const found = await searchNotes(bm, q);
          if (latestRun.current !== runId) return;
          setHits(found);
          setFailure(undefined);
        } catch (err) {
          if (latestRun.current !== runId) return;
          setHits([]);
          setFailure(err instanceof Error ? err.message : String(err));
        } finally {
          if (latestRun.current === runId) setLoading(false);
        }
      })();
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, bmPath, resolveState.status]);

  if (resolveState.status === "error") {
    return (
      <BmNotFoundDetail
        error={resolveState.error}
        onRetry={() => setResolveNonce((n) => n + 1)}
      />
    );
  }

  const emptyView = failure ? (
    <List.EmptyView
      icon={Icon.ExclamationMark}
      title="Search failed"
      description={failure}
    />
  ) : (
    <List.EmptyView
      icon={Icon.MagnifyingGlass}
      title={query.trim() ? "No notes match" : "Type to search your notes"}
      description={
        query.trim()
          ? "Refine the query, or switch to Capture Note to file this thought."
          : undefined
      }
    />
  );

  return (
    <List
      isLoading={isLoading || resolveState.status === "resolving"}
      onSearchTextChange={setQuery}
      searchBarPlaceholder="Search notes…"
    >
      {hits.length > 0
        ? hits.map((hit) => (
            <List.Item
              key={hit.permalink}
              icon={Icon.Document}
              title={hit.title}
              subtitle={hit.matched_chunk ?? hit.permalink}
              quickLook={{ path: hit.file_path }}
              actions={
                <ActionPanel>
                  <Action.Open title="Open Note" target={hit.file_path} />
                </ActionPanel>
              }
            />
          ))
        : emptyView}
    </List>
  );
}
