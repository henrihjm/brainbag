import { StoreError } from "@/lib/store";
import type { EntityInput, UnknownFrontmatterKey } from "@/lib/store";

function fail(message: string): never {
  throw new StoreError("VALIDATION", message);
}

function asRecord(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(`${field} must be an object`);
  }
  return value as Record<string, unknown>;
}

function asArray(value: unknown, field: string): unknown[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) fail(`${field} must be a list`);
  return value;
}

function asString(value: unknown, field: string, { required = true } = {}): string {
  if (value === undefined || value === null) {
    if (required) fail(`${field} is required`);
    return "";
  }
  if (typeof value !== "string") fail(`${field} must be a string`);
  return value;
}

function asStringArray(value: unknown, field: string): string[] {
  return asArray(value, field).map((v) => {
    if (typeof v !== "string") fail(`${field} must contain only strings`);
    return v;
  });
}

function asObservation(value: unknown, index: number): EntityInput["observations"][number] {
  const o = asRecord(value, `observations[${index}]`);
  return {
    category: asString(o.category, `observations[${index}].category`),
    content: asString(o.content, `observations[${index}].content`, { required: false }),
    tags: asStringArray(o.tags, `observations[${index}].tags`),
  };
}

function asRelation(value: unknown, index: number): EntityInput["relations"][number] {
  const r = asRecord(value, `relations[${index}]`);
  return {
    predicate: asString(r.predicate, `relations[${index}].predicate`),
    target: asString(r.target, `relations[${index}].target`),
  };
}

function asUnknownKey(value: unknown, index: number): UnknownFrontmatterKey {
  const u = asRecord(value, `unknownFrontmatter[${index}]`);
  return {
    key: asString(u.key, `unknownFrontmatter[${index}].key`),
    raw: asString(u.raw, `unknownFrontmatter[${index}].raw`),
  };
}

/** Parse and validate an untrusted JSON body into an EntityInput. Throws VALIDATION. */
export function parseEntityInput(body: unknown): EntityInput {
  const b = asRecord(body, "body");
  const title = asString(b.title, "title").trim();
  if (title === "") fail("title must not be empty");

  const permalink =
    b.permalink === undefined || b.permalink === null
      ? null
      : asString(b.permalink, "permalink").trim() || null;

  return {
    title,
    type: asString(b.type, "type", { required: false }).trim() || "note",
    tags: asStringArray(b.tags, "tags"),
    permalink,
    unknownFrontmatter: asArray(b.unknownFrontmatter, "unknownFrontmatter").map(asUnknownKey),
    content: asString(b.content, "content", { required: false }),
    observations: asArray(b.observations, "observations").map(asObservation),
    relations: asArray(b.relations, "relations").map(asRelation),
  };
}

/** Parse the `ifUnchangedSince` fingerprint from an update body. Throws VALIDATION. */
export function parseFingerprint(body: unknown): { mtimeMs: number; size: number } {
  const b = asRecord(body, "body");
  const fp = asRecord(b.ifUnchangedSince, "ifUnchangedSince");
  const mtimeMs = Number(fp.mtimeMs);
  const size = Number(fp.size);
  if (!Number.isFinite(mtimeMs) || !Number.isFinite(size)) {
    fail("ifUnchangedSince must be the { mtimeMs, size } fingerprint from the read");
  }
  return { mtimeMs, size };
}
