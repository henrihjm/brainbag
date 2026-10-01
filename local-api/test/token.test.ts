// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ensureToken } from "../src/token.js";

let tokenDir: string;

beforeAll(async () => {
  tokenDir = await fs.mkdtemp(path.join(os.tmpdir(), "brainbag-token-"));
});

afterAll(async () => {
  await fs.rm(tokenDir, { recursive: true, force: true });
});

describe("ensureToken", () => {
  it("generates once, persists 0600, and reuses silently", async () => {
    const tokenPath = path.join(tokenDir, "nested", "local-api-token");
    const first = await ensureToken(tokenPath);
    expect(first.generated).toBe(true);
    expect(first.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);

    const mode = (await fs.stat(tokenPath)).mode & 0o777;
    expect(mode.toString(8)).toBe("600");

    const second = await ensureToken(tokenPath);
    expect(second.generated).toBe(false);
    expect(second.token).toBe(first.token);
  });
});
