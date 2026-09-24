// In-process mock of the basic-memory MCP server for unit tests: a real child
// process speaking newline-delimited JSON-RPC 2.0 over stdio, so the client's
// spawn/line-buffering/pending-request plumbing is exercised end to end.
//
// Usage: node mockMcpServer.mjs [--mode=<mode>] [--delay=<ms>] [--capture=<file>]
//
// Modes:
//   happy (default)        - answers every request normally
//   tool-error             - every tools/call gets a JSON-RPC error response
//   tool-is-error          - every tools/call returns result.isError=true
//   write-conflict         - write_note returns the FastMCP-wrapped duplicate-title
//                            conflict (action:"conflict", error, existing permalink)
//   write-error            - write_note returns a server error with no usable permalink
//   edit-digest            - edit_note returns the real server's Markdown digest
//                            (spaced filename, structuredContent.result is a string)
//   exit-immediately       - exits nonzero on initialize, before responding
//   exit-midrequest        - exits nonzero on tools/call, before responding
//   exit-after-first-tool  - answers the first tools/call, then exits
//   slow                   - delays every response by --delay ms
//
// --capture=<file> appends every received request line (one JSON per line)
// before responding, so tests can assert exactly what went over the wire.

import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

function argValue(name) {
  const prefix = `--${name}=`;
  const arg = process.argv.find((a) => a.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : undefined;
}

const mode = argValue('mode') ?? 'happy';
const delay = Number(argValue('delay') ?? '0');
const capturePath = argValue('capture');

function capture(line) {
  if (capturePath) {
    // Synchronous so the response is only sent after the line is on disk.
    appendFileSync(capturePath, `${line}\n`);
  }
}

function respond(message) {
  const write = () => process.stdout.write(`${JSON.stringify(message)}\n`);
  if (delay > 0) {
    setTimeout(write, delay);
  } else {
    write();
  }
}

// The real server (FastMCP, `_meta.fastmcp.wrap_result`) nests the tool's own
// payload under structuredContent.result — mirror that shape for every result.
function textResult(structured) {
  return {
    _meta: { fastmcp: { wrap_result: true } },
    content: [{ type: 'text', text: JSON.stringify(structured) }],
    structuredContent: { result: structured },
    isError: false,
  };
}

function toolResult(tool, args) {
  const stem = String(args.title ?? 'note')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  if (tool === 'write_note' && mode === 'write-conflict') {
    // What the real server returns for a duplicate title: the existing note's
    // permalink (unprefixed) with a conflict marker, inside the wrap envelope.
    return textResult({
      title: args.title ?? '',
      permalink: `insights/${stem}`,
      file_path: null,
      checksum: null,
      action: 'conflict',
      error: 'NOTE_ALREADY_EXISTS',
    });
  }
  if (tool === 'write_note' && mode === 'write-error') {
    return textResult({
      title: args.title ?? '',
      permalink: '',
      file_path: null,
      checksum: null,
      action: 'error',
      error: 'WRITE_REJECTED',
    });
  }
  if (tool === 'edit_note' && mode === 'edit-digest') {
    const digest = [
      '# Edited note (append)',
      'project: main',
      'file_path: insights/Auth backoff policy.md',
      'permalink: main/insights/auth-rate-limiting',
      'checksum: unknown',
      'operation: Added 3 lines to end of note',
    ].join('\n');
    return {
      _meta: { fastmcp: { wrap_result: true } },
      content: [{ type: 'text', text: digest }],
      structuredContent: { result: digest },
      isError: false,
    };
  }
  if (tool === 'search_notes') {
    return textResult({
      results: [
        {
          title: 'Auth rate limiting',
          permalink: 'auth-rate-limiting',
          content:
            'We rate limit login attempts.\n- [decision] Token bucket over fixed window\n- [tech] Redis-backed counters\n- plain line, not an observation',
          matched_chunk: 'We rate limit login attempts.',
          file_path: 'engineering/auth-rate-limiting.md',
          updated_at: '2026-09-01T10:00:00Z',
          score: 0.92,
        },
      ],
      current_page: 1,
      page_size: args.page_size ?? 10,
      total: 1,
      has_more: false,
    });
  }
  if (tool === 'write_note') {
    const directory = typeof args.directory === 'string' ? args.directory : '';
    return textResult({
      title: args.title ?? '',
      permalink: stem,
      file_path: directory ? `${directory}/${stem}.md` : `${stem}.md`,
      checksum: 'abc123',
      action: 'created',
    });
  }
  if (tool === 'edit_note') {
    return textResult({
      file_path: 'engineering/auth-rate-limiting.md',
      permalink: 'auth-rate-limiting',
      action: 'appended',
    });
  }
  if (tool === 'recent_activity') {
    return textResult([
      { title: 'Auth rate limiting', permalink: 'auth-rate-limiting', updated_at: '2026-09-01T10:00:00Z' },
      { title: 'Store conventions', permalink: 'store-conventions', updated_at: '2026-08-30T08:00:00Z' },
    ]);
  }
  return {
    content: [{ type: 'text', text: `unknown tool: ${tool}` }],
    isError: true,
  };
}

let toolCallCount = 0;

const rl = createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  capture(trimmed);
  let message;
  try {
    message = JSON.parse(trimmed);
  } catch {
    return;
  }

  if (message.method === 'initialize') {
    if (mode === 'exit-immediately') {
      process.stderr.write('mock: simulated startup failure\n');
      process.exit(1);
    }
    respond({
      jsonrpc: '2.0',
      id: message.id,
      result: {
        protocolVersion: message.params?.protocolVersion ?? '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'basic-memory', version: '0.23.2-test' },
      },
    });
    return;
  }

  if (message.method === 'tools/call') {
    if (mode === 'exit-midrequest') {
      process.exit(1);
    }
    const tool = message.params?.name;
    if (mode === 'tool-error') {
      respond({
        jsonrpc: '2.0',
        id: message.id,
        error: { code: -32000, message: `tool boom: ${tool}` },
      });
      return;
    }
    if (mode === 'tool-is-error') {
      respond({
        jsonrpc: '2.0',
        id: message.id,
        result: {
          content: [{ type: 'text', text: 'The note already exists — pass overwrite=True.' }],
          isError: true,
        },
      });
      return;
    }
    toolCallCount += 1;
    const payload = {
      jsonrpc: '2.0',
      id: message.id,
      result: toolResult(tool, message.params?.arguments ?? {}),
    };
    if (mode === 'exit-after-first-tool' && toolCallCount === 1) {
      // Answer once, then die — the next request must transparently respawn.
      process.stdout.write(`${JSON.stringify(payload)}\n`, () => process.exit(1));
      return;
    }
    respond(payload);
    return;
  }
});
