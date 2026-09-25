// env.path — uv can work today (the Node adapter's which() falls back to
// ~/.local/bin) while that directory is missing from the shell's PATH, so
// freshly opened shells lose every command install.sh placed there. The
// repair is a profile edit, and the doctor never touches shell rc files —
// the finding carries a copyable snippet instead (matrix row: fix manual).

import { join } from "node:path";
import { matrixRow } from "../matrix.ts";
import type { CheckDeclaration } from "../registry.ts";
import type { CheckContext, CheckResult } from "../types.ts";

/** The copyable profile line the finding hands the user. */
export const PATH_SNIPPET = 'export PATH="$HOME/.local/bin:$PATH"';

export const pathCheck: CheckDeclaration = {
  id: "env.path",
  category: "env",
  severity: "warn",
  fixKind: "manual",
  run: async (ctx: CheckContext): Promise<CheckResult> => {
    const uvPath = await ctx.env.which("uv");
    if (uvPath === null) {
      return {
        findings: [],
        skipped: { reason: "uv is not installed — nothing local-bin for fresh shells to lose" },
      };
    }
    const localBin = join(ctx.env.home, ".local", "bin");
    if (await ctx.env.pathIncludesDir(localBin)) return { findings: [] };
    // uv resolving to ~/.local/bin/uv means the binary lives there (the
    // which() fallback found it) while PATH misses the directory — the exact
    // fresh-shell drift. uv found anywhere else is reachable in fresh
    // shells; nothing to warn about.
    if (uvPath !== join(localBin, "uv")) return { findings: [] };
    const row = matrixRow("env.path");
    return {
      findings: [
        {
          checkId: row.id,
          severity: row.severity,
          title: row.title,
          explanation:
            "uv lives in ~/.local/bin but that directory is not on PATH, so newly opened shells will not find the commands install.sh just placed there.",
          evidence: { localBin, uv: uvPath },
          fix: {
            kind: "manual",
            description:
              "the doctor never edits shell rc files — copy into ~/.zshrc or ~/.bashrc:\n  " +
              PATH_SNIPPET,
          },
        },
      ],
    };
  },
};
