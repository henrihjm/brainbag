import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The mobile PWA is a standalone package. The wiring PR adds the PWA manifest
// and service worker; until then this is a plain SPA shell running on mock
// adapters (spec: mobile/pwa, art_grmEfFko).
export default defineConfig({
  plugins: [react()],
})
