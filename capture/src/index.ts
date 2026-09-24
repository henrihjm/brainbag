#!/usr/bin/env node
/**
 * brainbag capture CLI — bin entry.
 *
 * Scaffold state: argument parsing and help are real; the capture pipeline
 * itself (classify → template → dedupe → file/inbox) lands in sibling PRs
 * on the release train and exits non-zero here until wired.
 */
import { exit } from "node:process";
import { parseArgs, usage } from "./cli.js";
import { VERSION } from "./version.js";

function run(argv: readonly string[]): number {
  const parsed = parseArgs(argv);
  switch (parsed.kind) {
    case "help":
      process.stdout.write(`${usage()}\n`);
      return 0;
    case "version":
      process.stdout.write(`brainbag ${VERSION}\n`);
      return 0;
    case "error":
      process.stderr.write(`brainbag: ${parsed.message}\n\n${usage()}\n`);
      return 1;
    case "capture":
      process.stderr.write(
        "brainbag: capture is not wired yet — this PR ships the workspace scaffold; " +
          "classification, templating, and filing land in sibling PRs.\n",
      );
      return 1;
  }
}

exit(run(process.argv.slice(2)));
