package mcp

import "testing"

// Internal tests for unexported client internals. (The client behavior tests
// live in client_test.go, package mcp_test, so they can use the mcptest fake
// without an import cycle.)

func TestCappedBufferKeepsTail(t *testing.T) {
	cb := &cappedBuffer{limit: 10}
	cb.Write([]byte("0123456789ABCDEF")) //nolint:errcheck — memory buffer
	if got := cb.String(); got != "6789ABCDEF" {
		t.Fatalf("cappedBuffer keeps tail: got %q", got)
	}
}
