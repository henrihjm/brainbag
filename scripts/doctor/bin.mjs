#!/usr/bin/env node
// Bin shim: registers the tsx ESM loader, then hands off to the TypeScript CLI.
// Lets the `bin` entry and `npm run doctor` share one entry path under plain
// `node` (package.json is ESM; node cannot load .ts sources unaided).
//
// The CLI import MUST be dynamic: static imports are hoisted and resolved
// before register() executes, and the native ESM loader then rejects the .ts
// entry (ERR_UNKNOWN_FILE_EXTENSION).
import { register } from "tsx/esm/api";

register();

const { main } = await import("./cli.ts");
const code = await main(process.argv.slice(2));
process.exitCode = code;
