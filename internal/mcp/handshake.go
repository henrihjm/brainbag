package mcp

import (
	"context"
	"encoding/json"
	"fmt"
)

// ProtocolVersion is the MCP protocol version the client offers in initialize.
const ProtocolVersion = "2024-11-05"

// ClientVersion identifies the smoke-test client in clientInfo (required by
// FastMCP's initialize validation).
const ClientVersion = "0.0.1"

// ServerInfo identifies the server that answered the handshake.
type ServerInfo struct {
	Name    string
	Version string
}

// Handshake performs the initialize exchange: send the request, validate a
// well-formed result (non-empty serverInfo), then send
// notifications/initialized. It fails rather than accepting a malformed
// response — a server that cannot introduce itself cannot be smoke-tested.
func Handshake(ctx context.Context, c *Client) (ServerInfo, error) {
	result, err := c.Call(ctx, "initialize", map[string]any{
		"protocolVersion": ProtocolVersion,
		"capabilities":    map[string]any{},
		// version is required: FastMCP rejects clientInfo without it
		// with -32602 (verified against basic-memory 0.23.2's server).
		"clientInfo": map[string]any{"name": "brainbag-smoke", "version": ClientVersion},
	})
	if err != nil {
		return ServerInfo{}, fmt.Errorf("initialize: %w", err)
	}
	info, err := parseServerInfo(result)
	if err != nil {
		return ServerInfo{}, err
	}
	if err := c.Notify("notifications/initialized", nil); err != nil {
		return ServerInfo{}, fmt.Errorf("notifications/initialized: %w", err)
	}
	return info, nil
}

func parseServerInfo(result json.RawMessage) (ServerInfo, error) {
	var r struct {
		ServerInfo *struct {
			Name    string `json:"name"`
			Version string `json:"version"`
		} `json:"serverInfo"`
	}
	if err := json.Unmarshal(result, &r); err != nil {
		return ServerInfo{}, fmt.Errorf("malformed initialize result: %w", err)
	}
	if r.ServerInfo == nil || r.ServerInfo.Name == "" {
		return ServerInfo{}, fmt.Errorf("malformed initialize result: empty serverInfo")
	}
	return ServerInfo{Name: r.ServerInfo.Name, Version: r.ServerInfo.Version}, nil
}

// CallTool invokes an MCP tool and returns the joined text content of its
// result. Tool failures can arrive in-band (isError) — they surface as errors.
func CallTool(ctx context.Context, c *Client, name string, args map[string]any) (string, error) {
	result, err := c.Call(ctx, "tools/call", map[string]any{"name": name, "arguments": args})
	if err != nil {
		return "", fmt.Errorf("%s: %w", name, err)
	}
	var tr struct {
		IsError bool `json:"isError"`
		Content []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"content"`
	}
	if err := json.Unmarshal(result, &tr); err != nil {
		return "", fmt.Errorf("%s: malformed tools/call result: %w", name, err)
	}
	text := ""
	for _, part := range tr.Content {
		if part.Type == "text" {
			text += part.Text
		}
	}
	if tr.IsError {
		return text, fmt.Errorf("%s failed: %s", name, Truncate(text, 300))
	}
	return text, nil
}

// Truncate shortens s to n bytes for inclusion in error messages.
func Truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}
