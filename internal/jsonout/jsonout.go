// Package jsonout defines the single machine-readable output shape for every
// operational brainbag command (spec: "Uniform JSON" — one envelope per
// invocation, exactly one JSON value on stdout, upstream native JSON landing
// in Data verbatim).
package jsonout

import (
	"encoding/json"
	"fmt"
	"io"
)

// ErrInfo carries a failure's code, message, and optional fix hint.
type ErrInfo struct {
	Code    string `json:"code"`
	Message string `json:"message"`
	Hint    string `json:"hint,omitempty"`
}

// Envelope is the uniform --json payload. OK is the exit-code predictor:
// true on success, false whenever the command exits non-zero.
type Envelope struct {
	OK      bool     `json:"ok"`
	Command string   `json:"command"`
	Data    any      `json:"data,omitempty"`
	Error   *ErrInfo `json:"error,omitempty"`
}

// Print writes exactly one JSON value (newline-terminated) to w.
func Print(w io.Writer, e Envelope) error {
	data, err := json.Marshal(e)
	if err != nil {
		return fmt.Errorf("encode envelope: %w", err)
	}
	if _, err := fmt.Fprintln(w, string(data)); err != nil {
		return fmt.Errorf("write envelope: %w", err)
	}
	return nil
}

// Fail builds the ErrInfo for a failed envelope.
func Fail(code, message, hint string) *ErrInfo {
	return &ErrInfo{Code: code, Message: message, Hint: hint}
}
