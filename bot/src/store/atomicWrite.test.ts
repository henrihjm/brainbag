import { promises as fs } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { atomicWriteFile } from './atomicWrite.js';

let dirsToClean: string[] = [];

async function makeDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(process.cwd(), 'tmp-test-atomic'));
  dirsToClean.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of dirsToClean)
    await fs.rm(dir, { recursive: true, force: true });
  dirsToClean = [];
});

describe('atomicWriteFile', () => {
  it('writes content exactly and leaves no temp files behind', async () => {
    const dir = await makeDir();
    const target = path.join(dir, 'note.md');
    await atomicWriteFile(target, '---\ntitle: x\n---\nbody\n');
    expect(await fs.readFile(target, 'utf8')).toBe(
      '---\ntitle: x\n---\nbody\n',
    );
    const remaining = await fs.readdir(dir);
    expect(remaining).toEqual(['note.md']);
  });

  it('overwrites existing content atomically', async () => {
    const dir = await makeDir();
    const target = path.join(dir, 'note.md');
    await fs.writeFile(target, 'old', 'utf8');
    await atomicWriteFile(target, 'new content');
    expect(await fs.readFile(target, 'utf8')).toBe('new content');
  });

  it('leaves no partial note when the rename step fails', async () => {
    const dir = await makeDir();
    const target = path.join(dir, 'note.md');
    const preExisting = path.join(dir, 'other.md');
    await fs.writeFile(preExisting, 'unrelated', 'utf8');

    const failingRename = async (): Promise<void> => {
      throw Object.assign(
        new Error('Injected ENOSPC: no space left on device'),
        { code: 'ENOSPC' },
      );
    };
    await expect(
      atomicWriteFile(target, 'half note', failingRename),
    ).rejects.toThrow(/ENOSPC/);

    // The target never appeared, and no temp file was left in the directory.
    const entries = await fs.readdir(dir);
    expect(entries).toEqual(['other.md']);
    await expect(fs.readFile(target, 'utf8')).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });
});
