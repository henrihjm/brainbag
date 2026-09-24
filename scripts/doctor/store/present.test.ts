// @vitest-environment node
// store.present — golden behavior: clean on a present store, exactly one
// error (path + line-0 evidence) when missing or unreadable, and a fix plan
// that only ever creates the directory (never seeds content — install.sh
// step 5 owns seeding, per spec D2).

import { chmod } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { withHome } from "../testing/withHome.ts";
import { presentCheck } from "./present.ts";
import { doctorOptions } from "./test-support.ts";

const options = doctorOptions();
// chmod-based unreadable fixtures mean nothing when tests run as root.
const skipAsRoot = process.getuid?.() === 0;

describe("store.present", () => {
  it("is clean when the store exists and is readable", async () => {
    const fixture = await withHome({ store: true });
    try {
      const result = await presentCheck.run({ env: fixture.env, options });
      expect(result.findings).toEqual([]);
      expect(result.skipped).toBeUndefined();
    } finally {
      await fixture.dispose();
    }
  });

  it("is one error finding pointing at the store when it is missing", async () => {
    const fixture = await withHome({}); // no store laid down
    try {
      const result = await presentCheck.run({ env: fixture.env, options });
      expect(result.findings).toHaveLength(1);
      const finding = result.findings[0];
      expect(finding?.checkId).toBe("store.present");
      expect(finding?.severity).toBe("error");
      expect(finding?.evidence.path).toBe("~/basic-memory");
      expect(finding?.evidence.line).toBe(0);
      expect(finding?.fix.kind).toBe("auto");
    } finally {
      await fixture.dispose();
    }
  });

  it.skipIf(skipAsRoot)("reports an unreadable store as the same error, naming the problem", async () => {
    const fixture = await withHome({ store: true });
    try {
      await chmod(join(fixture.home, "basic-memory"), 0o000);
      const result = await presentCheck.run({ env: fixture.env, options });
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]?.severity).toBe("error");
      expect(result.findings[0]?.evidence.problem).toBe("unreadable");
    } finally {
      await chmod(join(fixture.home, "basic-memory"), 0o755);
      await fixture.dispose();
    }
  });

  it("fix plan only creates the directory — no content is ever written", async () => {
    const fixture = await withHome({});
    try {
      const result = await presentCheck.run({ env: fixture.env, options });
      const fix = result.findings[0]?.fix;
      expect(fix?.command).toEqual(["mkdir", "-p", join(fixture.home, "basic-memory")]);
      expect(fix?.fileEdit).toBeUndefined();
    } finally {
      await fixture.dispose();
    }
  });
});
