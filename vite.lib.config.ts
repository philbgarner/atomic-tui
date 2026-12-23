// Library build. Run once for the ES entries and once with `--mode iife` (see `build:lib`).
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url))

// The baked font is not covered by the library's own licence, so every built script carries its credit.
const banner = `/*! IBM VGA 9x16 font from the Ultimate Oldschool PC Font Pack by VileR (int10h.org), CC BY-SA 4.0
 * https://creativecommons.org/licenses/by-sa/4.0/
 * The library code is not covered by this licence. */`

export default defineConfig(({ mode }) => {
  const iife = mode === 'iife'
  return {
    publicDir: false,
    build: {
      outDir: 'dist',
      sourcemap: true,
      // The IIFE pass runs second and must keep the ES output.
      emptyOutDir: !iife,
      lib: iife
        ? {
            entry: path('./src/core/index.ts'),
            name: 'AtomicTui',
            formats: ['iife'],
            fileName: () => 'atomic-tui.iife.js',
          }
        : {
            // Both entries in one pass so they share one copy of the core. Never build the React
            // entry on its own: a second copy of the core would break module-level state.
            entry: { index: path('./src/core/index.ts'), react: path('./src/react/index.ts') },
            formats: ['es'],
            fileName: (_format, name) => name + '.js',
          },
      rolldownOptions: {
        external: iife ? [] : [/^react(-dom)?($|\/)/],
        // Added after minifying, so it cannot be stripped. Shared chunks get it too.
        output: { postBanner: banner },
      },
    },
  }
})
