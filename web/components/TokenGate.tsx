// First-run token screen. `brainbag serve` prints a URL ending in ?token=<t>;
// that token is exchanged (POST /api/session) for an HttpOnly cookie and the
// token never reappears in the UI afterwards.
"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { errorMessage } from "../lib/api";

interface TokenGateProps {
  exchange: (token: string) => Promise<void>;
  onReady: () => void;
}

export function TokenGate({ exchange, onReady }: TokenGateProps) {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const exchangedRef = useRef(false);

  // Auto-exchange the one-time token when the URL carries ?token=. All state
  // updates happen in async callbacks — the form stays visible for the brief
  // exchange, which is fine.
  useEffect(() => {
    if (exchangedRef.current) return;
    const fromUrl = new URLSearchParams(window.location.search).get("token");
    if (!fromUrl) return;
    exchangedRef.current = true;
    exchange(fromUrl)
      .then(() => {
        // The token must not survive in the address bar or browser history.
        window.history.replaceState(null, "", window.location.pathname);
        onReady();
      })
      .catch((cause: unknown) => {
        setError(errorMessage(cause));
      });
  }, [exchange, onReady]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = token.trim();
    if (!trimmed) return;
    setError(null);
    setChecking(true);
    exchange(trimmed)
      .then(() => {
        exchangedRef.current = true;
        onReady();
      })
      .catch(() => {
        setError("That token didn't work.");
      })
      .finally(() => setChecking(false));
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-6 text-neutral-900">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-xl border border-neutral-200 p-6"
      >
        <h1 className="text-lg font-semibold tracking-tight">brainbag</h1>
        <p className="mt-2 text-sm text-neutral-500">
          Paste the access token printed by{" "}
          <code className="font-mono text-neutral-900">brainbag serve</code>.
        </p>
        <label htmlFor="serve-token" className="mt-4 block text-sm font-medium">
          Access token
        </label>
        <input
          id="serve-token"
          type="password"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          autoComplete="off"
          className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-sm outline-none focus:border-neutral-900"
        />
        {error && (
          <p role="alert" className="mt-2 text-sm text-neutral-700">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={checking || token.trim().length === 0}
          className="mt-4 w-full rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {checking ? "Checking…" : "Unlock"}
        </button>
      </form>
    </div>
  );
}
