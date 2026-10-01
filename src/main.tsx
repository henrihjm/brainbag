// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
