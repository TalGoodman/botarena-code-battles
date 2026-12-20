import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: {
      // Always test against live source, not possibly-stale dist builds.
      '@botarena/lang': fileURLToPath(new URL('../lang/src/index.ts', import.meta.url)),
      '@botarena/vm': fileURLToPath(new URL('../vm/src/index.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
