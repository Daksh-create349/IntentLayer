import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@intentlayer/core': path.resolve(rootDir, 'packages/core/src/index.ts'),
      '@intentlayer/dom': path.resolve(rootDir, 'packages/dom/src/index.ts'),
      '@intentlayer/react': path.resolve(rootDir, 'packages/react/src/index.ts')
    }
  },
  test: {
    include: ['packages/*/src/**/*.test.{ts,tsx}', 'apps/*/src/**/*.test.{ts,tsx}'],
    environment: 'node',
    globals: false
  }
});
