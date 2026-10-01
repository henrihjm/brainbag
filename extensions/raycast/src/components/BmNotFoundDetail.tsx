// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import {
  Action,
  ActionPanel,
  Detail,
  openExtensionPreferences,
} from "@raycast/api";
import type { BmNotFoundError } from "../core/resolve";

/**
 * Shared failure screen for both commands: names every path that was searched
 * and links straight to the preference that fixes it.
 */
export function BmNotFoundDetail({
  error,
  onRetry,
}: {
  error: BmNotFoundError;
  onRetry?: () => void;
}) {
  const searched = error.searchedPaths
    .map((path) => `- \`${path}\``)
    .join("\n");
  const markdown = [
    "**`bm` not found**",
    "",
    "Searched:",
    "",
    searched,
    "",
    "Install [basic-memory](https://github.com/basicmachines-co/basic-memory) (`uv tool install basic-memory`), or point the **bm binary path** preference at the binary.",
  ].join("\n");

  return (
    <Detail
      markdown={markdown}
      actions={
        <ActionPanel>
          <Action
            title="Open Extension Preferences"
            onAction={openExtensionPreferences}
          />
          {onRetry && <Action title="Retry" onAction={onRetry} />}
        </ActionPanel>
      }
    />
  );
}
