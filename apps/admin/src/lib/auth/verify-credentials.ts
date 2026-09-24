// Credential verification for the Auth.js credentials provider.
//
// Kept separate from auth.ts so the logic is unit-testable against the
// seeded SQLite database without booting NextAuth. Returns a JWT-safe
// user shape (no passwordHash) or null — never throws for bad input.
import bcrypt from "bcryptjs";

import { prisma } from "@/lib/prisma";
import type { Role } from "@/generated/prisma/enums";

export type CredentialsInput = {
  email?: unknown;
  password?: unknown;
};

export type VerifiedUser = {
  id: string;
  email: string;
  name: string;
  role: Role;
};

// bcrypt compare result for a known-good hash — used to equalize timing
// when the email does not match any user, so login latency does not leak
// which emails exist.
const DUMMY_HASH = "$2a$10$C6UzMDM.H6dfI/f/IKcEeO7vXcpom4S8//fCbf92S86jmO0xr7GhW";

export async function verifyCredentials({
  email,
  password,
}: CredentialsInput): Promise<VerifiedUser | null> {
  if (typeof email !== "string" || typeof password !== "string") return null;

  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || password.length === 0) return null;

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  const passwordMatches = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !passwordMatches) return null;

  return { id: user.id, email: user.email, name: user.name, role: user.role };
}
