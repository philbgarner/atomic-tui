import { useEffect, useState } from 'react'
import type { Tui } from 'atomic-tui'
import { placeGame, samePlacement, type GamePlacement } from './placement'

/** Where the game goes under this UI's frame, or null without a UI or without room. */
export function usePlacement(tui: Tui | null): GamePlacement | null {
  const [placement, setPlacement] = useState<GamePlacement | null>(null)
  useEffect(() => {
    const replace = (next: GamePlacement | null) =>
      setPlacement((old) => (samePlacement(old, next) ? old : next))
    if (!tui) {
      replace(null)
      return
    }
    const update = () => {
      const { grid, canvas } = tui.renderer
      replace(placeGame(grid, canvas.width, canvas.height))
    }
    update()
    const stop = tui.renderer.onGridChange(update)
    // A change of zoom can leave the grid the same. The canvas gets its new size from a ResizeObserver, which runs after
    // the animation frames of the same rendering step, so it takes a second frame to see it.
    let request = 0
    const onResize = () => {
      cancelAnimationFrame(request)
      request = requestAnimationFrame(() => {
        request = requestAnimationFrame(update)
      })
    }
    window.addEventListener('resize', onResize)
    return () => {
      stop()
      window.removeEventListener('resize', onResize)
      cancelAnimationFrame(request)
    }
  }, [tui])
  return placement
}
