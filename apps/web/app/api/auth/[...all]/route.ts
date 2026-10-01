// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { toNextJsHandler } from "better-auth/next-js";

import { getAuth } from "@/lib/auth";

/**
 * The auth HTTP mount: every auth request — social OAuth redirects and
 * callbacks, magic-link request and verify, session, sign-out — lands here.
 *
 * Handlers construct the auth instance lazily: module-scope construction
 * would execute during `next build`'s page-data collection, which must stay
 * hermetic with zero configuration.
 */
const handlers = () => toNextJsHandler(getAuth());

export const GET = (request: Request) => handlers().GET(request);
export const POST = (request: Request) => handlers().POST(request);
