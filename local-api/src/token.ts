// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

export interface TokenResult {
  token: string;
  /** True when this boot generated the token — printed once, never again. */
  generated: boolean;
}

/**
 * Bearer token bootstrap. First boot: generate (32 random bytes), persist at
 * `tokenPath` with mode 0600, and report generated=true so the entrypoint can
 * print it exactly once. Later boots: read the existing file silently.
 */
export async function ensureToken(tokenPath: string): Promise<TokenResult> {
  const existing = await readTrimmed(tokenPath);
  if (existing !== undefined && existing !== "") {
    return { token: existing, generated: false };
  }
  const token = randomBytes(32).toString("base64url");
  try {
    await fs.mkdir(path.dirname(tokenPath), { recursive: true, mode: 0o700 });
    const handle = await fs.open(tokenPath, "wx", 0o600);
    try {
      await handle.writeFile(`${token}\n`, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    // Belt and braces: some platforms race the open-mode.
    await fs.chmod(tokenPath, 0o600);
    return { token, generated: true };
  } catch (err) {
    // Lost a first-boot race with another process — its token file wins.
    if ((err as NodeJS.ErrnoException).code === "EEXIST") {
      const raced = await readTrimmed(tokenPath);
      if (raced !== undefined && raced !== "") {
        return { token: raced, generated: false };
      }
    }
    throw err;
  }
}

async function readTrimmed(tokenPath: string): Promise<string | undefined> {
  try {
    return (await fs.readFile(tokenPath, "utf8")).trim();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
}
