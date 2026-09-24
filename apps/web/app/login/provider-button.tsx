"use client";

import type { SocialLoginMethod } from "@/lib/login-methods";

import { UnavailableMethod } from "./unavailable-method";

type ProviderButtonProps = {
  method: SocialLoginMethod;
  /** A sign-in is in flight; every method waits. */
  disabled: boolean;
  /** This provider's redirect is in flight. */
  pending: boolean;
  onContinue: () => void;
};

export function ProviderButton({ method, disabled, pending, onContinue }: ProviderButtonProps) {
  const label = `Continue with ${method.label}`;
  if (!method.available) {
    return <UnavailableMethod label={label} />;
  }
  return (
    <button
      type="button"
      onClick={onContinue}
      disabled={disabled}
      className="flex h-11 w-full items-center justify-between rounded-xl border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-900 transition-colors hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
    >
      <span>{label}</span>
      {pending ? <span className="text-xs font-normal text-neutral-500">Redirecting…</span> : null}
    </button>
  );
}
