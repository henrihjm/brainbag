// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import markUrl from '../../brand/logo/mark.svg'

/**
 * Mark + wordmark lockup for the app-title heading. The word renders as text
 * in the loaded Geist — the wordmark's own specification — instead of the SVG
 * wordmark, which would fall back to a system font inside an <img>.
 */
export function Lockup() {
  return (
    <h1 className="lockup">
      <img src={markUrl} alt="" aria-hidden="true" />
      brainbag
    </h1>
  )
}
