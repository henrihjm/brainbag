// Client-side orchestrator: owns the session gate and per-surface data
// loading, and hands everything down as props. The surface components stay
// presentational — every fetch happens here, every render here is from props.
"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage, isApiError } from "../lib/api";
import type {
  GraphData,
  HealthFinding,
  NoteDetail as NoteDetailData,
  NoteSummary,
  TimelineNote,
} from "../lib/types";
import { AppShell, type SurfaceId } from "./AppShell";
import { CaptureBox } from "./CaptureBox";
import { GraphCanvas } from "./GraphCanvas";
import { HealthPanel } from "./HealthPanel";
import { NoteDetail } from "./NoteDetail";
import { NoteEditor } from "./NoteEditor";
import { NoteList } from "./NoteList";
import { SearchView } from "./SearchView";
import { TimelineList } from "./TimelineList";
import { TokenGate } from "./TokenGate";

type SessionState = { kind: "checking" } | { kind: "locked" } | { kind: "ready" };

type ResourceState<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T };

export default function Dashboard() {
  const [session, setSession] = useState<SessionState>({ kind: "checking" });
  const [notes, setNotes] = useState<NotesState>({ status: "loading" });
  const [active, setActive] = useState<SurfaceId>("browse");
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editorDirty, setEditorDirty] = useState(false);

  const loadNotes = useCallback(() => {
    api
      .listNotes()
      .then((res) => {
        setSession({ kind: "ready" });
        setNotes({ status: "ready", data: res.notes });
      })
      .catch((error: unknown) => {
        if (isApiError(error, 401)) {
          setSession({ kind: "locked" });
          return;
        }
        setNotes({ status: "error", message: errorMessage(error) });
      });
  }, []);

  // Silent refresh: keeps the list current after saves/captures without
  // flashing a loading state over the surface the user is on.
  const refreshNotes = useCallback(() => {
    api
      .listNotes()
      .then((res) => setNotes({ status: "ready", data: res.notes }))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    loadNotes();
  }, [loadNotes]);

  const openNote = useCallback((path: string) => {
    setSelectedPath(path);
    setEditing(false);
  }, []);

  const closeNote = useCallback(() => {
    setSelectedPath(null);
    setEditing(false);
  }, []);

  const navigate = useCallback((surface: SurfaceId) => {
    setActive(surface);
    setSelectedPath(null);
    setEditing(false);
  }, []);

  if (session.kind === "checking") {
    return (
      <p role="status" className="min-h-screen bg-white p-8 text-sm text-neutral-500">
        Connecting to the brainbag server…
      </p>
    );
  }

  if (session.kind === "locked") {
    return (
      <TokenGate
        exchange={api.exchangeSession}
        onReady={loadNotes}
      />
    );
  }

  return (
    <AppShell active={active} onNavigate={navigate} dirty={editorDirty}>
      {selectedPath ? (
        <NoteSurface
          path={selectedPath}
          editing={editing}
          onEdit={() => setEditing(true)}
          onClose={closeNote}
          onOpenNote={openNote}
          onSaved={refreshNotes}
          onDirtyChange={setEditorDirty}
        />
      ) : (
        <SurfaceRouter
          active={active}
          notes={notes}
          onOpenNote={openNote}
          onRetry={loadNotes}
        />
      )}
    </AppShell>
  );
}

type NotesState = ResourceState<NoteSummary[]>;

interface SurfaceRouterProps {
  active: SurfaceId;
  notes: NotesState;
  onOpenNote: (path: string) => void;
  onRetry: () => void;
}

function SurfaceRouter({ active, notes, onOpenNote, onRetry }: SurfaceRouterProps) {
  switch (active) {
    case "browse":
      return <BrowseSurface notes={notes} onOpenNote={onOpenNote} onRetry={onRetry} />;
    case "search":
      return <SearchView search={api.search} onOpen={onOpenNote} />;
    case "graph":
      return <GraphSurface onOpenNote={onOpenNote} />;
    case "timeline":
      return <TimelineSurface onOpenNote={onOpenNote} />;
    case "health":
      return <HealthSurface onOpenNote={onOpenNote} />;
    case "capture":
      return <CaptureBox capture={api.captureNote} onOpenNote={onOpenNote} />;
  }
}

