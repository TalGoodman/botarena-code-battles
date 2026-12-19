import { defineConfig } from 'vite';

// Minimal Vite config — Wave 2 (W2-A) extends this (aliases, dev server, build target).
export default defineConfig({
  server: { port: 5173 },
  build: { target: 'es2022', outDir: 'dist' },
});