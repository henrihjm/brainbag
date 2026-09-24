import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createStore } from "./store";
import type { Entity, EntityInput, Fingerprint } from "./types";

const FIXTURE_ROOT = path.resolve(process.cwd(), "fixtures", "basic-memory");
const tmpRoots: string[] = [];

afterAll(() => {
  for (const root of tmpRoots) void fs.rm(root, { recursive: true, force: true });
});

/** Fresh copy of the committed fixture store per test — no cross-test bleed. */
async function makeTempStore() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "memory-store-test-"));
  tmpRoots.push(root);
  await fs.cp(FIXTURE_ROOT, root, { recursive: true });
  return { store: createStore(root), root };
}

const readDisk = (root: string, rel: string) => fs.readFile(path.join(root, rel), "utf8");

function fp(entity: Entity): Fingerprint {
  if (!entity.fingerprint) throw new Error(`read() returned no fingerprint for ${entity.path}`);
  return entity.fingerprint;
}

function inputFrom(entity: Entity): EntityInput {
  return {
    title: entity.title,
    type: entity.type,
    tags: entity.tags,
    permalink: entity.permalink,
    content: entity.content,
    observations: entity.observations.map((o) => ({ ...o })),
    relations: entity.relations.map(({ predicate, target }) => ({ predicate, target })),
  };
}

describe("list", () => {
  it("lists every fixture entity", async () => {
    const { store } = await makeTempStore();
    expect((await store.list()).length).toBe(9);
  });

  it("filters by folder, type and tag", async () => {
    const { store } = await makeTempStore();
    expect((await store.list({ folder: "projects" })).map((e) => e.path).sort()).toEqual([
      "projects/authentication-approaches.md",
      "projects/pt-dashboard.md",
      "projects/security-requirements.md",
    ]);
    expect((await store.list({ type: "person" })).map((e) => e.path).sort()).toEqual([
      "notes/henri-duplicate.md",
      "notes/henri.md",
    ]);
    expect((await store.list({ tag: "security" })).map((e) => e.path).sort()).toEqual([
      "projects/authentication-approaches.md",
      "projects/security-requirements.md",
    ]);
  });

  it("sorts by title ascending and updatedAt descending by default", async () => {
    const { store } = await makeTempStore();
    const titles = (await store.list({ sortBy: "title" })).map((e) => e.title);
    expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b)));
    const all = await store.list();
    const dates = all.map((e) => e.updatedAt);
    expect(new Date(dates[0]).getTime()).toBeGreaterThanOrEqual(
      new Date(dates[dates.length - 1]).getTime(),
    );
  });
});

