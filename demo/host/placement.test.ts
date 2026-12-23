import { describe, expect, it } from 'vitest'
import type { GridMetrics } from 'atomic-tui'
import { computeGrid } from '../../src/core/render/geometry'
import { placeGame, samePlacement } from './placement'

/** The plan's table: window, text px, grid (as computeGrid gives it), scale, x, y, frame. */
const TABLE: [number, number, GridMetrics, number, number, number, [number, number, number, number]][] = [
  [1920, 1080, { cols: 106, rows: 33, scale: 2, left: 6, top: 12 }, 5, 160, 40, [8, 0, 90, 33]],
  [1920, 945, { cols: 106, rows: 29, scale: 2, left: 6, top: 8 }, 4, 311, 72, [16, 1, 73, 27]],
  [1366, 768, { cols: 75, rows: 24, scale: 2, left: 8, top: 0 }, 3, 203, 84, [10, 2, 55, 20]],
  [2560, 1440, { cols: 142, rows: 45, scale: 2, left: 2, top: 0 }, 7, 160, 20, [8, 0, 126, 45]],
  // 1080p at 125%
  [1920, 1080, { cols: 71, rows: 22, scale: 3, left: 1, top: 12 }, 5, 159, 40, [5, 0, 61, 22]],
  // 4K at 150%
  [3840, 2160, { cols: 142, rows: 45, scale: 3, left: 3, top: 0 }, 10, 320, 80, [11, 1, 120, 43]],
  // No spare cell
  [1920, 1200, { cols: 106, rows: 37, scale: 2, left: 6, top: 8 }, 6, 0, 0, [0, 0, 106, 37]],
  [1366, 633, { cols: 75, rows: 19, scale: 2, left: 8, top: 12 }, 3, 203, 16, [10, 0, 55, 19]],
  [2880, 1800, { cols: 80, rows: 28, scale: 4, left: 0, top: 4 }, 9, 0, 0, [0, 0, 80, 28]],
]

describe('placeGame', () => {
  it.each(TABLE)('places the game on %i x %i', (width, height, grid, scale, x, y, [fx, fy, cols, rows]) => {
    expect(computeGrid(width, height, grid.scale)).toEqual(grid)
    expect(placeGame(grid, width, height)).toMatchObject({ scale, x, y, frame: { x: fx, y: fy, cols, rows } })
  })

  it('gives nothing when there is no room', () => {
    expect(placeGame(computeGrid(300, 600, 2), 300, 600)).toBeNull()
    expect(placeGame({ cols: 2, rows: 20, scale: 2, left: 0, top: 0 }, 640, 640)).toBeNull()
    expect(placeGame({ cols: 40, rows: 2, scale: 2, left: 0, top: 0 }, 720, 400)).toBeNull()
  })

  it('fills the frame and hides little, at any size', () => {
    const failures: string[] = []
    let placed = 0
    for (let width = 320; width <= 3900; width += 7) {
      for (let height = 200; height <= 2200; height += 5) {
        for (let text = 1; text <= 4; text++) {
          const grid = computeGrid(width, height, text)
          const at = placeGame(grid, width, height)
          if (!at) continue
          placed++
          const axes = [
            { game: 320, cell: 9 * text, start: grid.left, frame: at.frame.x, size: at.frame.cols, all: grid.cols,
              pos: at.x, low: at.clip.left, high: at.clip.right },
            { game: 200, cell: 16 * text, start: grid.top, frame: at.frame.y, size: at.frame.rows, all: grid.rows,
              pos: at.y, low: at.clip.top, high: at.clip.bottom },
          ]
          for (const a of axes) {
            const hole = a.start + (a.frame + 1) * a.cell
            const holeSize = (a.size - 2) * a.cell
            const size = a.game * at.scale
            const hidden = size - holeSize
            const why =
              a.pos > hole || a.pos + size < hole + holeSize ? 'gap inside the frame'
              : hidden >= (a.size < a.all ? 1 : 3) * a.cell ? `hides ${hidden}`
              : a.low < a.start + a.frame * a.cell || a.high > a.start + (a.frame + a.size) * a.cell ? 'clip outside'
              : null
            if (why) failures.push(`${width}x${height} at ${text}: ${why}`)
          }
        }
      }
    }
    expect(placed).toBeGreaterThan(100_000)
    expect(failures.slice(0, 5)).toEqual([])
  })
})

describe('samePlacement', () => {
  const at = (width: number) => placeGame(computeGrid(width, 1080, 2), width, 1080)!

  it('compares every field', () => {
    expect(samePlacement(at(1920), at(1920))).toBe(true)
    expect(samePlacement(at(1920), at(1900))).toBe(false)
    const moved = at(1920)
    expect(samePlacement(at(1920), { ...moved, clip: { ...moved.clip, bottom: 0 } })).toBe(false)
  })

  it('takes two nulls as equal', () => {
    expect(samePlacement(null, null)).toBe(true)
    expect(samePlacement(null, at(1920))).toBe(false)
    expect(samePlacement(at(1920), null)).toBe(false)
  })
})
