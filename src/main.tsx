// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
// Brand kit (brand/README.md): Geist Sans variable + Geist Mono, then tokens.
// @fontsource-variable/geist registers the family 'Geist Variable', which the
// token sans stack includes.
import '@fontsource-variable/geist'
import '@fontsource/geist-mono'
import '../brand/tokens.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
