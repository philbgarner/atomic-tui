// Where the game and its frame go on the page. Pure.
import type { GridMetrics } from 'atomic-tui'

export const GAME_WIDTH = 320
export const GAME_HEIGHT = 200

/** Device pixels, except `frame`. */
export interface GamePlacement {
  /** Device pixels per game pixel, whole. */
  scale: number
  /** The game's top left on the page. */
  x: number
  y: number
  /** In cells, border included. */
  frame: { x: number; y: number; cols: number; rows: number }
  /** Edges on the page; the game is only shown inside. */
  clip: { left: number; top: number; right: number; bottom: number }
}

export function placeGame(grid: GridMetrics, deviceWidth: number, deviceHeight: number): GamePlacement | null {
  const scale = Math.floor(Math.min(deviceWidth / GAME_WIDTH, deviceHeight / GAME_HEIGHT))
  if (!(scale >= 1) || grid.cols < 3 || grid.rows < 3) return null
  const cw = 9 * grid.scale
  const ch = 16 * grid.scale
  const cols = Math.min(Math.floor((GAME_WIDTH * scale) / cw) + 2, grid.cols)
  const rows = Math.min(Math.floor((GAME_HEIGHT * scale) / ch) + 2, grid.rows)
  const frame = { x: Math.floor((grid.cols - cols) / 2), y: Math.floor((grid.rows - rows) / 2), cols, rows }
  const holeX = grid.left + (frame.x + 1) * cw
  const holeY = grid.top + (frame.y + 1) * ch
  const holeW = (cols - 2) * cw
  const holeH = (rows - 2) * ch
  // Half a cell under the frame on every side, so that nothing of the game shows outside it.
  const overX = Math.floor(cw / 2)
  const overY = Math.floor(ch / 2)
  return {
    scale,
    x: holeX + Math.floor((holeW - GAME_WIDTH * scale) / 2),
    y: holeY + Math.floor((holeH - GAME_HEIGHT * scale) / 2),
    frame,
    clip: { left: holeX - overX, top: holeY - overY, right: holeX + holeW + overX, bottom: holeY + holeH + overY },
  }
}

export function samePlacement(a: GamePlacement | null, b: GamePlacement | null): boolean {
  if (!a || !b) return a === b
  return (
    a.scale === b.scale &&
    a.x === b.x &&
    a.y === b.y &&
    a.frame.x === b.frame.x &&
    a.frame.y === b.frame.y &&
    a.frame.cols === b.frame.cols &&
    a.frame.rows === b.frame.rows &&
    a.clip.left === b.clip.left &&
    a.clip.top === b.clip.top &&
    a.clip.right === b.clip.right &&
    a.clip.bottom === b.clip.bottom
  )
}
