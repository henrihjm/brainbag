// Pins the credentials contract against the seeded SQLite database (CI
// runs `prisma migrate deploy && prisma db seed` before this suite — see
// .github/workflows/admin.yml; locally run the same two commands).
import { afterAll, describe, expect, it } from "vitest";

import { verifyCredentials } from "@/lib/auth/verify-credentials";
import { prisma } from "@/lib/prisma";

afterAll(async () => {
  await prisma.$disconnect();
});

describe("verifyCredentials", () => {
  it("verifies the seeded ADMIN with the correct password", async () => {
    const user = await verifyCredentials({
      email: "admin@brainbag.dev",
      password: "admin-brainbag-demo",
    });
    expect(user).not.toBeNull();
    expect(user?.role).toBe("ADMIN");
    expect(user?.email).toBe("admin@brainbag.dev");
    // The JWT-safe shape never carries the hash.
    expect(user).not.toHaveProperty("passwordHash");
  });

  it("verifies the seeded STAFF user", async () => {
    const user = await verifyCredentials({
      email: "staff@brainbag.dev",
      password: "staff-brainbag-demo",
    });
    expect(user?.role).toBe("STAFF");
  });

  it("rejects a wrong password", async () => {
    const user = await verifyCredentials({
      email: "admin@brainbag.dev",
      password: "not-the-password",
    });
    expect(user).toBeNull();
  });

  it("rejects an unknown email", async () => {
    const user = await verifyCredentials({
      email: "nobody@brainbag.dev",
      password: "whatever",
    });
    expect(user).toBeNull();
  });

  it("rejects missing or non-string credentials", async () => {
    expect(await verifyCredentials({})).toBeNull();
    expect(await verifyCredentials({ email: "admin@brainbag.dev" })).toBeNull();
    expect(await verifyCredentials({ password: "admin-brainbag-demo" })).toBeNull();
    expect(await verifyCredentials({ email: 42, password: "x" })).toBeNull();
  });

  it("is case-insensitive on the email", async () => {
    const user = await verifyCredentials({
      email: "  Admin@Brainbag.dev  ",
      password: "admin-brainbag-demo",
    });
    expect(user?.role).toBe("ADMIN");
  });
});
