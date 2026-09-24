// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

// Server version reported by GET /v1/health. Kept as a literal so the built
// bundle carries it without reading package.json at runtime.
export const SERVER_VERSION = "0.1.0";

// Hard cap on request body size (bytes). Captures carry page text, not
// binaries; anything past this is a misuse of the API, not a big note.
export const MAX_BODY_BYTES = 10 * 1024 * 1024;
