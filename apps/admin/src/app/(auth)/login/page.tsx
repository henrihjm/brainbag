import { Brain } from "lucide-react";

import { LoginForm } from "./login-form";

// The only public page in v1 (spec: "/login is the only public page").
// Renders no product data — just the credentials card.
export default async function LoginPage({
  searchParams,
}: PageProps<"/login">) {
  const { next } = await searchParams;

  return (
    <main className="flex min-h-full flex-1 items-center justify-center bg-zinc-50 p-6 dark:bg-black">
      <div className="flex w-full max-w-sm flex-col items-center gap-8">
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex size-12 items-center justify-center rounded-xl bg-zinc-900 text-white dark:bg-zinc-50 dark:text-zinc-900">
            <Brain className="size-6" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            brainbag
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Sign in to the admin dashboard
          </p>
        </div>
        <LoginForm next={typeof next === "string" ? next : undefined} />
      </div>
    </main>
  );
}