function BrowseSurface({
  notes,
  onOpenNote,
  onRetry,
}: {
  notes: NotesState;
  onOpenNote: (path: string) => void;
  onRetry: () => void;
}) {
  if (notes.status === "loading") return <Loading label="Loading notes…" />;
  if (notes.status === "error") {
    return <ErrorRow message={notes.message} onRetry={onRetry} />;
  }
  return <NoteList notes={notes.data} onOpen={onOpenNote} />;
}

function GraphSurface({ onOpenNote }: { onOpenNote: (path: string) => void }) {
  const [state, setState] = useState<ResourceState<GraphData> | null>(null);

  const load = useCallback(() => {
    api
      .getGraph()
      .then((data) => setState({ status: "ready", data }))
      .catch((error: unknown) => setState({ status: "error", message: errorMessage(error) }));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (state === null || state.status === "loading") return <Loading label="Loading graph…" />;
  if (state.status === "error") return <ErrorRow message={state.message} onRetry={load} />;
  return <GraphCanvas graph={state.data} onOpenNote={onOpenNote} />;
}

function TimelineSurface({ onOpenNote }: { onOpenNote: (path: string) => void }) {
  const [state, setState] = useState<ResourceState<TimelineNote[]> | null>(null);

  const load = useCallback(() => {
    api
      .getTimeline()
      .then((res) => setState({ status: "ready", data: res.notes }))
      .catch((error: unknown) => setState({ status: "error", message: errorMessage(error) }));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (state === null || state.status === "loading") return <Loading label="Loading timeline…" />;
  if (state.status === "error") return <ErrorRow message={state.message} onRetry={load} />;
  return <TimelineList notes={state.data} onOpen={onOpenNote} />;
}

function HealthSurface({ onOpenNote }: { onOpenNote: (path: string) => void }) {
  const [state, setState] = useState<ResourceState<HealthFinding[]> | null>(null);

  const load = useCallback(() => {
    api
      .getHealth()
      .then((res) => setState({ status: "ready", data: res.findings }))
      .catch((error: unknown) => setState({ status: "error", message: errorMessage(error) }));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (state === null || state.status === "loading") return <Loading label="Running checks…" />;
  if (state.status === "error") return <ErrorRow message={state.message} onRetry={load} />;
  return <HealthPanel findings={state.data} onOpenNote={onOpenNote} />;
}

function NoteSurface({
  path,
  editing,
  onEdit,
  onClose,
  onOpenNote,
  onSaved,
  onDirtyChange,
}: {
  path: string;
  editing: boolean;
  onEdit: () => void;
  onClose: () => void;
  onOpenNote: (path: string) => void;
  onSaved: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [state, setState] = useState<ResourceState<NoteDetailData> | null>(null);

  const load = useCallback(() => {
    return api
      .getNote(path)
      .then((note) => {
        setState({ status: "ready", data: note });
        return note;
      })
      .catch((error: unknown) => {
        setState({ status: "error", message: errorMessage(error) });
        throw error;
      });
  }, [path]);

  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  if (state === null || state.status === "loading") return <Loading label="Loading note…" />;
  if (state.status === "error") return <ErrorRow message={state.message} onRetry={load} />;

  const note = state.data;
  if (editing) {
    return (
      <NoteEditor
        note={note}
        save={api.saveNote}
        reload={() => api.getNote(path)}
        onSaved={(saved) => {
          setState({ status: "ready", data: saved });
          onSaved();
        }}
        onDirtyChange={onDirtyChange}
        onClose={onClose}
      />
    );
  }
  return (
    <NoteDetail
      note={note}
      onEdit={onEdit}
      onClose={onClose}
      onOpenNote={onOpenNote}
    />
  );
}

function Loading({ label }: { label: string }) {
  return (
    <p role="status" className="text-sm text-neutral-500">
      {label}
    </p>
  );
}

function ErrorRow({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-xl border border-neutral-200 p-6">
      <p role="alert" className="text-sm font-medium text-neutral-900">
        {message}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50"
      >
        Retry
      </button>
    </div>
  );
}
