import { useEffect, useReducer, useState, type RefObject } from 'react'
import { createLog, type MessageLog, type ThemeColors } from 'atomic-tui'
import { NO_GAME, logTone, nextGameState, type GameState, type LogTone } from './gameState'
import { startGame, type GameApi } from './loadGame'
import { GAME_HEIGHT, GAME_WIDTH } from './placement'

export interface GameHandle {
  state: GameState
  log: MessageLog
  status: 'loading' | 'playing' | 'failed'
  /** Why it failed. */
  message: string
  game: GameApi | null
}

const NO_LEVEL_EXPORTED = 'No level at demo/game/level.json, so this is the example level. Nothing in it can hurt you.'
const NO_PACK_EXPORTED = 'No texture pack: stand-in textures. See README.'

// `--game` is set by GameView. With a CSS width and height instead, game pixels come out uneven at some zooms.
const CANVAS_STYLE = [
  'position: absolute',
  'left: 0',
  'top: 0',
  `width: ${GAME_WIDTH}px`,
  `height: ${GAME_HEIGHT}px`,
  'image-rendering: pixelated',
  'transform-origin: 0 0',
  'transform: var(--game)',
].join('; ')

type Loading = Pick<GameHandle, 'status' | 'message' | 'game'>

/** The runtime leaves the WebGL context of a canvas it was given, and a browser has only so many. */
function end(game: GameApi, canvas: HTMLCanvasElement): void {
  game.destroy()
  canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
}

/** Runs the game in a new canvas in `holder` while mounted. */
export function useGame(holder: RefObject<HTMLElement | null>, colors: ThemeColors): GameHandle {
  const [state, dispatch] = useReducer(nextGameState, NO_GAME)
  const [log] = useState(() => createLog())
  const [loading, setLoading] = useState<Loading>({ status: 'loading', message: '', game: null })
  // Only the first one counts: the game is started once.
  const [palette] = useState(colors)

  useEffect(() => {
    // A new one each time: a destroyed game leaves its canvas with a used WebGL context.
    const canvas = document.createElement('canvas')
    canvas.width = GAME_WIDTH
    canvas.height = GAME_HEIGHT
    canvas.style.cssText = CANVAS_STYLE
    holder.current!.append(canvas)

    // `load` can't be cancelled, so what arrives afterwards is thrown away.
    let cancelled = false
    let game: GameApi | null = null
    const add = (tone: LogTone, text: string) => log.add(text, { color: palette[tone] })
    startGame(
      canvas,
      (event) => {
        if (!cancelled) dispatch(event)
      },
      (kind, text) => {
        if (!cancelled) add(logTone(kind), text)
      },
    ).then(
      (started) => {
        if (cancelled) return end(started.game, canvas)
        game = started.game
        if (started.usedExample) add('warning', NO_LEVEL_EXPORTED)
        if (started.noPack) add('warning', NO_PACK_EXPORTED)
        setLoading({ status: 'playing', message: '', game })
      },
      (error: unknown) => {
        if (cancelled) return
        const message = error instanceof Error ? error.message : String(error)
        setLoading({ status: 'failed', message, game: null })
      },
    )
    return () => {
      cancelled = true
      if (game) end(game, canvas)
      canvas.remove()
    }
  }, [holder, log, palette])

  return { state, log, ...loading }
}
