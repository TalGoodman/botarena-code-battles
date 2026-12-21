import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: {
      // Always test against live source, not possibly-stale dist builds
      // (same convention as packages/sim/vitest.config.ts).
      '@botarena/lang': fileURLToPath(new URL('../../packages/lang/src/index.ts', import.meta.url)),
      '@botarena/vm': fileURLToPath(new URL('../../packages/vm/src/index.ts', import.meta.url)),
      '@botarena/sim': fileURLToPath(new URL('../../packages/sim/src/index.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.ts'],
  },
});