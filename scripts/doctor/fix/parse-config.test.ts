// @vitest-environment node
//
// Pure config parse/serialize for fix application: JSON keeps a stable
// 2-space shape; Codex TOML round-trips through smol-toml without losing
// neighbor tables. Unparseable input is a null value, never a throw — the
// fix refuses to guess structure it could not read.

import { describe, expect, it } from "vitest";
import { parseConfigFile, serializeConfigFile } from "./parse-config.ts";

describe("parseConfigFile", () => {
  it("parses JSON config content", () => {
    const parsed = parseConfigFile("json", '{"mcpServers": {"basic-memory": {"command": "uvx"}}}');
    expect(parsed).not.toBeNull();
    expect(parsed?.parsed).toEqual({ mcpServers: { "basic-memory": { command: "uvx" } } });
  });

  it("parses TOML config content", () => {
    const parsed = parseConfigFile("toml", '[mcp_servers.basic-memory]\ncommand = "uvx"\n');
    expect(parsed).not.toBeNull();
  });

  it("returns null for unparseable input in either format", () => {
    expect(parseConfigFile("json", '{"mcpServers": {')).toBeNull();
    expect(parseConfigFile("toml", "[mcp_servers.basic-memory\ncommand =\n")).toBeNull();
  });
});

describe("serializeConfigFile", () => {
  it("round-trips JSON with a stable 2-space shape", () => {
    const content = '{\n  "mcpServers": {\n    "basic-memory": {\n      "command": "uvx"\n    }\n  }\n}\n';
    const parsed = parseConfigFile("json", content);
    expect(serializeConfigFile(parsed ?? { format: "json", parsed: null })).toBe(content);
  });

  it("keeps neighbor TOML tables through a round-trip", () => {
    const content = '[other]\nsetting = "value"\n\n[mcp_servers.basic-memory]\ncommand = "uvx"\n';
    const parsed = parseConfigFile("toml", content);
    const out = serializeConfigFile(parsed ?? { format: "toml", parsed: {} });
    expect(out).toContain("[other]");
    expect(out).toContain('setting = "value"');
    expect(out).toContain("[mcp_servers.basic-memory]");
    expect(out).toContain('command = "uvx"');
  });
});
