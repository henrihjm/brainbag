// The dashboard frame: product name plus the six surface tabs. The content
// area is whatever the active surface (or an open note) renders.
"use client";

import type { ReactNode } from "react";

export const SURFACES = [
  { id: "browse", label: "Browse" },
  { id: "search", label: "Search" },
  { id: "graph", label: "Graph" },
  { id: "timeline", label: "Timeline" },
  { id: "health", label: "Health" },
  { id: "capture", label: "Capture" },
] as const;

export type SurfaceId = (typeof SURFACES)[number]["id"];

interface AppShellProps {
  active: SurfaceId;
  onNavigate: (surface: SurfaceId) => void;
  /** True while the editor holds unsaved work; navigating away asks first. */
  dirty?: boolean;
  children: ReactNode;
}

export function AppShell({ active, onNavigate, dirty = false, children }: AppShellProps) {
  const handleNavigate = (surface: SurfaceId) => {
    if (surface === active) return;
    if (dirty && !window.confirm("Discard unsaved changes?")) return;
    onNavigate(surface);
  };

  return (
    <div className="flex min-h-screen flex-col bg-white text-neutral-900">
      <header className="border-b border-neutral-200">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-6 py-4">
          <span className="text-lg font-semibold tracking-tight">brainbag</span>
          {/* seeded violation: low-contrast text (screenshot diff + axe color-contrast) */}
          <span style={{ color: "#cccccc" }} className="text-sm">seeded contrast violation</span>
          <nav aria-label="Sections">
            <ul className="flex flex-wrap items-center gap-1">
              {SURFACES.map((surface) => (
                <li key={surface.id}>
                  <button
                    type="button"
                    onClick={() => handleNavigate(surface.id)}
                    aria-current={surface.id === active ? "page" : undefined}
                    className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
                      surface.id === active
                        ? "bg-neutral-100 font-medium text-neutral-900"
                        : "text-neutral-500 hover:bg-neutral-50 hover:text-neutral-900"
                    }`}
                  >
                    {surface.label}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">{children}</main>
    </div>
  );
}
