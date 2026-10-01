// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import Link from "next/link";

export default function LoginPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-8 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">Sign in to PT</h1>
      <p className="max-w-md text-neutral-600 dark:text-neutral-400">
        Sign-in methods — Google, GitHub, Apple, Microsoft, and email magic
        link — arrive with the auth slices. This surface is the placeholder
        they will replace.
      </p>
      <Link
        href="/"
        className="text-sm text-neutral-500 underline underline-offset-4 hover:text-neutral-700 dark:hover:text-neutral-300"
      >
        Back to home
      </Link>
    </main>
  );
}
