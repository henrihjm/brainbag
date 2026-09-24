// Test-only Environment adapter (spec D4): binds the real Node adapter to a
// fixture home and a fake PATH, and scripts the network/disk answers.
//
// Delegation is deliberate: the spawn/kill path a test exercises through this
// port is the production NodeEnvironment code, not a test double of it. Only
// the answers a fixture cannot know (network reachability, PyPI versions, free
// disk) are scripted stubs — none of them may touch a real network or disk
// state, which is what keeps the suite offline and deterministic.

import { NodeEnvironment } from "../environment/node.ts";
import type { Environment, HttpProbeResult, Platform } from "../types.ts";

export interface TestEnvironmentOptions {
  /** Fixture home — every path the env touches derives from it. */
  home: string;
  /** Directories searched for executables, e.g. the fixture's fake bin. Never the real PATH. */
  pathEnv: string;
  /** Reported platform; default "linux". spawn/which are platform-independent, so the override is safe. */
  platform?: Platform;
  /** Scripted probeHttp answer; default "unreachable". */
  probeHttp?: HttpProbeResult;
  /** Scripted pypiLatest answer; default null (offline). */
  pypiLatest?: string | null;
  /** Scripted diskFree answer; default null (unknown). */
  diskFree?: number | null;
}

export function createTestEnvironment(options: TestEnvironmentOptions): Environment {
  const inner = new NodeEnvironment({ home: options.home, pathEnv: options.pathEnv });
  return {
    platform: options.platform ?? "linux",
    home: options.home,
    which: (name) => inner.which(name),
    pathIncludesDir: (dir) => inner.pathIncludesDir(dir),
    spawn: (cmd, opts) => inner.spawn(cmd, opts),
    readFile: (path) => inner.readFile(path),
    writeFile: (path, content) => inner.writeFile(path, content),
    listFiles: (dir, pattern) => inner.listFiles(dir, pattern),
    stat: (path) => inner.stat(path),
    diskFree: async () => (options.diskFree !== undefined ? options.diskFree : null),
    probeHttp: async () => (options.probeHttp !== undefined ? options.probeHttp : "unreachable"),
    pypiLatest: async () => (options.pypiLatest !== undefined ? options.pypiLatest : null),
  };
}
