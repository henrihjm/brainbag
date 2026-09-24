import { readProviderAvailability } from "@/lib/env";
import { loginErrorMessage } from "@/lib/login-errors";
import { loginMethods } from "@/lib/login-methods";
import { sanitizeDestination } from "@/lib/login-navigation";

import { LoginSurface } from "./login-surface";

export const metadata = { title: "Sign in" };

/**
 * Rendered per request: which providers are configured must reflect the
 * runtime environment, never a snapshot baked in at build time.
 */
export const dynamic = "force-dynamic";

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

type LoginPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  return (
    <LoginSurface
      methods={loginMethods(readProviderAvailability())}
      initialError={loginErrorMessage(firstValue(params.error))}
      next={sanitizeDestination(firstValue(params.next))}
    />
  );
}
