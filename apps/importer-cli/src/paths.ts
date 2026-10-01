// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import path from 'node:path'

/** Home dir + process env, injectable for tests. */
export interface HomeEnv {
  home: string
  env: NodeJS.ProcessEnv
}

/**
 * The brainbag state dir: `$XDG_STATE_HOME/brainbag` or `~/.local/state/brainbag`.
 * Manifests and backups live here — never inside the store, or bm would index
 * them as notes (spec art_nax4Okr5, locked decision 4).
 */
export function stateDir(paths: HomeEnv): string {
  const xdg = paths.env.XDG_STATE_HOME
  const base = xdg !== undefined && xdg.length > 0 && path.isAbsolute(xdg)
    ? xdg
    : path.join(paths.home, '.local', 'state')
  return path.join(base, 'brainbag')
}

export function manifestsDir(paths: HomeEnv): string {
  return path.join(stateDir(paths), 'manifests')
}

export function backupsDir(paths: HomeEnv): string {
  return path.join(stateDir(paths), 'backups')
}

/**
 * Resolve the Basic Memory store path, in order: `BRAINBAG_STORE` env override,
 * the default project from `~/.basic-memory/config.json`, then `~/basic-memory`.
 */
export async function resolveStorePath(
  paths: HomeEnv,
  readTextFile: (file: string) => Promise<string | null>,
): Promise<string> {
  const override = paths.env.BRAINBAG_STORE
  if (override !== undefined && override.length > 0) return override
  const configRaw = await readTextFile(path.join(paths.home, '.basic-memory', 'config.json'))
  if (configRaw !== null) {
    const fromConfig = defaultProjectPath(configRaw)
    if (fromConfig !== null) return fromConfig
  }
  return path.join(paths.home, 'basic-memory')
}

/** Extract the default project's path from bm's config; null when absent/malformed. */
function defaultProjectPath(configRaw: string): string | null {
  let config: unknown
  try {
    config = JSON.parse(configRaw)
  } catch {
    return null // malformed config falls through to the default location
  }
  if (typeof config !== 'object' || config === null) return null
  const record = config as { default_project?: unknown; projects?: unknown }
  if (typeof record.default_project !== 'string') return null
  if (typeof record.projects !== 'object' || record.projects === null) return null
  const project = (record.projects as Record<string, unknown>)[record.default_project]
  if (typeof project !== 'object' || project === null) return null
  const projectPath = (project as { path?: unknown }).path
  return typeof projectPath === 'string' && projectPath.length > 0 ? projectPath : null
}
