import Link from "next/link";
import type { ReactNode } from "react";

/** Off-happy-path container: eyebrow + message + optional recovery action. */
export function EmptyState({
  eyebrow,
  title,
  message,
  action,
}: {
  eyebrow: string;
  title: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-md border border-hairline px-8 py-20 text-center">
      <p className="font-mono text-[11px] uppercase tracking-widest text-muted">{eyebrow}</p>
      <h2 className="text-lg font-medium tracking-tight text-foreground">{title}</h2>
      <p className="max-w-md text-sm leading-6 text-muted">{message}</p>
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

/** Recovery button styled as the single black accent. */
export function PrimaryAction({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex h-9 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background transition-opacity hover:opacity-80"
    >
      {children}
    </Link>
  );
}
