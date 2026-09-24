import {
  mkdir,
  mkdtemp,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assertSafeRelativePath,
  listNotes,
  readNote,
  resolveVaultDir,
  uniquePath,
  VaultPathError,
} from "../src/vault.js";

describe("vault path safety", () => {
  it("rejects traversal, absolute paths, and NUL", () => {
    expect(() => assertSafeRelativePath("../escape", "folder")).toThrow(
      VaultPathError,
    );
    expect(() => assertSafeRelativePath("a/../../b", "folder")).toThrow(
      VaultPathError,
    );
    expect(() => assertSafeRelativePath("/etc/passwd", "folder")).toThrow(
      VaultPathError,
    );
    expect(() => assertSafeRelativePath("C:\\tmp", "folder")).toThrow(
      VaultPathError,
    );
    expect(() => assertSafeRelativePath("\\\\server\\share", "folder")).toThrow(
      VaultPathError,
    );
    expect(() => assertSafeRelativePath("a\0b", "folder")).toThrow(
      VaultPathError,
    );
    expect(() => assertSafeRelativePath("", "folder")).toThrow(VaultPathError);
    expect(() =>
      assertSafeRelativePath("captures/sub", "folder"),
    ).not.toThrow();
    expect(() =>
      assertSafeRelativePath("deep/nested/note.md", "note path"),
    ).not.toThrow();
  });

  it("refuses symlinked folders that escape the vault", async () => {
    const vault = await mkdtemp(join(tmpdir(), "serve-vault-"));
    const outside = await mkdtemp(join(tmpdir(), "serve-outside-"));
    try {
      await symlink(outside, join(vault, "link"));
      await expect(resolveVaultDir(vault, "link")).rejects.toThrow(
        VaultPathError,
      );
    } finally {
      await rm(vault, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("resolves a real folder inside the vault, creating it when missing", async () => {
    const vault = await mkdtemp(join(tmpdir(), "serve-vault-"));
    try {
      const { dir, vault: anchor } = await resolveVaultDir(
        vault,
        "captures/sub",
      );
      expect(anchor).toBe(vault);
      expect(dir).toBe(join(vault, "captures/sub"));
      await expect(
        resolveVaultDir(vault, "captures/sub"),
      ).resolves.toBeDefined();
    } finally {
      await rm(vault, { recursive: true, force: true });
    }
  });

  it("hands out suffix-colliding unique paths", async () => {
    const vault = await mkdtemp(join(tmpdir(), "serve-vault-"));
    try {
      await mkdir(vault, { recursive: true });
      await writeFile(join(vault, "ideas.md"), "x", "utf8");
      const second = await uniquePath(vault, "ideas");
      expect(second).toBe(join(vault, "ideas-2.md"));
      await writeFile(second, "x", "utf8");
      const third = await uniquePath(vault, "ideas");
      expect(third).toBe(join(vault, "ideas-3.md"));
      const free = await uniquePath(vault, "other");
      expect(free).toBe(join(vault, "other.md"));
    } finally {
      await rm(vault, { recursive: true, force: true });
    }
  });
});

describe("vault listing and reading", () => {
  let vault: string;

  beforeEach(async () => {
    vault = await mkdtemp(join(tmpdir(), "serve-list-"));
    await mkdir(join(vault, "notes/sub"), { recursive: true });
    await mkdir(join(vault, ".brainbag"), { recursive: true });
    await writeFile(
      join(vault, "notes/a.md"),
      '---\ntitle: "Alpha Note"\ntype: note\n---\n\nAlpha body.\n',
      "utf8",
    );
    await writeFile(
      join(vault, "notes/b.md"),
      "No frontmatter here.\n",
      "utf8",
    );
    await writeFile(join(vault, "notes/sub/c.md"), "Nested.\n", "utf8");
    await writeFile(join(vault, ".brainbag/hidden.md"), "Hidden.\n", "utf8");
    await writeFile(join(vault, "notes/sketch.txt"), "Not markdown.\n", "utf8");
    // b is the newest note; c is the middle one; a is the oldest.
    const times: Record<string, string> = {
      "notes/a.md": "2026-01-01T00:00:00Z",
      "notes/b.md": "2026-06-01T00:00:00Z",
      "notes/sub/c.md": "2026-03-01T00:00:00Z",
    };
    for (const [file, when] of Object.entries(times)) {
      const at = new Date(when);
      await utimes(join(vault, file), at, at);
    }
  });

  afterEach(async () => {
    await rm(vault, { recursive: true, force: true });
  });

  it("lists markdown notes newest first, skipping hidden and non-markdown files", async () => {
    const notes = await listNotes(vault);
    expect(notes.map((note) => note.path)).toEqual([
      "notes/b.md",
      "notes/sub/c.md",
      "notes/a.md",
    ]);
    expect(notes[0]?.title).toBe("b");
    expect(notes[2]?.title).toBe("Alpha Note");
    expect(notes[0]?.modified).toBe("2026-06-01T00:00:00.000Z");
  });

  it("reads a note with frontmatter split off the body", async () => {
    const note = await readNote(vault, "notes/a.md");
    expect(note).not.toBeNull();
    expect(note?.title).toBe("Alpha Note");
    expect(note?.markdown).toBe("\nAlpha body.\n");
    expect(note?.path).toBe("notes/a.md");
  });

  it("answers missing and escaped note paths with null", async () => {
    expect(await readNote(vault, "notes/absent.md")).toBeNull();
    // A symlink inside the vault pointing outside must not be readable.
    const outside = await mkdtemp(join(tmpdir(), "serve-outside-"));
    try {
      await writeFile(join(outside, "secret.md"), "secret", "utf8");
      await symlink(join(outside, "secret.md"), join(vault, "notes/evil.md"));
      expect(await readNote(vault, "notes/evil.md")).toBeNull();
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("rejects traversal note paths", async () => {
    await expect(readNote(vault, "../outside.md")).rejects.toThrow(
      VaultPathError,
    );
  });

  it("does not read non-markdown paths", async () => {
    expect(await readNote(vault, "notes/sketch.txt")).toBeNull();
  });
});
