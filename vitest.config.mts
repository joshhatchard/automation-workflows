import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(import.meta.dirname, 'src/shared'),
      '@': resolve(import.meta.dirname, 'src/renderer/src')
    }
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    // Renderer tests opt in with a `// @vitest-environment jsdom` first line.
    environment: 'node',
    // Engine, storage and template dry-run tests do real file work; CI runners under
    // full parallel load can take longer than the 5s default (seen on PR #61).
    testTimeout: 20_000,
    hookTimeout: 20_000
  }
})
