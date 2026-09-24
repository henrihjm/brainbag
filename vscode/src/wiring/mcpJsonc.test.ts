import { describe, expect, it } from 'vitest';
import { BASIC_MEMORY_SERVER_ENTRY as ENTRY } from './wire';
import { mergeJsoncValue, parseLoose, renderFreshDocument, valueContains } from './mcpJsonc';
import { USER_MCP_PATH, WORKSPACE_MCP_PATH } from './wire';

const WORKSPACE_PATH = [...WORKSPACE_MCP_PATH];
const USER_PATH = [...USER_MCP_PATH];

/** A workspace mcp.json the way a real user has one: comments, another server. */
const FIXTURE_A = `{
  // Copilot's own search helper
  "perplexity": {
    "command": "npx",
    "args": ["-y", "@perplexity/mcp"]
  },
  "servers": {
    "github": {
      "command": "docker",
      "args": ["run", "ghcr.io/github-mcp"]
    }
  }
}`;

const FIXTURE_A_RESULT = `{
  // Copilot's own search helper
  "perplexity": {
    "command": "npx",
    "args": ["-y", "@perplexity/mcp"]
  },
  "servers": {
    "github": {
      "command": "docker",
      "args": ["run", "ghcr.io/github-mcp"]
    },
    "basic-memory": {
      "command": "uvx",
      "args": [
        "--prerelease=allow",
        "basic-memory",
        "mcp"
      ]
    }
  }
}`;

/** A user settings.json: unrelated settings and a comment to preserve. */
const FIXTURE_USER = `{
  // editor taste
  "editor.fontSize": 12,
  "mcp": {
    "servers": {
      "context7": {
        "command": "npx",
        "args": ["-y", "@context7/mcp"]
      }
    }
  }
}`;

describe('mergeJsoncValue — workspace .vscode/mcp.json', () => {
  it('inserts the basic-memory block beside an unrelated server, keeping comments and bytes', () => {
    const result = mergeJsoncValue(FIXTURE_A, WORKSPACE_PATH, ENTRY);

    expect(result.status).toBe('updated');
    // Comments and the unrelated server survive byte-for-byte.
    expect(result.next).toContain("// Copilot's own search helper");
    expect(result.next).toContain('"perplexity"');
    expect(result.next).toBe(FIXTURE_A_RESULT);

    const parsed = parseLoose(result.next) as { servers: Record<string, unknown> };
    expect(parsed.servers['basic-memory']).toEqual({
      command: 'uvx',
      args: ['--prerelease=allow', 'basic-memory', 'mcp'],
    });
    expect(parsed.servers.github).toEqual({
      command: 'docker',
      args: ['run', 'ghcr.io/github-mcp'],
    });
  });

  it('is a byte-for-byte no-op on the second run', () => {
    const first = mergeJsoncValue(FIXTURE_A, WORKSPACE_PATH, ENTRY);
    expect(first.status).toBe('updated');

    const second = mergeJsoncValue(first.next, WORKSPACE_PATH, ENTRY);
    expect(second.status).toBe('unchanged');
    expect(second.next).toBe(first.next);
  });

  it('treats an existing block with extra user keys (e.g. "type": "stdio") as wired', () => {
    const text = `{
  "servers": {
    "basic-memory": {
      "command": "uvx",
      "args": ["--prerelease=allow", "basic-memory", "mcp"],
      "type": "stdio"
    }
  }
}`;
    const result = mergeJsoncValue(text, WORKSPACE_PATH, ENTRY);
    expect(result.status).toBe('unchanged');
    expect(result.next).toBe(text);
  });

  it('flags an existing block that lacks the mandatory --prerelease flag', () => {
    const text = `{
  "servers": {
    "basic-memory": {
      "command": "uvx",
      "args": ["basic-memory", "mcp"]
    }
  }
}`;
    const result = mergeJsoncValue(text, WORKSPACE_PATH, ENTRY);
    expect(result.status).toBe('conflict');
    expect(result.reason).toContain('different settings');
    expect(result.next).toBe(text);
  });

  it('creates the servers object when the file has other top-level keys only', () => {
    const text = `{\n  "enableAllTools": true\n}`;
    const result = mergeJsoncValue(text, WORKSPACE_PATH, ENTRY);
    expect(result.status).toBe('updated');

    const parsed = parseLoose(result.next) as { enableAllTools: boolean; servers: Record<string, unknown> };
    expect(parsed.enableAllTools).toBe(true);
    expect(parsed.servers['basic-memory']).toEqual(ENTRY);
    // Third run on the created file — idempotent.
    expect(mergeJsoncValue(result.next, WORKSPACE_PATH, ENTRY).status).toBe('unchanged');
  });

  it('renders a fresh document for an empty file', () => {
    const result = mergeJsoncValue('', WORKSPACE_PATH, ENTRY);
    expect(result.status).toBe('updated');
    expect(result.next).toBe(
      `{
  "servers": {
    "basic-memory": {
      "command": "uvx",
      "args": [
        "--prerelease=allow",
        "basic-memory",
        "mcp"
      ]
    }
  }
}\n`,
    );
    expect(mergeJsoncValue(result.next, WORKSPACE_PATH, ENTRY).status).toBe('unchanged');
  });

  it('renders a fresh document for a comment-only file', () => {
    const result = mergeJsoncValue('// nothing here yet\n', WORKSPACE_PATH, ENTRY);
    expect(result.status).toBe('updated');
    expect(parseLoose(result.next)).toEqual({
      servers: { 'basic-memory': ENTRY },
    });
  });

  it('fills an inline empty object inline', () => {
    const result = mergeJsoncValue('{}', WORKSPACE_PATH, ENTRY);
    expect(result.status).toBe('updated');
    expect(parseLoose(result.next)).toEqual({ servers: { 'basic-memory': ENTRY } });
  });

  it('tolerates trailing commas', () => {
    const text = `{
  "servers": {
    "github": { "command": "docker" },
  }
}`;
    const result = mergeJsoncValue(text, WORKSPACE_PATH, ENTRY);
    expect(result.status).toBe('updated');
    const parsed = parseLoose(result.next) as { servers: Record<string, unknown> };
    expect(Object.keys(parsed.servers).sort()).toEqual(['basic-memory', 'github']);
  });

  it('tolerates block comments and single-quoted strings', () => {
    const text = `{
  /* block comment stays */
  'servers': {
    'github': { 'command': 'docker' }
  }
}`;
    const result = mergeJsoncValue(text, WORKSPACE_PATH, ENTRY);
    expect(result.status).toBe('updated');
    expect(result.next).toContain('/* block comment stays */');
    const parsed = parseLoose(result.next) as { servers: Record<string, unknown> };
    expect(parsed.servers['basic-memory']).toEqual(ENTRY);
  });
});

