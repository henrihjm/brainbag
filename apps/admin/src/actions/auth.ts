"use server";

// Auth server actions. loginAction is the only path that touches
// credentials; signOutAction is the single sign-out entrypoint the
// dashboard shell will wire to its header button.
import { AuthError } from "next-auth";

import { signIn, signOut } from "@/auth";

export type LoginState = { error?: string };

function safeRedirectTarget(value: FormDataEntryValue | null): string {
  // Same-origin paths only: must start with "/" and must not be a
  // protocol-relative URL ("//host") that would leave the app.
  if (typeof value === "string" && value.startsWith("/") && !value.startsWith("//")) {
    return value;
  }
  return "/";
}

export async function loginAction(
  _prevState: LoginState,
  formData: FormData,
): Promise<LoginState> {
  try {
    await signIn("credentials", {
      email: formData.get("email"),
      password: formData.get("password"),
      redirectTo: safeRedirectTarget(formData.get("next")),
    });
  } catch (error) {
    // AuthError (CredentialsSignin) → inline error, re-render the form.
    // Everything else — including Next's own redirect error from a
    // successful signIn — must keep propagating.
    if (error instanceof AuthError) {
      return { error: "Invalid email or password." };
    }
    throw error;
  }
  return {};
}

export async function signOutAction(): Promise<void> {
  await signOut({ redirectTo: "/login" });
}
