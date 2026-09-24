// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import Link from "next/link";

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 px-8 text-center">
      <h1 className="text-4xl font-bold tracking-tight">PT</h1>
      <p className="max-w-md text-balance text-neutral-600 dark:text-neutral-400">
        A model context memory layer for developers. Sign in to give your tools
        a memory.
      </p>
      <Link
        href="/login"
        className="rounded-full bg-neutral-900 px-6 py-3 text-sm font-medium text-white transition-colors hover:bg-neutral-700 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
      >
        Sign in
      </Link>
    </main>
  );
}
