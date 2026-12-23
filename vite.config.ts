// Demo page only. The library is built by vite.lib.config.ts.
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { gameFiles, gamePlugin } from './vite.game.ts'

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url))

export default defineConfig(({ mode }) => {
  // `GAME_*` from the environment and from demo/.env.local: where the `?host` page's game is.
  const env = loadEnv(mode, path('./demo'), 'GAME_')
  return {
    root: 'demo',
    plugins: [react(), gamePlugin(gameFiles(env, path('.')))],
    resolve: {
      alias: [
        { find: /^atomic-tui$/, replacement: path('./src/core/index.ts') },
        { find: /^atomic-tui\/react$/, replacement: path('./src/react/index.ts') },
      ],
    },
  }
})
