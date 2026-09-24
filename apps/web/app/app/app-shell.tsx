"use client";

import { useRouter } from "next/navigation";

import { authClient } from "@/lib/auth-client";
import { sessionView, type SessionView } from "@/lib/session-view";

/**
 * The protected shell: resolves the session through the auth client and
 * renders the matching state — loading, error with retry, signed-out with a
 * path back in, or the signed-in identity with sign-out.
 */
export function AppShell() {
  const router = useRouter();
  const { data, isPending, error, refetch } = authClient.useSession();

  async function handleSignOut(): Promise<void> {
    await authClient.signOut();
    router.push("/");
  }

  const view = sessionView({
    isPending,
    error,
    user: data?.user,
  });

  return (
    <main className="min-h-screen px-8 py-6">
      <header className="flex items-center justify-between border-b border-neutral-200 pb-4 dark:border-neutral-800">
        <span className="font-semibold tracking-tight">brainbag</span>
        <SessionSlot view={view} onSignOut={() => void handleSignOut()} />
      </header>
      <section className="mt-10">
        <h1 className="text-2xl font-semibold tracking-tight">App shell</h1>
        <p className="mt-2 max-w-md text-neutral-600 dark:text-neutral-400">
          You reached the protected surface. brainbag product features land in
          later slices.
        </p>
        <SessionNotice view={view} onRetry={() => void refetch()} />
      </section>
    </main>
  );
}

function SessionSlot({ view, onSignOut }: { view: SessionView; onSignOut: () => void }) {
  if (view.kind === "loading") {
    return <div data-testid="session-skeleton" aria-label="Loading session" className="h-8 w-40 animate-pulse rounded-md bg-neutral-200 dark:bg-neutral-800" />;
  }
  if (view.kind === "signed-in") {
    return (
      <div className="flex items-center gap-3">
        <span className="text-sm text-neutral-600 dark:text-neutral-400">
          <span className="font-medium text-neutral-900 dark:text-neutral-100">{view.name}</span>
          <span className="mx-1">·</span>
          {view.email}
        </span>
        <button
          type="button"
          onClick={onSignOut}
          className="rounded-full border border-neutral-300 px-4 py-1.5 text-sm font-medium transition-colors hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
        >
          Sign out
        </button>
      </div>
    );
  }
  return null;
}

function SessionNotice({ view, onRetry }: { view: SessionView; onRetry: () => void }) {
  if (view.kind === "error") {
    return (
      <div role="alert" className="mt-6 max-w-md rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
        Couldn&apos;t load your session.{" "}
        <button type="button" onClick={onRetry} className="underline underline-offset-4">
          Retry
        </button>
      </div>
    );
  }
  if (view.kind === "signed-out") {
    return (
      <div className="mt-6 max-w-md rounded-xl border border-neutral-200 px-4 py-3 text-sm dark:border-neutral-800">
        You are not signed in.{" "}
        <a href="/login" className="underline underline-offset-4">
          Go to sign in
        </a>
      </div>
    );
  }
  if (view.kind === "loading") {
    return (
      <div className="mt-6 max-w-md space-y-2" aria-hidden="true">
        <div className="h-4 w-64 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
        <div className="h-4 w-48 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
      </div>
    );
  }
  return null;
}
