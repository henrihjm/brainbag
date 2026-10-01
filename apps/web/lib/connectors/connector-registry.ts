// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import type { ImportableFile, SourceConnector } from "./source-connector";

/**
 * Where import connectors register. App code asks the registry which
 * connector can read a file — it never hardcodes tool names. Registration
 * order is priority order: the first connector that claims a file wins.
 */
export class ConnectorRegistry {
  private readonly connectors = new Map<string, SourceConnector>();

  register(connector: SourceConnector): this {
    if (this.connectors.has(connector.id)) {
      throw new Error(
        `Source connector "${connector.id}" is already registered`,
      );
    }
    this.connectors.set(connector.id, connector);
    return this;
  }

  get(id: string): SourceConnector | undefined {
    return this.connectors.get(id);
  }

  /** All registered connectors, in registration order. */
  list(): SourceConnector[] {
    return [...this.connectors.values()];
  }

  /** First connector in registration order that can read the file, if any. */
  findByFile(file: ImportableFile): SourceConnector | undefined {
    for (const connector of this.connectors.values()) {
      if (connector.canImport(file)) return connector;
    }
    return undefined;
  }
}

/**
 * The app-wide registry later PRs register import parsers into. Tests build
 * their own instances with `new ConnectorRegistry()` for isolation.
 */
export const connectorRegistry = new ConnectorRegistry();
