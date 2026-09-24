import {
  SOCIAL_PROVIDER_IDS,
  type ProviderAvailability,
  type SocialProviderId,
} from "@/lib/env";

/** Magic-link method id, distinct from the social provider ids. */
export const MAGIC_LINK_ID = "magic-link";

export type SocialLoginMethod = {
  kind: "social";
  provider: SocialProviderId;
  label: string;
  available: boolean;
};

export type MagicLinkLoginMethod = {
  kind: "magic-link";
  label: string;
  available: boolean;
};

export type LoginMethod = SocialLoginMethod | MagicLinkLoginMethod;

const SOCIAL_LABELS: Record<SocialProviderId, string> = {
  google: "Google",
  github: "GitHub",
  apple: "Apple",
  microsoft: "Microsoft",
};

/**
 * The five sign-in methods in display order, with availability straight from
 * the env gate. Unconfigured methods still render — inert, with a hint —
 * so the surface never hides what sign-in will eventually offer.
 */
export function loginMethods(availability: ProviderAvailability): readonly LoginMethod[] {
  return [
    ...SOCIAL_PROVIDER_IDS.map(
      (provider): SocialLoginMethod => ({
        kind: "social",
        provider,
        label: SOCIAL_LABELS[provider],
        available: availability.social[provider],
      }),
    ),
    {
      kind: "magic-link",
      label: "Email magic link",
      available: availability.magicLink,
    },
  ];
}
