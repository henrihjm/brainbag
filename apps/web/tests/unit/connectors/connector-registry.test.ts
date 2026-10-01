// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { describe, expect, it } from "vitest";
import type { ImportableFile, SourceConnector } from "@/lib/connectors/source-connector";
import { UnsupportedImportError } from "@/lib/connectors/source-connector";
import { ConnectorRegistry, connectorRegistry } from "@/lib/connectors/connector-registry";

function fakeConnector(
  id: string,
  accepts: (file: ImportableFile) => boolean,
): SourceConnector {
  return {
    id,
    displayName: `Display ${id}`,
    canImport: accepts,
    // Fewer params is assignable to the interface; fixtures never parse.
    parse: () => ({ events: [], skipped: 0 }),
  };
}

const jsonFile = (name: string, text = "{}"): ImportableFile => ({
  name,
  text,
});

describe("ConnectorRegistry", () => {
  it("registers and retrieves connectors by id", () => {
    const registry = new ConnectorRegistry();
    const connector = fakeConnector("chatgpt-import", () => true);
    registry.register(connector);
    expect(registry.get("chatgpt-import")).toBe(connector);
    expect(registry.get("nope")).toBeUndefined();
  });

  it("rejects a duplicate connector id", () => {
    const registry = new ConnectorRegistry();
    registry.register(fakeConnector("chatgpt-import", () => true));
    expect(() =>
      registry.register(fakeConnector("chatgpt-import", () => true)),
    ).toThrowError("already registered");
  });

  it("lists connectors in registration order", () => {
    const registry = new ConnectorRegistry();
    registry.register(fakeConnector("b-second", () => false));
    registry.register(fakeConnector("a-first", () => false));
    expect(registry.list().map((connector) => connector.id)).toEqual([
      "b-second",
      "a-first",
    ]);
  });

  it("findByFile returns the first connector that claims the file", () => {
    const registry = new ConnectorRegistry();
    const general = fakeConnector("general-json", (file) =>
      file.name.endsWith(".json"),
    );
    const specific = fakeConnector("chatgpt-import", (file) =>
      file.name.endsWith(".json"),
    );
    registry.register(general);
    registry.register(specific);
    expect(registry.findByFile(jsonFile("conversations.json"))).toBe(general);
    expect(registry.findByFile(jsonFile("notes.txt"))).toBeUndefined();
  });

  it("exposes an app-wide singleton for later PRs to register into", () => {
    expect(connectorRegistry).toBeInstanceOf(ConnectorRegistry);
  });
});

describe("UnsupportedImportError", () => {
  it("names the connector and file that did not match", () => {
    const error = new UnsupportedImportError(
      "chatgpt-import",
      "conversations.json",
    );
    expect(error.name).toBe("UnsupportedImportError");
    expect(error.message).toContain("chatgpt-import");
    expect(error.message).toContain("conversations.json");
  });
});
