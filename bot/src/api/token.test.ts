import { promises as fs } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadOrCreateToken, tokenMatches, TokenError } from './token.js';

describe('loadOrCreateToken', () => {
  it('generates a token on first run with owner-only permissions', async () => {
    const dir = await fs.mkdtemp(path.join(process.cwd(), 'tmp-test-token'));
    const tokenFile = path.join(dir, 'nested', 'api-token');
    const token = await loadOrCreateToken(tokenFile);
    expect(token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    const stat = await fs.stat(tokenFile);
    expect(stat.mode & 0o777).toBe(0o600);
    await fs.rm(dir, { recursive: true });
  });

  it('reuses an existing token and re-tightens loose permissions', async () => {
    const dir = await fs.mkdtemp(path.join(process.cwd(), 'tmp-test-token'));
    const tokenFile = path.join(dir, 'api-token');
    await fs.writeFile(tokenFile, 'stored-token\n', { mode: 0o644 });
    const token = await loadOrCreateToken(tokenFile);
    expect(token).toBe('stored-token');
    const stat = await fs.stat(tokenFile);
    expect(stat.mode & 0o777).toBe(0o600);
    await fs.rm(dir, { recursive: true });
  });

  it('refuses an empty token file with a plain-language error', async () => {
    const dir = await fs.mkdtemp(path.join(process.cwd(), 'tmp-test-token'));
    const tokenFile = path.join(dir, 'api-token');
    await fs.writeFile(tokenFile, '   \n', 'utf8');
    await expect(loadOrCreateToken(tokenFile)).rejects.toBeInstanceOf(
      TokenError,
    );
    await fs.rm(dir, { recursive: true });
  });
});

describe('tokenMatches', () => {
  it('accepts the exact stored token and rejects wrong ones', () => {
    expect(tokenMatches('correct-token', 'correct-token')).toBe(true);
    expect(tokenMatches('wrong-token', 'correct-token')).toBe(false);
    expect(tokenMatches('', 'correct-token')).toBe(false);
    expect(tokenMatches('correct-token', '')).toBe(false);
  });
});
