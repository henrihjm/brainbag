// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { describe, expect, it } from "vitest";
import { ConnectorRegistry, connectorRegistry } from "@/lib/connectors/connector-registry";
import {
  registerDefaultConnectors,
} from "@/lib/connectors/default-connectors";
import { loadFixture } from "./fixture-loader";

describe("default connectors wiring", () => {
  it("populates the app-wide singleton in priority order", () => {
    expect(connectorRegistry.list().map((connector) => connector.id)).toEqual([
      "chatgpt-export",
      "claude-export",
      "generic-json",
    ]);
  });

  it("registers the same set into an isolated registry", () => {
    const registry = registerDefaultConnectors(new ConnectorRegistry());
    expect(registry.list().map((connector) => connector.id)).toEqual([
      "chatgpt-export",
      "claude-export",
      "generic-json",
    ]);
    // And not the singleton.
    expect(registry).not.toBe(connectorRegistry);
  });
});

describe("default connectors file routing", () => {
  const registry = registerDefaultConnectors(new ConnectorRegistry());

  it.each([
    ["chatgpt-conversations.json", "chatgpt-export"],
    ["claude-conversations.json", "claude-export"],
    ["generic-events.json", "generic-json"],
  ])("routes %s to the %s connector", (fixture, expectedId) => {
    expect(registry.findByFile(loadFixture(fixture))?.id).toBe(expectedId);
  });

  it("claims nothing for a shape no connector supports", () => {
    expect(registry.findByFile(loadFixture("unsupported.json"))).toBeUndefined();
  });

  it("routes both tools' conversations.json by shape, not file name", () => {
    const chatgptExport = registry.findByFile(
      loadFixture("chatgpt-conversations.json"),
    );
    const claudeExport = registry.findByFile(
      loadFixture("claude-conversations.json"),
    );
    expect(chatgptExport?.id).toBe("chatgpt-export");
    expect(claudeExport?.id).toBe("claude-export");
  });
});
