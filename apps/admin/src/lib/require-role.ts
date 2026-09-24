// The single RBAC gate (v1 spec). Every future server component, layout,
// and server action imports THIS — never check the session ad hoc.
//
// - Unauthenticated → redirect to /login (the proxy gate normally catches
//   this first; this is the security boundary, not the convenience).
// - Wrong role → forbidden(): renders app/forbidden.tsx with a real 403
//   status and no data leak.
//
// Note: `forbidden()` requires experimental.authInterrupts in
// next.config.ts — enabled in this app.
import { forbidden, redirect } from "next/navigation";

import { auth } from "@/auth";
import type { Role } from "@/generated/prisma/enums";

export async function requireRole(...allowed: Role[]) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (!session.user.role || !allowed.includes(session.user.role)) forbidden();
  return session;
}
