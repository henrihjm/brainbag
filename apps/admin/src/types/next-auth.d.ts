// Type augmentation so the role rides the JWT and surfaces on the
// session — the spec's "role stamped into the JWT at sign-in and
// mirrored onto the session" contract, in types.
import type { DefaultSession } from "next-auth";

import type { Role } from "@/generated/prisma/enums";

declare module "next-auth" {
  interface User {
    role?: Role;
  }

  interface Session {
    user: DefaultSession["user"] & {
      role?: Role;
    };
  }
}

// next-auth re-exports its JWT type from @auth/core/jwt, and module
// augmentation only merges into the module that actually declares the
// interface — so the JWT part targets "@auth/core/jwt".
declare module "@auth/core/jwt" {
  interface JWT {
    role?: Role;
  }
}
