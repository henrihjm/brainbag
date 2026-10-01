// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import Link from "next/link";

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 px-8 text-center">
      <h1 className="text-4xl font-semibold tracking-tight">brainbag</h1>
      <p className="max-w-md text-balance text-bb-ink-muted">
        A model context memory layer for developers. Sign in to give your tools
        a memory.
      </p>
      <Link
        href="/login"
        className="rounded-full bg-bb-blue-600 px-6 py-3 text-sm font-medium text-bb-surface transition-colors hover:bg-bb-blue-500 active:bg-bb-blue-700"
      >
        Sign in
      </Link>
    </main>
  );
}