describe("read", () => {
  it("returns observations, resolved relations, backlinks and a fingerprint", async () => {
    const { store } = await makeTempStore();
    const entity = await store.read("projects/pt-dashboard.md");
    expect(entity.title).toBe("PT Dashboard");
    expect(entity.type).toBe("project");
    expect(entity.tags).toEqual(["project"]);
    expect(entity.permalink).toBe("pt-dashboard");
    expect(entity.folder).toBe("projects");
    expect(entity.observations).toHaveLength(2);
    expect(entity.relations.map((r) => r.resolvedTo)).toEqual([
      "projects/security-requirements.md",
      "projects/authentication-approaches.md",
    ]);
    expect(entity.backlinks.map((b) => `${b.sourcePath}:${b.predicate}`).sort()).toEqual([
      "about-me.md:maintains",
      "notes/henri.md:owns",
      "projects/security-requirements.md:applies_to",
    ]);
    expect(entity.fingerprint).toBeDefined();
    expect(entity.content).toContain("Admin console over the basic-memory store");
  });

  it("resolves links by permalink and title, and flags dangling ones", async () => {
    const { store } = await makeTempStore();
    const flow = await store.read("flows/user-login-flow.md");
    expect(flow.relations.find((r) => r.predicate === "implements")?.resolvedTo).toBe(
      "projects/authentication-approaches.md",
    );
    // Title-based link into notes/henri.md.
    expect(flow.relations.find((r) => r.predicate === "links_to")?.resolvedTo).toBe("notes/henri.md");
    // Points at a note that does not exist — dangling, not an error.
    const dangling = flow.relations.find((r) => r.predicate === "step_of");
    expect(dangling?.target).toBe("User Onboarding Flow");
    expect(dangling?.resolvedTo).toBeNull();
  });

  it("resolves a permalink wikilink deterministically (first holder in scan order wins)", async () => {
    const { store } = await makeTempStore();
    // Both henri notes hold permalink "henri"; sorted scan puts the duplicate first.
    const auth = await store.read("projects/authentication-approaches.md");
    expect(auth.relations.find((r) => r.predicate === "authored_by")?.resolvedTo).toBe(
      "notes/henri-duplicate.md",
    );
  });

  it("marks the malformed fixture as a parse error instead of crashing", async () => {
    const { store } = await makeTempStore();
    const broken = await store.read("notes/broken-note.md");
    expect(broken.parseError).toBeTruthy();
    expect(broken.raw).toContain("tags: [security");
    expect(broken.observations).toEqual([]);
  });

  it("throws NOT_FOUND for a missing note", async () => {
    const { store } = await makeTempStore();
    await expect(store.read("notes/nope.md")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("round-trip safety", () => {
  it("re-saving every parseable fixture unchanged is byte-identical", async () => {
    const { store, root } = await makeTempStore();
    const all = await store.list();
    for (const listed of all) {
      const entity = await store.read(listed.path);
      if (entity.parseError) continue; // malformed file: raw-mode only, no structured round-trip
      const before = await readDisk(root, entity.path);
      await store.update(entity.path, inputFrom(entity), fp(entity));
      const after = await readDisk(root, entity.path);
      expect(after, `${entity.path} changed on a no-op save`).toBe(before);
    }
  });

  it("unknown frontmatter keys survive a real edit byte-for-byte", async () => {
    const { store, root } = await makeTempStore();
    const entity = await store.read("about-me.md");
    await store.update(
      "about-me.md",
      { ...inputFrom(entity), title: "About Henri" },
      fp(entity),
    );
    const after = await readDisk(root, "about-me.md");
    expect(after).toContain("x-generator: claude-code\n");
    expect(after).toContain("pinned: true\n");
    expect(after).toContain("title: About Henri");
    // The Observations/Relations sections survive the edit too.
    expect(after).toContain(
      "- [preference] Prefers obvious.ai-style surfaces: 100% white, hairline borders, no shadows #design",
    );
    expect(after).toContain("- maintains [[PT Dashboard]]");
  });

  it("an explicit empty unknownFrontmatter list strips unknown keys deliberately", async () => {
    const { store, root } = await makeTempStore();
    const entity = await store.read("about-me.md");
    await store.update(
      "about-me.md",
      { ...inputFrom(entity), unknownFrontmatter: [] },
      fp(entity),
    );
    const after = await readDisk(root, "about-me.md");
    expect(after).not.toContain("x-generator");
    expect(after).not.toContain("pinned:");
  });
});

describe("conflict detection", () => {
  it("refuses a stale-fingerprint update and never overwrites the external change", async () => {
    const { store, root } = await makeTempStore();
    const entity = await store.read("projects/pt-dashboard.md");
    const external = await readDisk(root, "projects/pt-dashboard.md");
    // Simulate another client (basic-memory sync, an assistant) writing the file.
    await fs.writeFile(path.join(root, "projects/pt-dashboard.md"), external + "\n<!-- external edit -->\n");
    await expect(
      store.update(
        "projects/pt-dashboard.md",
        { ...inputFrom(entity), title: "Clobbered" },
        fp(entity),
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await readDisk(root, "projects/pt-dashboard.md")).toContain("<!-- external edit -->");
  });

  it("allows the update after a fresh read (fingerprint refresh)", async () => {
    const { store, root } = await makeTempStore();
    const entity = await store.read("projects/pt-dashboard.md");
    // Another client appends a new (parseable) prose section.
    await fs.writeFile(
      path.join(root, "projects/pt-dashboard.md"),
      entity.raw + "\n## Notes\n\n<!-- external edit -->\n",
    );
    const fresh = await store.read("projects/pt-dashboard.md");
    const updated = await store.update("projects/pt-dashboard.md", inputFrom(fresh), fp(fresh));
    expect(updated.fingerprint).toBeDefined();
    expect(await readDisk(root, "projects/pt-dashboard.md")).toContain("<!-- external edit -->");
  });

  it("leaves no temp files behind after a successful update", async () => {
    const { store, root } = await makeTempStore();
    const entity = await store.read("projects/pt-dashboard.md");
    await store.update(
      "projects/pt-dashboard.md",
      { ...inputFrom(entity), content: entity.content + " Extra." },
      fp(entity),
    );
    const dirEntries = await fs.readdir(path.join(root, "projects"));
    expect(dirEntries.filter((f) => f.includes(".tmp"))).toEqual([]);
  });
});

describe("create", () => {
  it("writes the file, derives the permalink from the title, and relations resolve", async () => {
    const { store, root } = await makeTempStore();
    const { path: created } = await store.create({
      title: "Portable Knowledge",
      type: "note",
      tags: ["test"],
      permalink: null,
      content: "Fresh note.",
      observations: [{ category: "test", content: "created by store test", tags: [] }],
      relations: [{ predicate: "relates_to", target: "PT Dashboard" }],
    });
    expect(created).toBe("portable-knowledge.md");
    const onDisk = await readDisk(root, created);
    expect(onDisk).toContain("permalink: portable-knowledge");
    expect(onDisk).toContain("- [test] created by store test");
    expect(onDisk).toContain("- relates_to [[PT Dashboard]]");

    const entity = await store.read(created);
    expect(entity.relations[0].resolvedTo).toBe("projects/pt-dashboard.md");
    // Nothing links to the new note yet, so it has no backlinks.
    expect(entity.backlinks).toEqual([]);
  });

  it("places the file in the requested folder and honors an explicit permalink", async () => {
    const { store } = await makeTempStore();
    const { path: created } = await store.create(
      {
        title: "Zettelkasten",
        type: "method",
        tags: [],
        permalink: "zettel",
        content: "Notes on notes.",
        observations: [],
        relations: [],
      },
      "methods/deep",
    );
    expect(created).toBe("methods/deep/zettel.md");
  });

  it("rejects a permalink that is already taken", async () => {
    const { store } = await makeTempStore();
    await expect(
      store.create({
        title: "Another Henri",
        type: "person",
        tags: [],
        permalink: "henri",
        content: "",
        observations: [],
        relations: [],
      }),
    ).rejects.toMatchObject({ code: "PERMALINK_COLLISION" });
  });

  it("rejects empty titles and folder traversal", async () => {
    const { store } = await makeTempStore();
    await expect(
      store.create({ title: "   ", type: "note", tags: [], permalink: null, content: "", observations: [], relations: [] }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(
      store.create({ title: "Evil", type: "note", tags: [], permalink: null, content: "", observations: [], relations: [] }, "../evil"),
    ).rejects.toMatchObject({ code: "PATH_OUTSIDE_STORE" });
  });
});

describe("update", () => {
  it("applies changes, preserves the permalink, and refreshes the fingerprint", async () => {
    const { store } = await makeTempStore();
    const entity = await store.read("notes/henri.md");
    const updated = await store.update(
      "notes/henri.md",
      {
        ...inputFrom(entity),
        content: "Updated bio.",
        observations: [{ category: "fact", content: "New observation", tags: ["new"] }],
      },
      fp(entity),
    );
    expect(updated.title).toBe("Henri Makivirta");
    expect(updated.permalink).toBe("henri");
    expect(updated.content).toContain("Updated bio.");
    expect(updated.observations).toEqual([
      { category: "fact", content: "New observation", tags: ["new"] },
    ]);
    expect(updated.fingerprint).not.toEqual(entity.fingerprint);
  });

  it("rejects changing a permalink to one another note already holds", async () => {
    const { store } = await makeTempStore();
    const idea = await store.read("ideas/knowledge-graphs.md");
    await expect(
      store.update(
        "ideas/knowledge-graphs.md",
        { ...inputFrom(idea), permalink: "henri" },
        fp(idea),
      ),
    ).rejects.toMatchObject({ code: "PERMALINK_COLLISION" });
  });

  it("allows keeping the note's own permalink", async () => {
    const { store } = await makeTempStore();
    const henri = await store.read("notes/henri.md");
    await expect(store.update("notes/henri.md", inputFrom(henri), fp(henri))).resolves.toBeDefined();
  });

  it("refuses a structured update on a note whose body has a parse error", async () => {
    const { store } = await makeTempStore();
    // Valid frontmatter, unparseable body — only reachable via a raw write.
    await store.writeRaw(
      "notes/henri.md",
      "---\ntitle: Henri\n---\n\n## Observations\n\nnot a list item\n",
      fp(await store.read("notes/henri.md")),
    );
    const entity = await store.read("notes/henri.md");
    expect(entity.parseError).toBeTruthy();
    await expect(
      store.update("notes/henri.md", inputFrom(entity), fp(entity)),
    ).rejects.toMatchObject({ code: "PARSE_ERROR" });
  });
});

describe("writeRaw", () => {
  it("repairs a malformed file through the raw editor", async () => {
    const { store } = await makeTempStore();
    const broken = await store.read("notes/broken-note.md");
    const fixed = broken.raw.replace("tags: [security\n", "tags:\n  - security\n");
    const entity = await store.writeRaw("notes/broken-note.md", fixed, fp(broken));
    expect(entity.parseError).toBeUndefined();
    expect(entity.tags).toEqual(["security"]);
  });

  it("refuses a raw write against a stale fingerprint", async () => {
    const { store } = await makeTempStore();
    const broken = await store.read("notes/broken-note.md");
    await expect(
      store.writeRaw("notes/broken-note.md", broken.raw + "x", fp(broken)),
    ).resolves.toBeDefined();
    const stale = fp(broken);
    await expect(
      store.writeRaw("notes/broken-note.md", "junk", { mtimeMs: stale.mtimeMs + 9999, size: 1 }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("delete", () => {
  it("removes the file; subsequent reads and deletes report NOT_FOUND", async () => {
    const { store, root } = await makeTempStore();
    const { path: created } = await store.create({
      title: "Doomed",
      type: "note",
      tags: [],
      permalink: null,
      content: "",
      observations: [],
      relations: [],
    });
    await store.delete(created);
    await expect(fs.access(path.join(root, created))).rejects.toBeTruthy();
    await expect(store.read(created)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(store.delete(created)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("surfaces dangling links in health rather than editing other notes", async () => {
    const { store } = await makeTempStore();
    // Deleting the target must leave the pointing note untouched, its link dangling.
    await store.delete("projects/security-requirements.md");
    const pt = await store.read("projects/pt-dashboard.md");
    expect(pt.relations.find((r) => r.predicate === "documents")?.resolvedTo).toBeNull();
    const report = await store.health();
    expect(report.danglingRelations).toContainEqual({
      path: "projects/pt-dashboard.md",
      predicate: "documents",
      target: "Security Requirements",
    });
  });
});

describe("search", () => {
  it("finds a substring across bodies and returns a snippet", async () => {
    const { store } = await makeTempStore();
    const results = await store.search("sqlite");
    expect(results.map((r) => r.path).sort()).toEqual([
      "projects/pt-dashboard.md",
      "projects/security-requirements.md",
    ]);
    expect(results[0].snippet).toContain("SQLite");
    expect(results[0].matchedIn).toBe("content");
  });

  it("matches titles and tags, honoring the tag filter", async () => {
    const { store } = await makeTempStore();
    const byTitle = await store.search("security requirements");
    // The phrase appears in body text as a relation target on two notes
    // ("- constrains [[Security Requirements]]", "- documents [[...]]") and as
    // the target note's own title — scan order decides the ranking.
    expect(byTitle.map((r) => r.path)).toEqual([
      "projects/authentication-approaches.md",
      "projects/pt-dashboard.md",
      "projects/security-requirements.md",
    ]);
    expect(byTitle[0].matchedIn).toBe("content");
    expect(byTitle[1].matchedIn).toBe("content");
    expect(byTitle[2].matchedIn).toBe("title");
    const byTag = await store.search("auth", { tag: "auth" });
    expect(byTag.map((r) => r.path).sort()).toEqual([
      "flows/user-login-flow.md",
      "projects/authentication-approaches.md",
    ]);
  });

  it("returns a tag-only match without a highlight span", async () => {
    const { store } = await makeTempStore();
    await store.create({
      title: "Tagged",
      type: "note",
      tags: ["uniquesingletag"],
      permalink: null,
      content: "No mention of the tag word here.",
      observations: [],
      relations: [],
    });
    const results = await store.search("uniquesingletag");
    expect(results).toHaveLength(1);
    expect(results[0].matchedIn).toBe("tag");
    expect(results[0].matchStart).toBe(-1);
    expect(results[0].matchEnd).toBe(-1);
  });

  it("rejects empty queries and returns empty results for misses", async () => {
    const { store } = await makeTempStore();
    await expect(store.search("   ")).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await store.search("zzz-nothing-matches")).toEqual([]);
  });
});

describe("backlinks", () => {
  it("reports every note whose relations resolve to the target", async () => {
    const { store } = await makeTempStore();
    const links = await store.backlinks("projects/pt-dashboard.md");
    expect(links.map((l) => `${l.sourcePath}:${l.predicate}`).sort()).toEqual([
      "about-me.md:maintains",
      "notes/henri.md:owns",
      "projects/security-requirements.md:applies_to",
    ]);
  });

  it("throws NOT_FOUND for a missing note", async () => {
    const { store } = await makeTempStore();
    await expect(store.backlinks("notes/nope.md")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("graph", () => {
  it("returns every entity as a node and every relation as an edge, dangling included", async () => {
    const { store } = await makeTempStore();
    const graph = await store.graph();
    expect(graph.nodes).toHaveLength(9);
    expect(graph.edges).toHaveLength(10);
    const dangling = graph.edges.filter((e) => e.target === null);
    expect(dangling).toEqual([
      {
        source: "flows/user-login-flow.md",
        predicate: "step_of",
        target: null,
        targetLabel: "User Onboarding Flow",
      },
    ]);
    // The fixture's two-node relation cycle is present.
    expect(graph.edges).toContainEqual(
      expect.objectContaining({
        source: "projects/pt-dashboard.md",
        predicate: "documents",
        target: "projects/security-requirements.md",
      }),
    );
    expect(graph.edges).toContainEqual(
      expect.objectContaining({
        source: "projects/security-requirements.md",
        predicate: "applies_to",
        target: "projects/pt-dashboard.md",
      }),
    );
  });
});

describe("health", () => {
  it("reports parse errors, dangling relations and permalink collisions", async () => {
    const { store } = await makeTempStore();
    const report = await store.health();
    expect(report.storeExists).toBe(true);
    expect(report.entityCount).toBe(9);
    expect(report.parseErrors).toEqual([
      { path: "notes/broken-note.md", error: expect.any(String) },
    ]);
    expect(report.parseErrors[0].error.length).toBeGreaterThan(0);
    expect(report.danglingRelations).toEqual([
      { path: "flows/user-login-flow.md", predicate: "step_of", target: "User Onboarding Flow" },
    ]);
    expect(report.permalinkCollisions).toEqual([
      { permalink: "henri", paths: ["notes/henri-duplicate.md", "notes/henri.md"] },
    ]);
  });

  it("reports a missing store as absent, not a crash", async () => {
    const missing = path.join(os.tmpdir(), `memory-store-missing-${crypto.randomUUID()}`);
    tmpRoots.push(missing);
    const store = createStore(missing);
    expect(await store.list()).toEqual([]);
    const report = await store.health();
    expect(report.storeExists).toBe(false);
    expect(report.entityCount).toBe(0);
    await expect(store.read("any.md")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("creates the store root on demand when creating the first note", async () => {
    const missing = path.join(os.tmpdir(), `memory-store-missing-${crypto.randomUUID()}`);
    tmpRoots.push(missing);
    const store = createStore(missing);
    const { path: created } = await store.create({
      title: "First",
      type: "note",
      tags: [],
      permalink: null,
      content: "",
      observations: [],
      relations: [],
    });
    expect(created).toBe("first.md");
    expect((await store.list()).length).toBe(1);
  });
});
