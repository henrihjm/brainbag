// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import Link from "next/link";

export default function LoginPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-8 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">Sign in to brainbag</h1>
      <p className="max-w-md text-bb-ink-muted">
        Sign-in methods — Google, GitHub, Apple, Microsoft, and email magic
        link — arrive with the auth slices. This surface is the placeholder
        they will replace.
      </p>
      <Link
        href="/"
        className="text-sm text-bb-ink-muted underline underline-offset-4 hover:text-bb-ink"
      >
        Back to home
      </Link>
    </main>
  );
}
