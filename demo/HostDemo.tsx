// The library over a real game. The game runs from its built runtime; see README.md, "Demo with a game".
import { useRef, useState } from 'react'
import { crt, defaultTheme, type Tui } from 'atomic-tui'
import { TuiRoot } from 'atomic-tui/react'
import { GameView } from './host/GameView'
import { Hud } from './host/Hud'
import { useGame } from './host/useGame'
import { usePlacement } from './host/usePlacement'

const CRT_ON = [crt]
const CRT_OFF: never[] = []

export function HostDemo() {
  const [tui, setTui] = useState<Tui | null>(null)
  const [crtOn, setCrtOn] = useState(false)
  const [textSize, setTextSize] = useState(2)
  const holder = useRef<HTMLDivElement>(null)
  const handle = useGame(holder, defaultTheme.colors)
  const placement = usePlacement(tui)
  // The HUD stays through a window too small for the game, or an open menu would be forgotten and the game resumed.
  const [last, setLast] = useState(placement)
  if (placement && placement !== last) setLast(placement)
  // Siblings, the UI last: it is on top, and elements inside TuiRoot are never shown.
  return (
    <>
      <GameView ref={holder} placement={placement} />
      <TuiRoot ref={setTui} scale={textSize} minCols={60} minRows={18} effects={crtOn ? CRT_ON : CRT_OFF}>
        {last && (
          <Hud
            placement={last}
            handle={handle}
            crt={crtOn}
            onCrt={setCrtOn}
            textSize={textSize}
            onTextSize={setTextSize}
          />
        )}
      </TuiRoot>
    </>
  )
}
