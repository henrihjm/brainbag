// @vitest-environment node
//
// Command FixPlan application: every spawn goes through the Environment port
// with the doctor's timeout. Success, non-zero exit, missing executable, and
// a wedged child all land as values (FixFailure), never hangs — fixtures only.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { withHome } from "../testing/withHome.ts";
import { applyCommand } from "./apply-command.ts";
import { FixFailure } from "./types.ts";

/** Write a named executable into the fixture's fake bin (offline-guard safe: no real tool names). */
async function fakeTool(fx: Awaited<ReturnType<typeof withHome>>, name: string, body: string): Promise<void> {
  // The fixture only creates the fake bin when it places tools itself.
  await mkdir(fx.fakeBin, { recursive: true });
  await writeFile(join(fx.fakeBin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
}

async function expectFixFailure(run: () => Promise<unknown>, fragment: string): Promise<void> {
  try {
    await run();
    expect.unreachable(`expected a FixFailure mentioning "${fragment}"`);
  } catch (err) {
    expect(err).toBeInstanceOf(FixFailure);
    expect((err as Error).message).toContain(fragment);
  }
}

describe("applyCommand", () => {
  it("runs a successful command and reports the exact argv", async () => {
    const fx = await withHome({});
    try {
      await fakeTool(fx, "fixok", "echo ok");
      const outcome = await applyCommand(["fixok", "--flag", "value"], fx.env, 10_000);
      expect(outcome.action).toBe("ran: fixok --flag value");
    } finally {
      await fx.dispose();
    }
  });

  it("surfaces a non-zero exit with the command's diagnostic output", async () => {
    const fx = await withHome({});
    try {
      await fakeTool(fx, "fixfail", 'echo "install exploded" >&2; exit 3');
      await expectFixFailure(() => applyCommand(["fixfail"], fx.env, 10_000), "install exploded");
      await expectFixFailure(() => applyCommand(["fixfail"], fx.env, 10_000), "exited 3");
    } finally {
      await fx.dispose();
    }
  });

  it("surfaces a missing executable as a failure, not a crash", async () => {
    const fx = await withHome({});
    try {
      await expectFixFailure(() => applyCommand(["never-installed-fixture-tool"], fx.env, 10_000), "could not run");
    } finally {
      await fx.dispose();
    }
  });

  it("kills a wedged command at the timeout instead of hanging", async () => {
    const fx = await withHome({});
    try {
      await fakeTool(fx, "fixsleeper", "sleep 30");
      await expectFixFailure(() => applyCommand(["fixsleeper"], fx.env, 150), "timed out after 150ms");
    } finally {
      await fx.dispose();
    }
  }, 10_000);

  it("refuses an empty command plan", async () => {
    const fx = await withHome({});
    try {
      await expectFixFailure(() => applyCommand([], fx.env, 10_000), "empty");
    } finally {
      await fx.dispose();
    }
  });
});
