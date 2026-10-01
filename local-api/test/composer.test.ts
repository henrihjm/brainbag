// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { describe, expect, it } from "vitest";
import {
  composeBody,
  composeNote,
  composeTags,
  composeTitle,
  isoSecondPrecision,
  nextPermalink,
  slugifyTitle,
} from "../src/composer.js";
import { captureHash } from "../src/dedupe.js";

const URL_ = "https://www.inkandswitch.com/local-first/";

const neverTaken = (): boolean => false;
const takenFrom = (taken: string[]) => (permalink: string): boolean =>
  taken.includes(permalink);

describe("composeTitle", () => {
  it("trims and collapses whitespace", () => {
    expect(composeTitle("  Local-first   software \n", "inkandswitch.com")).toBe(
      "Local-first software",
    );
  });

  it("strips one layer of surrounding quotes", () => {
    expect(composeTitle('"Local-first software"', "inkandswitch.com")).toBe(
      "Local-first software",
    );
    expect(composeTitle("\u201cLocal-first\u201d", "inkandswitch.com")).toBe("Local-first");
  });

  it("falls back to a noun-like default for an empty title", () => {
    expect(composeTitle("   ", "inkandswitch.com")).toBe("Web capture from inkandswitch.com");
    expect(composeTitle('""', "inkandswitch.com")).toBe("Web capture from inkandswitch.com");
  });

  it("caps at 120 chars at a word boundary", () => {
    const long = Array.from({ length: 40 }, (_, i) => `word${i}`).join(" ");
    const capped = composeTitle(long, "example.com");
    expect(capped.length).toBeLessThanOrEqual(120);
    expect(capped.endsWith(" ")).toBe(false);
    expect(long.startsWith(capped)).toBe(true);
  });
});

describe("slugifyTitle", () => {
  it("kebab-cases and strips punctuation", () => {
    expect(slugifyTitle("Local-first software!")).toBe("local-first-software");
    expect(slugifyTitle("  What / Why / How?  ")).toBe("what-why-how");
  });

  it("folds accents and drops apostrophes", () => {
    expect(slugifyTitle("Étude sur l'activité")).toBe("etude-sur-lactivite");
  });

  it("caps at 80 chars and never ends with a dash", () => {
    const slug = slugifyTitle(Array.from({ length: 30 }, (_, i) => `word${i}`).join(" "));
    expect(slug.length).toBeLessThanOrEqual(80);
    expect(slug.endsWith("-")).toBe(false);
  });

  it("falls back to 'note' when nothing survives", () => {
    expect(slugifyTitle("???")).toBe("note");
  });
});

describe("nextPermalink", () => {
  it("returns web/<slug> when free", () => {
    expect(nextPermalink("pagerank", takenFrom([]))).toBe("web/pagerank");
  });

  it("appends -2, then -3 on collisions", () => {
    const taken = takenFrom(["web/pagerank"]);
    expect(nextPermalink("pagerank", taken)).toBe("web/pagerank-2");
    expect(nextPermalink("pagerank", takenFrom(["web/pagerank", "web/pagerank-2"]))).toBe(
      "web/pagerank-3",
    );
  });
});

describe("composeTags", () => {
  it("always includes web and the source domain, normalized and deduped", () => {
    expect(composeTags([" Research ", "Web", "note-taking!"], "InkAndSwitch.com")).toEqual([
      "web",
      "inkandswitch.com",
      "research",
      "note-taking",
    ]);
    expect(composeTags([], "inkandswitch.com")).toEqual(["web", "inkandswitch.com"]);
  });
});

describe("isoSecondPrecision", () => {
  it("renders UTC second precision", () => {
    expect(isoSecondPrecision(new Date("2026-09-24T21:04:11.512Z"))).toBe("2026-09-24T21:04:11Z");
  });
});

