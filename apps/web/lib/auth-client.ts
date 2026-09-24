// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { createAuthClient } from "better-auth/react";
import { magicLinkClient } from "better-auth/client/plugins";

/**
 * Typed browser client for the auth core. Same-origin by default behind the
 * Next.js mount at /api/auth, so no baseURL is needed.
 */
export const authClient = createAuthClient({
  plugins: [magicLinkClient()],
});
