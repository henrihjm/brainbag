// Package mcp implements the minimal JSON-RPC-over-stdio MCP client the
// smoke test needs: send an initialize handshake, call tools, tolerate the
// log noise basic-memory prints on stdout, and time out cleanly when the
// server never answers (a first resolve may download packages).
//
// The client is strictly sequential: one request in flight at a time, which
// is all the smoke flow requires. A call that times out poisons the client —
// close it and start over.
package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"sync"
)

// Transport is the client's byte-level connection to a server process.
// ReadLine returns the next stdout line without its trailing newline; the
// terminal error (io.EOF after the server exits) ends the stream.
type Transport interface {
	ReadLine() (string, error)
	Write(p []byte) (int, error)
	Close() error
}

// Client speaks newline-delimited JSON-RPC 2.0 over a Transport.
type Client struct {
	t      Transport
	nextID int
	lines  chan lineOrErr
	closed chan struct{}
	once   sync.Once
}

type lineOrErr struct {
	line string
	err  error
}

// NewClient wraps a connected Transport and starts reading the server's
// stdout in the background.
func NewClient(t Transport) *Client {
	c := &Client{
		t:      t,
		nextID: 1,
		lines:  make(chan lineOrErr, 1),
		closed: make(chan struct{}),
	}
	go c.pump()
	return c
}

// pump forwards response objects to Call; everything else on stdout — empty
// lines, log noise, server notifications (no id) — is dropped here.
func (c *Client) pump() {
	for {
		line, err := c.t.ReadLine()
		if line != "" {
			// Deliver only things shaped like responses: an error, or a
			// result that echoes a request id. Notifications carry no id
			// and no result; non-JSON lines are log noise.
			var resp response
			if json.Unmarshal([]byte(line), &resp) == nil &&
				!(resp.Error == nil && (len(resp.ID) == 0 || len(resp.Result) == 0)) {
				c.deliver(lineOrErr{line: line})
			}
		}
		if err != nil {
			c.deliver(lineOrErr{err: err})
			return
		}
	}
}

// deliver sends to Call without blocking forever: once Close runs, the pump
// must exit even if no call is waiting to receive.
func (c *Client) deliver(le lineOrErr) {
	select {
	case c.lines <- le:
	case <-c.closed:
	}
}

// response is the subset of a JSON-RPC response the client cares about. The
// id is kept raw so any scalar type a server echoes back still matches.
type response struct {
	ID     json.RawMessage `json:"id,omitempty"`
	Result json.RawMessage `json:"result,omitempty"`
	Error  *rpcError       `json:"error,omitempty"`
}

type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

func (e *rpcError) Error() string {
	return fmt.Sprintf("mcp error %d: %s", e.Code, e.Message)
}

// Call sends a request and returns the raw result of the matching response.
// Non-matching response ids are skipped; a response with neither result nor
// error is rejected as malformed.
func (c *Client) Call(ctx context.Context, method string, params any) (json.RawMessage, error) {
	id := c.nextID
	c.nextID++
	req, err := json.Marshal(request{JSONRPC: "2.0", ID: id, Method: method, Params: params})
	if err != nil {
		return nil, fmt.Errorf("encode %s request: %w", method, err)
	}
	if _, err := c.t.Write(append(req, '\n')); err != nil {
		return nil, fmt.Errorf("send %s request: %w", method, err)
	}
	want := strconv.Itoa(id)
	for {
		select {
		case <-ctx.Done():
			return nil, fmt.Errorf("%s: %w (budget exhausted — a first resolve may be downloading packages)", method, ctx.Err())
		case <-c.closed:
			return nil, fmt.Errorf("%s: client closed", method)
		case le := <-c.lines:
			if le.err != nil {
				return nil, fmt.Errorf("%s: read response: %w", method, le.err)
			}
			var resp response
			if err := json.Unmarshal([]byte(le.line), &resp); err != nil {
				continue // pump filters these; defensive
			}
			if resp.Error != nil {
				return nil, resp.Error
			}
			if string(resp.ID) != want {
				continue // foreign id: impossible in sequential use, skip
			}
			return resp.Result, nil
		}
	}
}

// Notify sends a notification (no id, no response expected).
func (c *Client) Notify(method string, params any) error {
	req, err := json.Marshal(notification{JSONRPC: "2.0", Method: method, Params: params})
	if err != nil {
		return fmt.Errorf("encode %s notification: %w", method, err)
	}
	if _, err := c.t.Write(append(req, '\n')); err != nil {
		return fmt.Errorf("send %s notification: %w", method, err)
	}
	return nil
}

// Close tears down the transport once. Pending and future calls fail with
// "client closed".
func (c *Client) Close() error {
	var err error
	c.once.Do(func() {
		close(c.closed)
		err = c.t.Close()
	})
	return err
}

type request struct {
	JSONRPC string `json:"jsonrpc"`
	ID      int    `json:"id"`
	Method  string `json:"method"`
	Params  any    `json:"params,omitempty"`
}

type notification struct {
	JSONRPC string `json:"jsonrpc"`
	Method  string `json:"method"`
	Params  any    `json:"params,omitempty"`
}

func trimEOL(s string) string {
	if len(s) > 0 && s[len(s)-1] == '\n' {
		s = s[:len(s)-1]
	}
	if len(s) > 0 && s[len(s)-1] == '\r' {
		s = s[:len(s)-1]
	}
	return s
}