describe('mergeJsoncValue — user settings.json (--user variant)', () => {
  it('merges under mcp.servers, preserving comments and unrelated settings', () => {
    const result = mergeJsoncValue(FIXTURE_USER, USER_PATH, ENTRY);

    expect(result.status).toBe('updated');
    expect(result.next).toContain('// editor taste');
    expect(result.next).toContain('"editor.fontSize": 12');
    expect(result.next).toContain('"context7"');

    const parsed = parseLoose(result.next) as { mcp: { servers: Record<string, unknown> } };
    expect(parsed.mcp.servers['basic-memory']).toEqual(ENTRY);

    // Second run — no change.
    const second = mergeJsoncValue(result.next, USER_PATH, ENTRY);
    expect(second.status).toBe('unchanged');
    expect(second.next).toBe(result.next);
  });

  it('creates the whole mcp chain when absent from settings', () => {
    const text = `{\n  "window.zoomLevel": 1\n}`;
    const result = mergeJsoncValue(text, USER_PATH, ENTRY);
    expect(result.status).toBe('updated');
    expect(parseLoose(result.next)).toEqual({
      'window.zoomLevel': 1,
      mcp: { servers: { 'basic-memory': ENTRY } },
    });
  });

  it('refuses to touch a settings file whose mcp key is not an object', () => {
    const text = `{\n  "mcp": "oops"\n}`;
    const result = mergeJsoncValue(text, USER_PATH, ENTRY);
    expect(result.status).toBe('conflict');
    expect(result.reason).toContain("'mcp' is not an object");
    expect(result.next).toBe(text);
  });
});

describe('mergeJsoncValue — malformed input', () => {
  it('reports a parse error with an offset and writes nothing', () => {
    const text = `{\n  "servers": {\n    "github": ----\n  }\n}`;
    const result = mergeJsoncValue(text, WORKSPACE_PATH, ENTRY);
    expect(result.status).toBe('malformed');
    expect(result.next).toBe(text);
    expect(result.reason).toMatch(/at character/);
  });

  it('reports an unterminated string calmly', () => {
    const result = mergeJsoncValue('{ "servers": "unterminated }', WORKSPACE_PATH, ENTRY);
    expect(result.status).toBe('malformed');
    expect(result.next).toBe('{ "servers": "unterminated }');
  });
});

describe('valueContains (subset semantics)', () => {
  it('matches exact and superset objects, rejects divergent arrays', () => {
    expect(valueContains({ command: 'uvx', args: ['a', 'b'] }, ENTRY)).toBe(false);
    expect(valueContains(ENTRY, ENTRY)).toBe(true);
    expect(
      valueContains({ ...ENTRY, type: 'stdio' }, ENTRY),
      'extra keys are tolerated',
    ).toBe(true);
    expect(
      valueContains({ command: 'uvx', args: ['--prerelease=allow', 'basic-memory', 'mcp', 'extra'] }, ENTRY),
      'an extra arg changes the command — not a match',
    ).toBe(false);
  });
});

describe('renderFreshDocument', () => {
  it('nests the path and ends with a newline', () => {
    expect(renderFreshDocument(['a', 'b'], { c: 1 })).toBe(
      `{
  "a": {
    "b": {
      "c": 1
    }
  }
}\n`,
    );
  });
});
