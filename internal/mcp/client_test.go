// External test package: it uses the mcptest fake, which itself imports the
// mcp package — an internal test file here would create an import cycle.
package mcp_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/henrihjm/brainbag/internal/mcp"
	"github.com/henrihjm/brainbag/internal/mcp/mcptest"
)

func TestHandshakeHappyPath(t *testing.T) {
	initialized := make(chan struct{}, 1)
	client, fake := mcptest.NewClient(func(line string, respond func(string)) {
		req := mcptest.ParseRequest(line)
		switch req.Method {
		case "initialize":
			respond(mcptest.Respond(req, `{"protocolVersion":"2024-11-05","serverInfo":{"name":"Fake Memory","version":"1.2.3"}}`))
		case "notifications/initialized":
			initialized <- struct{}{}
		}
	})
	defer client.Close()

	info, err := mcp.Handshake(context.Background(), client)
	if err != nil {
		t.Fatalf("handshake: %v", err)
	}
	if info.Name != "Fake Memory" || info.Version != "1.2.3" {
		t.Fatalf("serverInfo = %+v, want Fake Memory 1.2.3", info)
	}
	select {
	case <-initialized:
	case <-time.After(2 * time.Second):
		t.Fatal("notifications/initialized was never sent")
	}
	if len(fake.Requests()) < 2 {
		t.Fatalf("expected at least 2 request lines, got %q", fake.Requests())
	}
}

func TestHandshakeMalformedResponseRejected(t *testing.T) {
	client, _ := mcptest.NewClient(func(line string, respond func(string)) {
		// Well-formed JSON, but no serverInfo — must be rejected.
		req := mcptest.ParseRequest(line)
		respond(mcptest.Respond(req, `{"protocolVersion":"2024-11-05"}`))
	})
	defer client.Close()

	if _, err := mcp.Handshake(context.Background(), client); err == nil {
		t.Fatal("expected error for initialize result without serverInfo")
	}
}

func TestCallTimeoutFiresClean(t *testing.T) {
	client, _ := mcptest.NewClient(func(line string, respond func(string)) {
		// Never responds.
	})
	defer client.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	start := time.Now()
	if _, err := client.Call(ctx, "initialize", map[string]any{}); err == nil {
		t.Fatal("expected timeout error")
	} else if !strings.Contains(err.Error(), "context deadline exceeded") {
		t.Fatalf("expected deadline error, got %v", err)
	}
	if elapsed := time.Since(start); elapsed > 2*time.Second {
		t.Fatalf("timeout did not fire clean: took %s", elapsed)
	}
}

func TestCallLogNoiseTolerated(t *testing.T) {
	client, _ := mcptest.NewClient(func(line string, respond func(string)) {
		req := mcptest.ParseRequest(line)
		if req.Method != "initialize" {
			return
		}
		// Noise of every tolerated shape, then the answer.
		respond("noise") //nolint:errcheck — emitted before the real response
		respond("")
		respond(`{"jsonrpc":"2.0","method":"notifications/message","params":{"level":"info"}}`)
		respond(`{"jsonrpc":"2.0","id":1}`) // id-only: neither result nor error
		respond(mcptest.Respond(req, `{"protocolVersion":"2024-11-05","serverInfo":{"name":"Fake Memory"}}`))
	})
	defer client.Close()

	if _, err := mcp.Handshake(context.Background(), client); err != nil {
		t.Fatalf("handshake should tolerate noise: %v", err)
	}
}

func TestCallRPCErrorSurfaced(t *testing.T) {
	client, _ := mcptest.NewClient(func(line string, respond func(string)) {
		respond(`{"jsonrpc":"2.0","id":1,"error":{"code":-32601,"message":"no such tool"}}`)
	})
	defer client.Close()

	if _, err := client.Call(context.Background(), "tools/call", map[string]any{}); err == nil ||
		!strings.Contains(err.Error(), "-32601") || !strings.Contains(err.Error(), "no such tool") {
		t.Fatalf("expected rpc error surfaced, got %v", err)
	}
}
