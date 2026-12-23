// Demo page only: the dev server hands out the game files from their own places on disk. Nothing is copied into the repo.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { Plugin } from 'vite'

/** Absolute paths. */
export interface GameFiles {
  runtime: string
  level: string
  example: string
  /** The texture pack's files, without their endings: `.png`, `.json` and `.height.png` are added. */
  pack: string
}

export function gameFiles(env: Record<string, string>, repoRoot: string): GameFiles {
  const at = (value: string) => path.resolve(repoRoot, value)
  return {
    runtime: at(env.GAME_RUNTIME || '../roguelike-dc-edit/dist-runtime/Roguelike-runtime.iife.js'),
    level: at(env.GAME_LEVEL || 'demo/game/level.json'),
    example: at(env.GAME_EXAMPLE || '../roguelike-dc-edit/examples/dungeon.json'),
    pack: at(env.GAME_PACK || 'demo/game/Roguelike-tiles'),
  }
}

const SCRIPT = 'text/javascript; charset=utf-8'
const JSON_TYPE = 'application/json; charset=utf-8'
const PNG = 'image/png'

export function gamePlugin(files: GameFiles): Plugin {
  const served = new Map([
    ['/game/runtime.js', { file: files.runtime, type: SCRIPT }],
    ['/game/level.json', { file: files.level, type: JSON_TYPE }],
    ['/game/example.json', { file: files.example, type: JSON_TYPE }],
    ['/game/pack.json', { file: `${files.pack}.json`, type: JSON_TYPE }],
    ['/game/pack.png', { file: `${files.pack}.png`, type: PNG }],
    ['/game/pack.height.png', { file: `${files.pack}.height.png`, type: PNG }],
  ])
  return {
    name: 'demo-game-files',
    apply: 'serve',
    configureServer(server) {
      // Added here and not in a returned function, so that it runs before Vite's page fallback.
      server.middlewares.use((req, res, next) => {
        const found = served.get((req.url ?? '').split('?')[0])
        if (!found) return next()
        // Another site in the same browser could load these with a script tag, and the game is private.
        const from = req.headers['sec-fetch-site']
        if (from === 'cross-site' || from === 'same-site') {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' })
          res.end('Only for the demo page')
          return
        }
        // Never `next()` from here on: Vite would answer with the page's HTML.
        readFile(found.file).then(
          (content) => {
            res.writeHead(200, { 'Content-Type': found.type, 'Cache-Control': 'no-store' })
            res.end(content)
          },
          () => {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
            res.end(found.file)
          },
        )
      })
    },
  }
}
