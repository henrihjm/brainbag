/**
 * A sign-in method the server cannot honor: rendered inert with a hint, so
 * the surface always shows all five methods while only offering working ones.
 */
export function UnavailableMethod({ label }: { label: string }) {
  return (
    <button
      type="button"
      disabled
      aria-label={label}
      data-setup-required
      className="flex h-11 w-full cursor-not-allowed items-center justify-between rounded-xl border border-neutral-200 bg-neutral-50 px-4 text-sm text-neutral-400 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-500"
    >
      <span>{label}</span>
      <span className="text-xs">Setup required</span>
    </button>
  );
}
