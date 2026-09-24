export type SessionUser = {
  name?: string | null;
  email?: string | null;
} | null | undefined;

export type SessionView =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "signed-out" }
  | { kind: "signed-in"; name: string; email: string };

/**
 * Maps the auth client's session state onto the shell's four render states.
 * A user without a usable email is signed out; a display name falls back to
 * the email when the provider returned none.
 */
export function sessionView(input: {
  isPending: boolean;
  error?: unknown;
  user?: SessionUser;
}): SessionView {
  if (input.isPending) return { kind: "loading" };
  if (input.error) return { kind: "error" };
  if (!input.user?.email) return { kind: "signed-out" };
  return {
    kind: "signed-in",
    name: input.user.name?.trim() || input.user.email,
    email: input.user.email,
  };
}
