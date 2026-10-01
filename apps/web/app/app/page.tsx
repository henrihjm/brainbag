// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

export default function AppPage() {
  return (
    <main className="min-h-screen px-8 py-6">
      <header className="flex items-center justify-between border-b border-bb-edge pb-4">
        <span className="font-semibold tracking-tight">brainbag</span>
        <span className="text-sm text-bb-ink-muted">
          Session identity and sign-out arrive with the auth core slice
        </span>
      </header>
      <section className="mt-10">
        <h1 className="text-2xl font-semibold tracking-tight">App shell</h1>
        <p className="mt-2 max-w-md text-bb-ink-muted">
          You reached the protected surface. brainbag product features land in
          later slices.
        </p>
      </section>
    </main>
  );
}
