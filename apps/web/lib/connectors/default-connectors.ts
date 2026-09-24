// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { ConnectorRegistry, connectorRegistry } from "./connector-registry";
import { ChatGptExportConnector } from "./chatgpt-export-connector";
import { ClaudeExportConnector } from "./claude-export-connector";
import { GenericJsonConnector } from "./generic-json-connector";

/**
 * The v1 connector set, in priority order: ChatGPT and Claude claim their
 * native shapes first, the generic JSON fallback takes whatever is left.
 * Specific connectors must register before the fallback or it will win.
 */
export function registerDefaultConnectors(
  registry: ConnectorRegistry = connectorRegistry,
): ConnectorRegistry {
  return registry
    .register(new ChatGptExportConnector())
    .register(new ClaudeExportConnector())
    .register(new GenericJsonConnector());
}

// App wiring: importing this module populates the app-wide singleton, so
// any consumer of `connectorRegistry` sees the full connector set. Tests
// that need isolation pass their own registry to registerDefaultConnectors.
registerDefaultConnectors();
