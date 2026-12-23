// The only file that knows the game runtime. It is a built file that the dev server reads from disk (see vite.game.ts),
// so its types are written here, for just what is used.
import type { GameEvent } from './gameState'

export interface GameApi {
  pause(): void
  resume(): void
  restart(): Promise<void>
  destroy(): void
  getState(): { hp: number; maxHp: number; dead: boolean; levelName: string | null }
}

interface RuntimeEvents {
  hp: { hp: number; maxHp: number }
  levelchange: { name: string }
  log: { kind: string; text: string }
  partyremoved: object
  error: { error: unknown }
}

interface TexturePack {
  image: string
  json: string
  height?: string
}

interface Runtime {
  load(
    source: unknown,
    options: {
      canvas: HTMLCanvasElement
      sound: boolean
      texturePack?: TexturePack
      on: { [K in keyof RuntimeEvents]?: (event: RuntimeEvents[K]) => void }
    },
  ): Promise<GameApi>
}

export interface StartedGame {
  game: GameApi
  usedExample: boolean
  /** The level is the author's own, but its textures were not found. */
  noPack: boolean
}

const NO_RUNTIME = 'The game runtime is missing. In the dc-edit repo run: npm run build:runtime'
const NO_LEVEL = 'No level found. Save one as demo/game/level.json'

/** At module level, so that StrictMode adds the script once. */
let runtime: Promise<Runtime> | null = null

function loadRuntime(): Promise<Runtime> {
  runtime ??= new Promise<Runtime>((resolve, reject) => {
    const script = document.createElement('script')
    const fail = () => {
      // So that a later try works.
      runtime = null
      script.remove()
      reject(new Error(NO_RUNTIME))
    }
    script.addEventListener('load', () => {
      const found = (window as { Roguelike?: Runtime }).Roguelike
      if (found) resolve(found)
      else fail()
    })
    script.addEventListener('error', fail)
    script.src = '/game/runtime.js'
    document.head.append(script)
  })
  return runtime
}

async function loadLevel(): Promise<{ level: unknown; usedExample: boolean }> {
  let response = await fetch('/game/level.json')
  const usedExample = !response.ok
  if (usedExample) response = await fetch('/game/example.json')
  if (!response.ok) throw new Error(NO_LEVEL)
  return { level: await response.json(), usedExample }
}

/** An exported level only names its textures: the pictures are in a pack of their own. */
async function findPack(): Promise<TexturePack | undefined> {
  const found = async (url: string) => (await fetch(url, { method: 'HEAD' })).ok
  const [json, image, height] = await Promise.all(['/game/pack.json', '/game/pack.png', '/game/pack.height.png'].map(found))
  if (!json || !image) return undefined
  return { json: '/game/pack.json', image: '/game/pack.png', ...(height ? { height: '/game/pack.height.png' } : {}) }
}

/** Loads the game into a canvas that is in the page, and starts it. */
export async function startGame(
  canvas: HTMLCanvasElement,
  onEvent: (event: GameEvent) => void,
  onLog: (kind: string, text: string) => void,
): Promise<StartedGame> {
  const roguelike = await loadRuntime()
  const { level, usedExample } = await loadLevel()
  const texturePack = usedExample ? undefined : await findPack()
  let game: GameApi | null = null
  const hp = ({ hp, maxHp }: { hp: number; maxHp: number }) => onEvent({ type: 'hp', hp, maxHp })
  game = await roguelike.load(level, {
    canvas,
    sound: false,
    ...(texturePack ? { texturePack } : {}),
    // Here and not after loading, so that the first events aren't missed.
    on: {
      hp,
      levelchange: ({ name }) => onEvent({ type: 'level', name }),
      log: ({ kind, text }) => onLog(kind, text),
      error: ({ error }) => onLog('damage', error instanceof Error ? error.message : String(error)),
      // Not `death`: pausing then would freeze the party's death effect.
      partyremoved: () => {
        if (game?.getState().dead) onEvent({ type: 'over' })
      },
    },
  })
  // The runtime sends no `hp` at the start.
  hp(game.getState())
  return { game, usedExample, noPack: !usedExample && !texturePack }
}
