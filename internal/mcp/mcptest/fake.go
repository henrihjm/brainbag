// Package mcptest provides a scripted in-process MCP server for hermetic
// tests of MCP clients: no subprocess, no uv, no network.
package mcptest

import (
	"bufio"
	"encoding/json"
	"io"
	"strings"
	"sync"

	"github.com/henrihjm/brainbag/internal/mcp"
)

// Fake records requests and serves responses scripted by a Handler.
type Fake struct {
	mu       sync.Mutex
	received []string
}

// Requests returns a copy of every request line the fake has received.
func (f *Fake) Requests() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.received...)
}

// Handler receives each request line and a respond func for the answer.
// Not responding simulates a hung server.
type Handler func(line string, respond func(line string))

// Request is a parsed client request; Tool is non-empty for tools/call.
type Request struct {
	ID        *int
	Method    string
	Tool      string
	Arguments map[string]any
}

// ParseRequest decodes a request line; unmatched fields stay zero.
func ParseRequest(line string) Request {
	var wire struct {
		ID     *int   `json:"id"`
		Method string `json:"method"`
		Params struct {
			Name      string         `json:"name"`
			Arguments map[string]any `json:"arguments"`
		} `json:"params"`
	}
	_ = json.Unmarshal([]byte(line), &wire)
	return Request{ID: wire.ID, Method: wire.Method, Tool: wire.Params.Name, Arguments: wire.Params.Arguments}
}

// Respond builds a result response line for a parsed request.
func Respond(req Request, result string) string {
	if req.ID == nil {
		return ""
	}
	id, _ := json.Marshal(*req.ID)
	return `{"jsonrpc":"2.0","id":` + string(id) + `,"result":` + result + `}`
}

// RespondText builds a tools/call result whose single text part is text.
func RespondText(req Request, text string) string {
	parts, _ := json.Marshal([]map[string]string{{"type": "text", "text": text}})
	return Respond(req, `{"content":`+string(parts)+`}`)
}

// NewClient connects an mcp.Client to a scripted fake server over pipes.
func NewClient(handler Handler) (*mcp.Client, *Fake) {
	reqR, reqW := io.Pipe()   // client writes → server reads
	respR, respW := io.Pipe() // server writes → client reads
	fake := &Fake{}

	go func() {
		scanner := bufio.NewScanner(reqR)
		for scanner.Scan() {
			line := scanner.Text()
			fake.mu.Lock()
			fake.received = append(fake.received, line)
			fake.mu.Unlock()
			handler(line, func(out string) {
				respW.Write([]byte(out + "\n")) //nolint:errcheck — client-side failures surface in the client under test
			})
		}
		respW.CloseWithError(io.EOF)
	}()

	t := &pipeTransport{in: reqW, out: bufio.NewReader(respR), other: reqR, outWriter: respW}
	return mcp.NewClient(t), fake
}

// pipeTransport adapts the pipe pair to mcp.Transport.
type pipeTransport struct {
	in        io.WriteCloser
	out       *bufio.Reader
	other     *io.PipeReader
	outWriter *io.PipeWriter
}

func (t *pipeTransport) ReadLine() (string, error) {
	line, err := t.out.ReadString('\n')
	if err != nil && line == "" {
		return "", err
	}
	return strings.TrimRight(line, "\r\n"), nil
}

func (t *pipeTransport) Write(p []byte) (int, error) { return t.in.Write(p) }

func (t *pipeTransport) Close() error {
	t.other.CloseWithError(io.EOF) //nolint:errcheck — unblocks the fake server's read
	t.in.Close()                   //nolint:errcheck
	t.outWriter.CloseWithError(io.EOF)
	return nil
}
