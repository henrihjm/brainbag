"use client";

import { useState } from "react";

import { authClient } from "@/lib/auth-client";
import type { SocialProviderId } from "@/lib/env";
import { SIGN_IN_FAILURE_MESSAGE } from "@/lib/login-errors";
import type { LoginMethod, MagicLinkLoginMethod, SocialLoginMethod } from "@/lib/login-methods";
import { callbackErrorUrl } from "@/lib/login-navigation";

import { ErrorBanner } from "./error-banner";
import { MagicLinkForm } from "./magic-link-form";
import { ProviderButton } from "./provider-button";

type LoginSurfaceProps = {
  methods: readonly LoginMethod[];
  /** Plain-language banner for a failed callback, already mapped. */
  initialError: string;
  /** Same-origin destination to restore after sign-in. */
  next: string;
};

export function LoginSurface({ methods, initialError, next }: LoginSurfaceProps) {
  const [banner, setBanner] = useState(initialError);
  const [pendingProvider, setPendingProvider] = useState<SocialProviderId | null>(null);

  const socialMethods = methods.filter((method): method is SocialLoginMethod => method.kind === "social");
  const magicLinkMethod = methods.find(
    (method): method is MagicLinkLoginMethod => method.kind === "magic-link",
  );

  async function handleSocial(method: SocialLoginMethod): Promise<void> {
    setPendingProvider(method.provider);
    setBanner("");
    const { error } = await authClient.signIn.social({
      provider: method.provider,
      callbackURL: next,
      errorCallbackURL: callbackErrorUrl(next),
    });
    if (error) {
      setBanner(SIGN_IN_FAILURE_MESSAGE);
      setPendingProvider(null);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-8">
      <div className="w-full max-w-sm">
        <h1 className="text-2xl font-semibold tracking-tight">Sign in to brainbag</h1>
        <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
          Pick any method below. Providers still waiting for credentials are disabled.
        </p>
        {banner ? <ErrorBanner message={banner} /> : null}
        <div className="mt-6 flex flex-col gap-3">
          {socialMethods.map((method) => (
            <ProviderButton
              key={method.provider}
              method={method}
              disabled={pendingProvider !== null}
              pending={pendingProvider === method.provider}
              onContinue={() => void handleSocial(method)}
            />
          ))}
        </div>
        {magicLinkMethod ? <MagicLinkForm method={magicLinkMethod} next={next} onBanner={setBanner} /> : null}
      </div>
    </main>
  );
}
