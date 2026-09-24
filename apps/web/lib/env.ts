import { z } from "zod";

/**
 * Validated environment for the auth core.
 *
 * Core variables are required; provider credential pairs are optional but
 * validated both-or-neither — a client ID without its secret is a boot-time
 * error with a named message, never a runtime surprise. The server boots on
 * any subset of configured providers: a provider with no credential pair is
 * simply absent from the registry.
 */

const envShape = z.object({
  // Core — required for boot.
  DATABASE_URL: z.url(),
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.url(),

  // Social providers — optional, validated as pairs below.
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  APPLE_CLIENT_ID: z.string().optional(),
  APPLE_CLIENT_SECRET: z.string().optional(),
  MICROSOFT_CLIENT_ID: z.string().optional(),
  MICROSOFT_CLIENT_SECRET: z.string().optional(),

  // Magic-link delivery — optional, validated as a pair below.
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.email().optional(),
});

type EnvShape = z.infer<typeof envShape>;

type CredentialKey = keyof EnvShape;

/** Every optional credential is a pair; half a pair fails boot with a named error. */
const PROVIDER_PAIRS: ReadonlyArray<{ id: CredentialKey; secret: CredentialKey }> = [
  { id: "GOOGLE_CLIENT_ID", secret: "GOOGLE_CLIENT_SECRET" },
  { id: "GITHUB_CLIENT_ID", secret: "GITHUB_CLIENT_SECRET" },
  { id: "APPLE_CLIENT_ID", secret: "APPLE_CLIENT_SECRET" },
  { id: "MICROSOFT_CLIENT_ID", secret: "MICROSOFT_CLIENT_SECRET" },
  { id: "RESEND_API_KEY", secret: "EMAIL_FROM" },
];

export const envSchema = envShape.superRefine((value, ctx) => {
  for (const { id, secret } of PROVIDER_PAIRS) {
    if (Boolean(value[id]) !== Boolean(value[secret])) {
      ctx.addIssue({
        code: "custom",
        message: `${id} and ${secret} must be set together`,
      });
    }
  }
});

export type Env = z.infer<typeof envSchema>;

/** Parse the environment, failing with a named error per invalid variable or incomplete pair. */
export function parseEnv(input: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(input);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) =>
        issue.path.length > 0
          ? `${issue.path.join(".")}: ${issue.message}`
          : issue.message,
      )
      .join("; ");
    throw new Error(`Invalid auth environment: ${detail}`);
  }
  return result.data;
}

let cachedEnv: Env | undefined;

/**
 * Validated environment, parsed on first use. Parsed lazily — never at
 * module scope — because `next build` imports route modules to collect page
 * data, and the build must stay hermetic with zero configuration. The
 * running server still fails with a named error on first auth use instead
 * of surfacing cryptic 500s.
 */
export function getEnv(): Env {
  cachedEnv ??= parseEnv(process.env);
  return cachedEnv;
}

export const SOCIAL_PROVIDER_IDS = ["google", "github", "apple", "microsoft"] as const;
export type SocialProviderId = (typeof SOCIAL_PROVIDER_IDS)[number];

export type SocialProviderCredentials = { clientId: string; clientSecret: string };

type SocialCredentialKey =
  | "GOOGLE_CLIENT_ID"
  | "GOOGLE_CLIENT_SECRET"
  | "GITHUB_CLIENT_ID"
  | "GITHUB_CLIENT_SECRET"
  | "APPLE_CLIENT_ID"
  | "APPLE_CLIENT_SECRET"
  | "MICROSOFT_CLIENT_ID"
  | "MICROSOFT_CLIENT_SECRET";

const SOCIAL_PROVIDER_KEYS: Record<
  SocialProviderId,
  { id: SocialCredentialKey; secret: SocialCredentialKey }
> = {
  google: { id: "GOOGLE_CLIENT_ID", secret: "GOOGLE_CLIENT_SECRET" },
  github: { id: "GITHUB_CLIENT_ID", secret: "GITHUB_CLIENT_SECRET" },
  apple: { id: "APPLE_CLIENT_ID", secret: "APPLE_CLIENT_SECRET" },
  microsoft: { id: "MICROSOFT_CLIENT_ID", secret: "MICROSOFT_CLIENT_SECRET" },
};

export type SocialProviderEnv = Pick<
  Env,
  | "GOOGLE_CLIENT_ID"
  | "GOOGLE_CLIENT_SECRET"
  | "GITHUB_CLIENT_ID"
  | "GITHUB_CLIENT_SECRET"
  | "APPLE_CLIENT_ID"
  | "APPLE_CLIENT_SECRET"
  | "MICROSOFT_CLIENT_ID"
  | "MICROSOFT_CLIENT_SECRET"
>;

/**
 * The provider registry derived from the environment: a provider appears
 * exactly when both of its credential variables are set. The Better Auth
 * config and the login UI both read this gate, so the UI can never offer a
 * provider the server cannot honor.
 */
export function socialProviderRegistry(
  input: SocialProviderEnv,
): Partial<Record<SocialProviderId, SocialProviderCredentials>> {
  const registry: Partial<Record<SocialProviderId, SocialProviderCredentials>> = {};
  for (const provider of SOCIAL_PROVIDER_IDS) {
    const { id, secret } = SOCIAL_PROVIDER_KEYS[provider];
    const clientId = input[id];
    const clientSecret = input[secret];
    if (clientId && clientSecret) {
      registry[provider] = { clientId, clientSecret };
    }
  }
  return registry;
}

export type MagicLinkEnv = Pick<Env, "RESEND_API_KEY" | "EMAIL_FROM">;

/**
 * Magic-link sign-in is available only when email delivery is configured.
 * A type predicate so guarding senders narrows the env to the configured
 * shape.
 */
export function magicLinkConfigured(
  input: MagicLinkEnv,
): input is MagicLinkEnv & { RESEND_API_KEY: string; EMAIL_FROM: string } {
  return Boolean(input.RESEND_API_KEY && input.EMAIL_FROM);
}

export type ProviderAvailability = {
  social: Record<SocialProviderId, boolean>;
  magicLink: boolean;
};

/**
 * Pure gate for the UI: availability mirrors the registry exactly — a method
 * is available when (and only when) the server could honor it.
 */
export function providerAvailability(
  input: SocialProviderEnv & MagicLinkEnv,
): ProviderAvailability {
  const registry = socialProviderRegistry(input);
  const social = Object.fromEntries(
    SOCIAL_PROVIDER_IDS.map((id) => [id, registry[id] !== undefined]),
  ) as Record<SocialProviderId, boolean>;
  return { social, magicLink: magicLinkConfigured(input) };
}

/** Every optional credential variable, in one place. */
const OPTIONAL_CREDENTIAL_KEYS = [
  ...SOCIAL_PROVIDER_IDS.flatMap((id) => [
    SOCIAL_PROVIDER_KEYS[id].id,
    SOCIAL_PROVIDER_KEYS[id].secret,
  ]),
  "RESEND_API_KEY",
  "EMAIL_FROM",
] as const;

/**
 * Provider availability as seen from the raw process environment. Tolerant by
 * design: the login surface must render with any configuration subset —
 * including none. A half-configured pair reads as unavailable here, while
 * strict pair validation still fails boot when the auth core is used.
 */
export function readProviderAvailability(): ProviderAvailability {
  const input: Partial<Record<(typeof OPTIONAL_CREDENTIAL_KEYS)[number], string | undefined>> = {};
  for (const key of OPTIONAL_CREDENTIAL_KEYS) {
    input[key] = process.env[key];
  }
  return providerAvailability(input as SocialProviderEnv & MagicLinkEnv);
}
