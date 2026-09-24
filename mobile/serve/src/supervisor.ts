import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import type { Readable } from "node:stream";
import type { WatcherState } from "./types.js";

/**
 * Adapter seam around child_process.spawn so supervision is testable with a
 * fake child — no basic-memory binary needed in the test suite.
 */
export interface ChildHandle {
  kill(signal: NodeJS.Signals): boolean;
  onExit(listener: () => void): void;
  onError(listener: (err: Error) => void): void;
  onStderr(listener: (line: string) => void): void;
}

export type SpawnFn = (command: string, args: readonly string[]) => ChildHandle;

export const realSpawn: SpawnFn = (command, args) => {
  const child: ChildProcess = spawn(command, args, {
    stdio: ["ignore", "ignore", "pipe"],
  });
  return {
    kill: (signal) => child.kill(signal),
    onExit: (listener) => child.on("exit", () => listener()),
    onError: (listener) => child.on("error", listener),
    onStderr: (listener) => {
      const stderr: Readable | null = child.stderr;
      if (!stderr) return;
      stderr.setEncoding("utf8");
      stderr.on("data", (chunk: string) => {
        for (const line of chunk.split("\n")) {
          if (line.trim().length > 0) listener(line);
        }
      });
    },
  };
};

export interface SupervisorOptions {
  /** Full command to spawn, e.g. ['basic-memory', 'mcp', '--transport', ...]. */
  readonly command: readonly string[];
  /** Readiness probe — an MCP initialize handshake against the child. */
  readonly probe: () => Promise<boolean>;
  readonly spawnImpl?: SpawnFn;
  readonly restartDelayMs?: number;
  readonly maxRestartDelayMs?: number;
  readonly probeIntervalMs?: number;
  readonly killGraceMs?: number;
  readonly onLog?: (line: string) => void;
  readonly onStateChange?: (state: WatcherState) => void;
}

const DEFAULT_RESTART_DELAY_MS = 1_000;
const DEFAULT_MAX_RESTART_DELAY_MS = 30_000;
const DEFAULT_PROBE_INTERVAL_MS = 2_000;
const DEFAULT_KILL_GRACE_MS = 5_000;

/**
 * Supervises the basic-memory MCP child on loopback. Owning the child's
 * lifecycle is what makes a fresh install work first try: the child's first
 * lifespan runs the DB migrations and initial indexing that CLI tools would
 * otherwise trip over. On death it restarts with capped exponential backoff
 * and re-probes readiness; a successful probe resets the backoff.
 */
export class McpSupervisor {
  private child: ChildHandle | null = null;
  private state: WatcherState = "starting";
  private stopping = false;
  private restartTimer: NodeJS.Timeout | null = null;
  private restartAttempt = 0;

  constructor(private readonly options: SupervisorOptions) {}

  getState(): WatcherState {
    return this.state;
  }

  start(): void {
    this.spawnChild();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    const handle = this.child;
    if (!handle) return;
    this.child = null;
    if (!handle.kill("SIGTERM")) return; // already gone
    const exited = new Promise<void>((resolve) =>
      handle.onExit(() => resolve()),
    );
    const grace = this.options.killGraceMs ?? DEFAULT_KILL_GRACE_MS;
    const killTimer = setTimeout(() => handle.kill("SIGKILL"), grace);
    killTimer.unref();
    await exited;
    this.setState("down");
  }

  private spawnChild(): void {
    if (this.stopping) return;
    const [command, ...args] = this.options.command;
    if (command === undefined)
      throw new Error("supervisor command must not be empty");
    const handle = (this.options.spawnImpl ?? realSpawn)(command, args);
    this.child = handle;
    this.setState("starting");

    let dead = false;
    const onDeath = (): void => {
      if (dead || this.stopping || this.child !== handle) return;
      dead = true;
      this.child = null;
      this.setState("down");
      this.scheduleRestart();
    };
    // ENOENT fires 'error' (and may never fire 'exit'); a real exit fires
    // 'exit' — the guard makes the first of the two the only death signal.
    handle.onExit(onDeath);
    handle.onError(onDeath);
    handle.onStderr((line) => this.options.onLog?.(line));
    void this.probeLoop(handle);
  }

  private async probeLoop(handle: ChildHandle): Promise<void> {
    while (!this.stopping && this.child === handle) {
      let ready = false;
      try {
        ready = await this.options.probe();
      } catch (err) {
        this.options.onLog?.(`probe failed: ${describe(err)}`);
      }
      if (this.stopping || this.child !== handle) return;
      if (ready) {
        this.restartAttempt = 0;
        this.setState("up");
        return;
      }
      await sleep(this.options.probeIntervalMs ?? DEFAULT_PROBE_INTERVAL_MS);
    }
  }

  private scheduleRestart(): void {
    if (this.stopping || this.restartTimer) return;
    const base = this.options.restartDelayMs ?? DEFAULT_RESTART_DELAY_MS;
    const max = this.options.maxRestartDelayMs ?? DEFAULT_MAX_RESTART_DELAY_MS;
    const delay = Math.min(base * 2 ** this.restartAttempt, max);
    this.restartAttempt += 1;
    this.options.onLog?.(`basic-memory child died — restarting in ${delay}ms`);
    const timer = setTimeout(() => {
      this.restartTimer = null;
      this.spawnChild();
    }, delay);
    timer.unref();
    this.restartTimer = timer;
  }

  private setState(state: WatcherState): void {
    if (this.state === state) return;
    this.state = state;
    this.options.onStateChange?.(state);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
