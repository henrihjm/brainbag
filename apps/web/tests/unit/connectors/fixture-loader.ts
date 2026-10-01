// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { ImportableFile } from "@/lib/connectors/source-connector";

/** Load a JSON fixture as an importable file — the real shapes stay in files. */
export function loadFixture(name: string): ImportableFile {
  const directory = fileURLToPath(new URL("./fixtures/", import.meta.url));
  return {
    name,
    text: readFileSync(`${directory}${name}`, "utf8"),
  };
}
