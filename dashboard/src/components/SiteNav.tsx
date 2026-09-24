"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/", label: "Overview" },
  { href: "/notes", label: "Notes" },
  { href: "/search", label: "Search" },
  { href: "/graph", label: "Graph" },
  { href: "/health", label: "Health" },
] as const;

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Hairline top navigation; mono uppercase links, active gets the black accent. */
export function SiteNav() {
  const pathname = usePathname() ?? "/";
  return (
    <header className="border-b border-hairline">
      <nav className="mx-auto flex h-14 max-w-5xl items-center gap-8 px-8">
        <Link href="/" className="text-sm font-semibold tracking-tight text-foreground">
          PT memory
        </Link>
        <div className="flex items-center gap-6">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(pathname, item.href) ? "page" : undefined}
              className={`border-b pb-0.5 pt-0.5 font-mono text-[11px] uppercase tracking-widest transition-colors ${
                isActive(pathname, item.href)
                  ? "border-foreground text-foreground"
                  : "border-transparent text-muted hover:text-foreground"
              }`}
            >
              {item.label}
            </Link>
          ))}
        </div>
      </nav>
    </header>
  );
}
