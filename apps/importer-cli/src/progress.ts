// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import type { ProgressSink } from './types.js'

export const silentSink: ProgressSink = {
  note: () => {},
  spin: () => {},
}

const FRAMES = ['|', '/', '-', '\\'] as const
const NON_TTY_STRIDE = 20

/**
 * Minimal dependency-free renderer: rewrites a single stderr line on a TTY,
 * prints sparse lines otherwise. Per-note progress is determinate; wrapped
 * imports only get an honest indeterminate spinner.
 */
export function createStderrSink(stderr: NodeJS.WritableStream, tty: boolean): ProgressSink {
  let frame = 0
  let lastSpinLabel: string | null = null
  const clear = tty ? '\r\x1b[2K' : ''

  return {
    note(done, total, label) {
      if (tty) {
        stderr.write(`${clear}${done}/${total} ${label}`)
        if (done === total) stderr.write('\n')
      } else if (done === total || done % NON_TTY_STRIDE === 0) {
        stderr.write(`${done}/${total} ${label}\n`)
      }
    },
    spin(label) {
      if (!tty) {
        if (label !== lastSpinLabel) {
          lastSpinLabel = label
          stderr.write(`${label}…\n`)
        }
        return
      }
      stderr.write(`${clear}${FRAMES[frame % FRAMES.length]} ${label}`)
      frame += 1
    },
  }
}
