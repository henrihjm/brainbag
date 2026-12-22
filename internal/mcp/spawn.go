package mcp

import (
	"bufio"
	"fmt"
	"io"
	"os"
	"os/exec"
	"sync"
	"time"
)

// Spawn starts argv as a child process and returns a Client over its stdio.
// extraEnv is appended to the parent environment (the smoke test's isolation
// overrides ride on it).
func Spawn(argv []string, extraEnv []string) (*Client, error) {
	t, err := newExecTransport(argv, extraEnv)
	if err != nil {
		return nil, err
	}
	return NewClient(t), nil
}

// CmdSpawner implements smoke's Spawner with real subprocesses. It exists as
// a named type so callers can pass it where a Spawner interface is expected.
type CmdSpawner struct{}

// Spawn starts argv as a child process and returns a Client over its stdio.
func (CmdSpawner) Spawn(argv []string, extraEnv []string) (*Client, error) {
	return Spawn(argv, extraEnv)
}

type execTransport struct {
	cmd    *exec.Cmd
	stdin  io.WriteCloser
	stdout *bufio.Reader
	stderr *cappedBuffer
	wait   sync.Once
}

func newExecTransport(argv []string, extraEnv []string) (*execTransport, error) {
	if len(argv) == 0 {
		return nil, fmt.Errorf("spawn: empty argv")
	}
	cmd := exec.Command(argv[0], argv[1:]...)
	cmd.Env = append(os.Environ(), extraEnv...)
	stderr := &cappedBuffer{limit: 8 << 10}
	cmd.Stderr = stderr

	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, fmt.Errorf("spawn %s: stdin pipe: %w", argv[0], err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, fmt.Errorf("spawn %s: stdout pipe: %w", argv[0], err)
	}
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("spawn %s: %w (stderr: %s)", argv[0], err, stderr.String())
	}
	return &execTransport{
		cmd:    cmd,
		stdin:  stdin,
		stdout: bufio.NewReaderSize(stdout, 64<<10),
		stderr: stderr,
	}, nil
}

func (t *execTransport) ReadLine() (string, error) {
	line, err := t.stdout.ReadString('\n')
	if err != nil && line == "" {
		return "", fmt.Errorf("read server stdout: %w (stderr: %s)", err, t.stderr.String())
	}
	return trimEOL(line), nil
}

func (t *execTransport) Write(p []byte) (int, error) {
	n, err := t.stdin.Write(p)
	if err != nil {
		return n, fmt.Errorf("write server stdin: %w (stderr: %s)", err, t.stderr.String())
	}
	return n, nil
}

// Close signals the server via stdin EOF, then reaps it — killing after a
// grace period if it ignores EOF, so a hung server cannot leak the run.
func (t *execTransport) Close() error {
	var closeErr error
	t.wait.Do(func() {
		if err := t.stdin.Close(); err != nil {
			closeErr = err
		}
		done := make(chan struct{})
		go func() {
			_ = t.cmd.Wait()
			close(done)
		}()
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			if t.cmd.Process != nil {
				_ = t.cmd.Process.Kill()
			}
			<-done
		}
	})
	return closeErr
}

// cappedBuffer keeps the most recent bytes up to its limit, so a chatty
// server's stderr can be quoted in errors without unbounded memory.
type cappedBuffer struct {
	mu    sync.Mutex
	buf   []byte
	limit int
}

func (c *cappedBuffer) Write(p []byte) (int, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.buf = append(c.buf, p...)
	if over := len(c.buf) - c.limit; over > 0 {
		c.buf = c.buf[over:]
	}
	return len(p), nil
}

func (c *cappedBuffer) String() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return string(c.buf)
}
