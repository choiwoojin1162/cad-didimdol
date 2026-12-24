import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { coach } from './server/coach.mjs'
export default defineConfig({
  plugins: [react(), coach()], base: './', worker: { format: 'es' },
  optimizeDeps: { exclude: ['replicad-opencascadejs'] },
  build: { chunkSizeWarningLimit: 2000 },
})
