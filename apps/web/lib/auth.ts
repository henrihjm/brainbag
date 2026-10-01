// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { magicLink } from "better-auth/plugins";
import { Resend } from "resend";

import { getDb } from "@/db";
import * as schema from "@/db/schema";
import { getEnv, magicLinkConfigured, socialProviderRegistry } from "@/lib/env";

/**
 * The Better Auth instance: Postgres via Drizzle, social providers gated by
 * the environment (absent credential pairs are absent from the registry),
 * and the magic-link plugin with a Resend sender.
 */
function buildAuth() {
  const env = getEnv();
  return betterAuth({
    database: drizzleAdapter(getDb(), { provider: "pg", schema }),
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    socialProviders: socialProviderRegistry(env),
    plugins: [
      magicLink({
        sendMagicLink: async ({ email, url }) => {
          if (!magicLinkConfigured(env)) {
            throw new Error(
              "Cannot send magic link: RESEND_API_KEY and EMAIL_FROM must be set together",
            );
          }
          const resend = new Resend(env.RESEND_API_KEY);
          await resend.emails.send({
            from: env.EMAIL_FROM,
            to: email,
            subject: "Sign in to brainbag",
            html: `<a href="${url}">Sign in to brainbag</a>`,
          });
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof buildAuth>;
export type Session = Auth["$Infer"]["Session"];

let cached: Auth | undefined;

/** The Better Auth instance, constructed on first use — never at build time. */
export function getAuth(): Auth {
  cached ??= buildAuth();
  return cached;
}
