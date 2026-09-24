// Auth.js v5 entrypoint — credentials auth with a signed JWT session.
// The user's Role is stamped into the token at sign-in and mirrored onto
// the session, so every RBAC check (lib/require-role.ts) can run without
// a database round-trip.
//
// No database adapter on purpose: v1 auth is credentials-only with JWT
// sessions, so an adapter would never be exercised (and the spec's
// pseudocode adapter would drag in a Prisma 7 driver-adapter compat
// dependency that nothing uses).
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";

import { verifyCredentials } from "@/lib/auth/verify-credentials";

export const { handlers, auth, signIn, signOut } = NextAuth({
  pages: { signIn: "/login" },
  session: { strategy: "jwt" },
  providers: [
    Credentials({
      credentials: {
        email: {},
        password: {},
      },
      authorize: verifyCredentials,
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) token.role = user.role;
      return token;
    },
    session({ session, token }) {
      if (session.user) session.user.role = token.role;
      return session;
    },
  },
});
