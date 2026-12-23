import { useImperativeHandle, useLayoutEffect, useRef, type CSSProperties, type ReactNode, type Ref } from 'react'
import type { GamePlacement } from './placement'

const STYLE: CSSProperties = { position: 'absolute', inset: 0, touchAction: 'none' }

/** What the game's canvas goes in. It shows only what is inside the frame. */
export function GameView({ placement, ref }: { placement: GamePlacement | null; ref: Ref<HTMLDivElement> }): ReactNode {
  const own = useRef<HTMLDivElement>(null)
  useImperativeHandle(ref, () => own.current!, [])

  useLayoutEffect(() => {
    const view = own.current!
    if (!placement) return
    const write = () => {
      const d = window.devicePixelRatio
      const { clip, x, y, scale } = placement
      const inset = [clip.top / d, window.innerWidth - clip.right / d, window.innerHeight - clip.bottom / d, clip.left / d]
      view.style.clipPath = `inset(${inset.map((px) => `${px}px`).join(' ')})`
      view.style.setProperty('--game', `translate(${x / d}px, ${y / d}px) scale(${scale / d})`)
    }
    write()
    // A zoom can leave the placement the same in device pixels while the CSS pixels change.
    window.addEventListener('resize', write)
    return () => window.removeEventListener('resize', write)
  }, [placement])

  return <div id="game-view" ref={own} style={placement ? STYLE : { ...STYLE, visibility: 'hidden' }} />
}
