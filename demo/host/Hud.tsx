// Everything drawn over the game, all of it with atomic-tui.
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { withAlpha, type CellPainter, type ControlView } from 'atomic-tui'
import {
  Bar, Button, Checkbox, Dialog, Draw, Label, Log, Menu, Slider, Stack, Text, useShortcut, useTheme,
} from 'atomic-tui/react'
import type { GamePlacement } from './placement'
import type { GameHandle } from './useGame'

export interface HudProps {
  placement: GamePlacement
  handle: GameHandle
  crt: boolean
  onCrt(on: boolean): void
  textSize: number
  onTextSize(size: number): void
}

/** The frame around the game, with the level's name. The inside is left empty, so the game gets the mouse there. */
function Frame({ frame, title }: { frame: GamePlacement['frame']; title: string }) {
  const { colors } = useTheme()
  const { x, y, cols, rows } = frame
  const draw = useCallback(
    (painter: CellPainter, _c: ControlView) => {
      painter.box(0, 0, cols, rows, { border: 'single', fg: colors.border, bg: colors.surface })
      const room = cols - 6
      if (title && room > 0) {
        painter.text(2, 0, ` ${[...title].slice(0, room).join('')} `, { fg: colors.title, bg: colors.surface })
      }
    },
    [cols, rows, title, colors],
  )
  return <Draw x={x} y={y} width={cols} height={rows} draw={draw} />
}

export function Hud({ placement, handle, crt, onCrt, textSize, onTextSize }: HudProps): ReactNode {
  const { state, log, status, message, game } = handle
  const { colors } = useTheme()
  const [screen, setScreen] = useState<'none' | 'menu' | 'options'>('none')
  const shown = state.over ? 'over' : screen
  // The text size moves the slider itself, so it is applied only when a drag ends.
  const [draft, setDraft] = useState(textSize)
  const [logStyle] = useState(() => ({ background: withAlpha(colors.surface, 0.8) }))
  // On a background of its own, to be read over bright walls.
  const [hpLabel] = useState(() => [{ text: 'HP', fg: colors.textStrong, bg: colors.surface }])
  const { frame } = placement

  // Not `whileModal`: with something open, Escape closes that instead.
  useShortcut('Escape', () => setScreen('menu'))

  useEffect(() => {
    if (!game) return
    if (shown === 'none') game.resume()
    else game.pause()
  }, [game, shown])

  const restart = () => {
    setScreen('none')
    game?.restart().catch((error: unknown) => {
      log.add(`Restart failed: ${error instanceof Error ? error.message : String(error)}`, { color: colors.danger })
    })
  }
  const select = (id: string) => {
    if (id === 'options') {
      setDraft(textSize)
      setScreen('options')
    } else if (id === 'restart') restart()
  }
  // Also after `select`, so it must not close what that opened.
  const closeMenu = () => setScreen((s) => (s === 'menu' ? 'none' : s))

  return (
    <>
      <Frame frame={frame} title={state.level} />
      <Stack x={frame.x + 1} y={frame.y + 1} width={frame.cols - 2} height={frame.rows - 2}>
        {status === 'playing' && <Bar at="top-left" width={24} passThrough label={hpLabel} value={state.hp} max={state.maxHp} />}
        <Button at="top-right" onClick={() => setScreen('menu')}>Menu</Button>
        <Log at="bottom-left" passThrough width="60%" maxWidth={60} height={5} log={log} style={logStyle} />
        {status === 'loading' && <Text at="center">Loading...</Text>}
        {status === 'failed' && <Text at="center" width={40} style={{ text: colors.danger }}>{message}</Text>}
      </Stack>
      <Menu
        open={shown === 'menu'}
        items={[
          { id: 'resume', label: 'Resume' },
          { id: 'options', label: 'Options...' },
          { id: 'restart', label: 'Restart', disabled: !game },
        ]}
        onSelect={select}
        onClose={closeMenu}
      />
      <Dialog open={shown === 'options'} title="Options" onClose={() => setScreen('none')}>
        <Checkbox value={crt} onChange={onCrt}>CRT effect</Checkbox>
        <Label>Text size</Label>
        <Slider value={draft} min={1} max={3} step={1} onChange={setDraft} onCommit={onTextSize} />
        <Button alignSelf="end" onClick={() => setScreen('none')}>Close</Button>
      </Dialog>
      {/* Without `onClose`: Escape must not close it. */}
      <Dialog open={shown === 'over'} title="Game over">
        <Text>You died.</Text>
        <Button alignSelf="center" onClick={restart}>Try again</Button>
      </Dialog>
    </>
  )
}
