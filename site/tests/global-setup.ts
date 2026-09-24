// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { execSync } from "node:child_process";
import { rmSync } from "node:fs";

// Smoke tests assert over built HTML — build once into dist/, then read it.
// Runs from site/ (vitest's cwd), so the relative paths are stable.
export function setup(): void {
  rmSync("dist", { recursive: true, force: true });
  execSync("pnpm exec astro build", { stdio: "inherit" });
}
