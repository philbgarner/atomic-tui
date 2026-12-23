import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url))

export default defineConfig({
  resolve: {
    // The same as in vite.config.ts, so that the demo's tests resolve.
    alias: [
      { find: /^atomic-tui$/, replacement: path('./src/core/index.ts') },
      { find: /^atomic-tui\/react$/, replacement: path('./src/react/index.ts') },
    ],
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'demo/**/*.test.ts', 'scripts/**/*.test.ts'],
    environment: 'node',
  },
})
