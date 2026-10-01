// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { getPreferenceValues } from "@raycast/api";

export interface ExtensionPreferences {
  /** Explicit bm binary path; empty/undefined → auto-detect via PATH_CANDIDATES. */
  readonly bmPath?: string;
  readonly defaultFolder: string;
  readonly project: string;
}

/** Read preferences with the manifest defaults applied and whitespace ignored. */
export function getExtensionPreferences(): ExtensionPreferences {
  const raw = getPreferenceValues<ExtensionPreferences>();
  return {
    bmPath: raw.bmPath?.trim() ? raw.bmPath.trim() : undefined,
    defaultFolder: raw.defaultFolder?.trim() || "inbox",
    project: raw.project?.trim() || "main",
  };
}
