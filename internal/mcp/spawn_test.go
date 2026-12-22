package mcp

import (
	"context"
	"runtime"
	"testing"
)

// The exec path is exercised against a sh-based fake so the real
// spawn → stdio → reap lifecycle runs in CI without uv.
func TestSpawnExecHandshake(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("fake server is a sh script")
	}
	script := `while IFS= read -r line; do
	case "$line" in
		*"\"initialize\""*) printf '%s\n' '{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2024-11-05","serverInfo":{"name":"Fake Memory","version":"1.0"}}}' ;;
	esac
done`
	client, err := Spawn([]string{"sh", "-c", script}, nil)
	if err != nil {
		t.Fatalf("spawn: %v", err)
	}
	defer client.Close()

	info, err := Handshake(context.Background(), client)
	if err != nil {
		t.Fatalf("handshake: %v", err)
	}
	if info.Name != "Fake Memory" {
		t.Fatalf("serverInfo.Name = %q, want Fake Memory", info.Name)
	}
}

func TestSpawnMissingBinary(t *testing.T) {
	if _, err := Spawn([]string{"definitely-not-a-real-binary-42"}, nil); err == nil {
		t.Fatal("expected error spawning a missing binary")
	}
}

func TestSpawnEmptyArgv(t *testing.T) {
	if _, err := Spawn(nil, nil); err == nil {
		t.Fatal("expected error for empty argv")
	}
}
