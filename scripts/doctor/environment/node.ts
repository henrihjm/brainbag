// Node adapter for the Environment port — the ONLY module in scripts/doctor/
// that touches fs / child_process / fetch directly (spec: "Ports and pure
// checks"). Checks receive this via CheckContext.env; tests inject fixtures
// instead (spec D4).

import { spawn as nodeSpawn } from "node:child_process";
import {
  access,
  constants as fsConstants,
  readdir,
  readFile as fsReadFile,
  stat as fsStat,
  statfs,
  writeFile as fsWriteFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type {
  Environment,
  HttpProbeResult,
  Platform,
  SpawnOpts,
  SpawnResult,
  StatInfo,
} from "../types.ts";

/** Map process.platform to the doctor's supported platforms (spec D7). */
export function resolvePlatform(platform: string): Platform {
  if (platform === "darwin" || platform === "linux") return platform;
  throw new Error(
    `the doctor supports macOS and Linux only; this machine reports "${platform}" (Windows is a documented limitation)`,
  );
}

/**
 * Map a probe/HTTP failure to the port's three-valued result. Unresolvable
 * names mean there is no usable network path at all ("offline"); everything
 * else — refused connections, budgets exceeded — is "unreachable".
 */
export function classifyProbeFailure(err: unknown): HttpProbeResult {
  const code = (err as { code?: string } | null)?.code;
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "offline";
  return "unreachable";
}

/** Escape regex specials, then let `*` and `?` match within a single path segment. */
export function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${escaped.replaceAll("*", "[^/]*").replaceAll("?", "[^/]")}$`);
}

export interface NodeEnvironmentOptions {
  /** --home override; defaults to the OS home directory. */
  home?: string;
  /** PATH to search; defaults to process.env.PATH. Test seam for fixture PATHs. */
  pathEnv?: string;
  /** PyPI JSON API root; defaults to the real endpoint. Test seam — loopback fakes keep the suite offline. */
  pypiBase?: string;
}

const PYPI_TIMEOUT_MS = 5_000;
/** Grace period between SIGTERM and SIGKILL on a timed-out child. */
const KILL_GRACE_MS = 1_000;

export class NodeEnvironment implements Environment {
  readonly platform: Platform;
  readonly home: string;
  readonly #pathDirs: string[];
  /** The PATH as the user's shell sees it — no local-bin augmentation. */
  readonly #configuredPathDirs: string[];
  readonly #pypiBase: string;

  constructor(options: NodeEnvironmentOptions = {}) {
    this.platform = resolvePlatform(process.platform);
    this.home = options.home ?? homedir();
    const pathEnv = options.pathEnv ?? process.env.PATH ?? "";
    // Augmented PATH: configured dirs first, then ~/.local/bin as a fallback —
    // install.sh puts fresh uv installs there, and it is not always on PATH yet
    // (that drift is exactly what env.path flags).
    const configured = pathEnv.split(":").filter((dir) => dir.length > 0);
    this.#configuredPathDirs = configured;
    this.#pathDirs = [...configured, join(this.home, ".local/bin")];
    this.#pypiBase = options.pypiBase ?? "https://pypi.org/pypi";
  }

  async which(name: string): Promise<string | null> {
    // A name carrying a path separator is a location, not a lookup — test it directly.
    if (name.includes("/") || name.includes("\\")) {
      return (await this.#executableFile(name)) ? name : null;
    }
    for (const dir of this.#pathDirs) {
      const candidate = join(dir, name);
      if (await this.#executableFile(candidate)) return candidate;
    }
    return null;
  }

  /** Segment membership in the CONFIGURED PATH (no local-bin fallback); trailing slashes ignored. */
  async pathIncludesDir(dir: string): Promise<boolean> {
    const want = dir.replace(/\/+$/, "");
    return this.#configuredPathDirs.some((candidate) => candidate.replace(/\/+$/, "") === want);
  }

  spawn(cmd: string[], opts: SpawnOpts = {}): Promise<SpawnResult> {
    return new Promise((resolve) => {
      void (async () => {
        const resolved = await this.which(cmd[0] ?? "");
        if (resolved === null) {
          resolve({
            code: null,
            signal: null,
            stdout: "",
            stderr: "",
            timedOut: false,
            spawnError: `command not found: ${cmd[0] ?? ""}`,
          });
          return;
        }

        const child = nodeSpawn(resolved, cmd.slice(1), {
          stdio: [opts.stdin === undefined ? "ignore" : "pipe", "pipe", "pipe"],
        });
        const stdout: Buffer[] = [];
        const stderr: Buffer[] = [];
        let timedOut = false;
        let settled = false;

        const killTimer =
          opts.timeoutMs === undefined
            ? null
            : setTimeout(() => {
                timedOut = true;
                child.kill("SIGTERM");
                // A child that ignores SIGTERM must not hang the doctor —
                // escalate to SIGKILL after a short grace period.
                setTimeout(() => {
                  child.kill("SIGKILL");
                  // Orphaned grandchildren can inherit the stdio pipes and keep
                  // them open long after the child is dead — destroy the streams
                  // so the run resolves instead of hanging (spec: never hang).
                  child.stdout?.destroy();
                  child.stderr?.destroy();
                }, KILL_GRACE_MS).unref();
              }, opts.timeoutMs);

        const finish = (code: number | null, signal: string | null, spawnError: string | null) => {
          if (settled) return;
          settled = true;
          if (killTimer !== null) clearTimeout(killTimer);
          resolve({
            code,
            signal,
            stdout: Buffer.concat(stdout).toString("utf8"),
            stderr: Buffer.concat(stderr).toString("utf8"),
            timedOut,
            spawnError,
          });
        };

        child.stdout?.on("data", (chunk: Buffer) => stdout.push(chunk));
        child.stderr?.on("data", (chunk: Buffer) => stderr.push(chunk));
        if (opts.stdin !== undefined) {
          // The child may exit before the write lands (crash variants) — an
          // EPIPE then is not a spawn failure, the result already carries the
          // real outcome. Consume it instead of letting it reject.
          child.stdin?.on("error", () => {});
          child.stdin?.write(opts.stdin);
          child.stdin?.end();
        }
        child.on("error", (err) => finish(null, null, err.message));
        // Resolve on process exit plus both streams closing — NOT on 'close'
        // alone: a killed child's pipe-holding grandchildren delay 'close'
        // indefinitely, while 'exit' is reliable the moment the process dies.
        let exited: { code: number | null; signal: string | null } | null = null;
        let streamsClosed = 0;
        const maybeFinish = () => {
          if (exited !== null && streamsClosed >= 2) {
            finish(exited.code, exited.signal, null);
          }
        };
        child.on("exit", (code, signal) => {
          exited = { code, signal };
          maybeFinish();
        });
        child.stdout?.on("close", () => {
          streamsClosed += 1;
          maybeFinish();
        });
        child.stderr?.on("close", () => {
          streamsClosed += 1;
          maybeFinish();
        });
      })();
    });
  }

  async readFile(path: string): Promise<string | null> {
    try {
      return await fsReadFile(path, "utf8");
    } catch {
      // Port contract: null on any read failure — presence/readability is
      // stat()'s job, so checks can tell "missing" from "unreadable".
      return null;
    }
  }

  async writeFile(path: string, content: string): Promise<void> {
    await fsWriteFile(path, content, "utf8");
  }

  async listFiles(dir: string, pattern: string): Promise<string[]> {
    const out: string[] = [];
    const matcher = globToRegExp(pattern);
    const walk = async (current: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(current, { withFileTypes: true });
      } catch {
        // Absent or unreadable directory: no files (presence is stat()'s job).
        return;
      }
      for (const entry of entries) {
        const full = join(current, entry.name);
        // Symlinks are neither recursed into (cycle safety) nor listed —
        // the store's own files are regular ones.
        if (entry.isDirectory()) await walk(full);
        else if (entry.isFile() && matcher.test(entry.name)) out.push(full);
      }
    };
    await walk(dir);
    return out.sort();
  }

  async stat(path: string): Promise<StatInfo> {
    try {
      const st = await fsStat(path);
      const readable = await access(path, fsConstants.R_OK).then(
        () => true,
        () => false,
      );
      return { exists: true, readable, size: st.size, mtimeMs: st.mtimeMs };
    } catch {
      return { exists: false, readable: false, size: 0, mtimeMs: 0 };
    }
  }

  async diskFree(path: string): Promise<number | null> {
    try {
      const fs = await statfs(path);
      return fs.bsize * fs.bavail;
    } catch {
      return null;
    }
  }

  async probeHttp(url: string, budgetMs: number): Promise<HttpProbeResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), budgetMs);
    try {
      // Any HTTP response — any status — proves the endpoint is reachable.
      await fetch(url, { method: "HEAD", redirect: "follow", signal: controller.signal });
      return "ok";
    } catch (err) {
      return classifyProbeFailure(err);
    } finally {
      clearTimeout(timer);
    }
  }

  async pypiLatest(name: string): Promise<string | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PYPI_TIMEOUT_MS);
    try {
      const res = await fetch(`${this.#pypiBase}/${encodeURIComponent(name)}/json`, {
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { info?: { version?: unknown } };
      const version = body.info?.version;
      return typeof version === "string" ? version : null;
    } catch {
      // Offline or unavailable — checks degrade to skipped-with-reason, not error.
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async #executableFile(path: string): Promise<boolean> {
    try {
      const st = await fsStat(path);
      if (!st.isFile()) return false;
      await access(path, fsConstants.X_OK);
      return true;
    } catch {
      return false;
    }
  }
}
