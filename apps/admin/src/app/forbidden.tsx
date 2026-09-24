import Link from "next/link";

// Rendered by Next's forbidden() when the requireRole gate denies a
// session — a real 403 status with no data leak (spec's
// permission-denied state). "/" becomes the Overview in the shell PR.
export default function Forbidden() {
  return (
    <main className="flex min-h-full flex-1 items-center justify-center bg-zinc-50 p-6 dark:bg-black">
      <div className="w-full max-w-sm rounded-lg border border-zinc-200 bg-white p-8 text-center shadow-sm dark:border-zinc-800 dark:bg-black">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
          Admins only
        </h1>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
          You don&apos;t have permission to view this page. Ask an
          administrator if you believe this is a mistake.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex h-9 items-center justify-center rounded-md bg-zinc-900 px-4 text-sm font-medium text-white transition-colors hover:bg-zinc-800 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          Back to Overview
        </Link>
      </div>
    </main>
  );
}
