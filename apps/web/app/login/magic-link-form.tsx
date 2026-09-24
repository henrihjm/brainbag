"use client";

import { useState } from "react";

import { authClient } from "@/lib/auth-client";
import { MAGIC_LINK_FAILURE_MESSAGE } from "@/lib/login-errors";
import type { MagicLinkLoginMethod } from "@/lib/login-methods";
import { callbackErrorUrl } from "@/lib/login-navigation";

import { UnavailableMethod } from "./unavailable-method";

type SendState =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent"; email: string }
  | { kind: "failed"; message: string };

type MagicLinkFormProps = {
  method: MagicLinkLoginMethod;
  next: string;
  onBanner: (message: string) => void;
};

export function MagicLinkForm({ method, next, onBanner }: MagicLinkFormProps) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<SendState>({ kind: "idle" });

  if (!method.available) {
    return <UnavailableMethod label="Continue with email" />;
  }

  if (state.kind === "sent") {
    return (
      <div
        role="status"
        className="mt-6 rounded-xl border border-neutral-200 px-4 py-4 text-sm dark:border-neutral-800"
      >
        <p className="font-medium">Check your inbox</p>
        <p className="mt-1 text-neutral-600 dark:text-neutral-400">
          We sent a sign-in link to <span className="font-medium">{state.email}</span>. Open it on
          this device to finish signing in.
        </p>
        <button
          type="button"
          onClick={() => setState({ kind: "idle" })}
          className="mt-3 text-sm underline underline-offset-4 hover:text-neutral-700 dark:hover:text-neutral-300"
        >
          Use a different email
        </button>
      </div>
    );
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setState({ kind: "sending" });
    onBanner("");
    const { error } = await authClient.signIn.magicLink({
      email,
      callbackURL: next,
      errorCallbackURL: callbackErrorUrl(next),
    });
    if (error) {
      setState({ kind: "failed", message: MAGIC_LINK_FAILURE_MESSAGE });
      return;
    }
    setState({ kind: "sent", email });
  }

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      className="mt-6 flex flex-col gap-3 border-t border-neutral-200 pt-6 dark:border-neutral-800"
    >
      <label htmlFor="magic-link-email" className="text-sm font-medium">
        Email address
      </label>
      {state.kind === "failed" ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {state.message}
        </p>
      ) : null}
      <div className="flex gap-2">
        <input
          id="magic-link-email"
          type="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
          autoComplete="email"
          className="h-11 flex-1 rounded-xl border border-neutral-300 bg-white px-3 text-sm dark:border-neutral-700 dark:bg-neutral-900"
        />
        <button
          type="submit"
          disabled={state.kind === "sending"}
          className="h-11 rounded-xl bg-neutral-900 px-4 text-sm font-medium text-white transition-colors hover:bg-neutral-700 disabled:opacity-50 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
        >
          {state.kind === "sending" ? "Sending…" : "Send link"}
        </button>
      </div>
    </form>
  );
}