describe("composeBody", () => {
  it("renders provenance, summary, selection, and observation in order", () => {
    const body = composeBody({
      title: "Local-first software",
      sourceUrl: URL_,
      domain: "inkandswitch.com",
      dateIso: "2026-09-24",
      summary: "Keeps the authoritative copy on the user's device.",
      selectionText: "the quoted passage,\n\nverbatim",
      kind: "selection",
    });
    expect(body).toBe(
      [
        "> Saved from [Local-first software](<https://www.inkandswitch.com/local-first/>) on 2026-09-24.",
        "",
        "## Summary",
        "",
        "Keeps the authoritative copy on the user's device.",
        "",
        "## Selection",
        "",
        "> the quoted passage,",
        ">",
        "> verbatim",
        "",
        "- [source] inkandswitch.com",
      ].join("\n"),
    );
  });

  it("escapes brackets in the provenance link text", () => {
    const body = composeBody({
      title: "Citation [2] notes",
      sourceUrl: URL_,
      domain: "inkandswitch.com",
      dateIso: "2026-09-24",
      kind: "page",
    });
    expect(body).toContain("> Saved from [Citation \\[2\\] notes](<");
  });

  it("omits summary/selection blocks when absent, always ends with the observation", () => {
    const body = composeBody({
      title: "Some page",
      sourceUrl: URL_,
      domain: "inkandswitch.com",
      dateIso: "2026-09-24",
      kind: "page",
      selectionText: "ignored for page captures",
    });
    expect(body).toBe(
      [
        "> Saved from [Some page](<https://www.inkandswitch.com/local-first/>) on 2026-09-24.",
        "",
        "- [source] inkandswitch.com",
      ].join("\n"),
    );
  });
});

describe("composeNote", () => {
  const now = new Date("2026-09-24T21:04:11Z");

  it("composes the full note per AGENTS.md conventions", () => {
    const note = composeNote(
      {
        kind: "selection",
        sourceUrl: URL_,
        sourceTitle: "Local-first software",
        selectionText: "the quoted passage",
        summary: "Keeps the authoritative copy on the user's device.",
        tags: ["research"],
      },
      now,
      neverTaken,
    );
    expect(note.permalink).toBe("web/local-first-software");
    expect(note.relPath).toBe("web/local-first-software.md");
    expect(note.domain).toBe("inkandswitch.com");
    expect(note.sourceHash).toBe(captureHash(URL_, "the quoted passage"));
    expect(note.content).toBe(
      [
        "---",
        "title: Local-first software",
        "type: note",
        "permalink: web/local-first-software",
        "tags: [web, inkandswitch.com, research]",
        "created: 2026-09-24T21:04:11Z",
        `source-hash: ${note.sourceHash}`,
        "---",
        "",
        "> Saved from [Local-first software](<https://www.inkandswitch.com/local-first/>) on 2026-09-24.",
        "",
        "## Summary",
        "",
        "Keeps the authoritative copy on the user's device.",
        "",
        "## Selection",
        "",
        "> the quoted passage",
        "",
        "- [source] inkandswitch.com",
        "",
      ].join("\n"),
    );
  });

  it("quotes YAML scalars that are not plain-safe", () => {
    const note = composeNote(
      {
        kind: "page",
        sourceUrl: "https://example.com/wiki/Foo_(bar)",
        sourceTitle: "My Page: A Story",
      },
      now,
      neverTaken,
    );
    expect(note.content).toContain('title: "My Page: A Story"');
  });

  it("hashes page captures over the empty selection and takes the -2 suffix on collision", () => {
    const request = {
      kind: "page" as const,
      sourceUrl: URL_,
      sourceTitle: "Local-first software",
      summary: "Second take.",
    };
    const first = composeNote(request, now, neverTaken);
    const second = composeNote(request, now, takenFrom([first.permalink]));
    expect(second.permalink).toBe("web/local-first-software-2");
    expect(first.sourceHash).toBe(captureHash(URL_, undefined));
  });
});
