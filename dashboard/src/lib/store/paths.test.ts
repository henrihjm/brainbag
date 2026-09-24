import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { resolveInsideStore } from "./paths";
import { StoreError } from "./errors";

const tmpRoots: string[] = [];

afterAll(() => {
  for (const root of tmpRoots) fs.rmSync(root, { recursive: true, force: true });
});

function makeStore(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "paths-test-"));
  tmpRoots.push(root);
  fs.mkdirSync(path.join(root, "sub"), { recursive: true });
  fs.writeFileSync(path.join(root, "sub", "note.md"), "---\ntitle: Note\n---\n");
  return root;
}

function expectOutsideStore(root: string, relativePath: string): void {
  try {
    resolveInsideStore(root, relativePath);
    throw new Error(`expected PATH_OUTSIDE_STORE for ${relativePath}`);
  } catch (e) {
    expect(e).toBeInstanceOf(StoreError);
    expect((e as StoreError).code).toBe("PATH_OUTSIDE_STORE");
  }
}

describe("resolveInsideStore — traversal attempts", () => {
  it("accepts plain store-relative paths", () => {
    const root = makeStore();
    expect(resolveInsideStore(root, "sub/note.md")).toBe(path.join(root, "sub", "note.md"));
    expect(resolveInsideStore(root, "note.md")).toBe(path.join(root, "note.md"));
  });

  it("rejects ../ traversal out of the store", () => {
    const root = makeStore();
    expectOutsideStore(root, "../escape.md");
    expectOutsideStore(root, "sub/../../escape.md");
    expectOutsideStore(root, "../../etc/passwd.md");
  });

  it("rejects absolute paths outside the store", () => {
    const root = makeStore();
    expectOutsideStore(root, "/etc/passwd");
    expectOutsideStore(root, path.join(os.tmpdir(), "elsewhere.md"));
  });

  it("rejects a symlink inside the store pointing outside it", () => {
    const root = makeStore();
    const target = path.join(os.tmpdir(), `paths-test-target-${crypto.randomUUID()}.md`);
    fs.writeFileSync(target, "outside\n");
    tmpRoots.push(target);
    const link = path.join(root, "escape.md");
    fs.symlinkSync(target, link);

    expectOutsideStore(root, "escape.md");
  });

  it("allows a symlink that stays inside the store", () => {
    const root = makeStore();
    fs.symlinkSync(path.join(root, "sub", "note.md"), path.join(root, "alias.md"));
    expect(resolveInsideStore(root, "alias.md")).toBe(path.join(root, "alias.md"));
  });

  it("allows paths when the store root itself is a symlink", () => {
    const root = makeStore();
    const linked = path.join(os.tmpdir(), `paths-test-link-${crypto.randomUUID()}`);
    fs.symlinkSync(root, linked);
    tmpRoots.push(linked);
    expect(resolveInsideStore(linked, "sub/note.md")).toBe(path.join(linked, "sub", "note.md"));
  });
});
