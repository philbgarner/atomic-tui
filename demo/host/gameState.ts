// What the HUD knows about the game, from the game's events. Pure.
export interface GameState {
  hp: number
  maxHp: number
  level: string
  over: boolean
}

export const NO_GAME: GameState = { hp: 0, maxHp: 0, level: '', over: false }

export type GameEvent = { type: 'hp'; hp: number; maxHp: number } | { type: 'level'; name: string } | { type: 'over' }

/** The same object when nothing changes. */
export function nextGameState(state: GameState, event: GameEvent): GameState {
  switch (event.type) {
    case 'hp':
      if (event.hp === state.hp && event.maxHp === state.maxHp) return state
      return { ...state, hp: event.hp, maxHp: event.maxHp }
    case 'level':
      if (event.name === state.level && !state.over) return state
      return { ...state, level: event.name, over: false }
    case 'over':
      return state.over ? state : { ...state, over: true }
  }
}

/** Keys of `ThemeColors`. */
export type LogTone = 'text' | 'textDim' | 'good' | 'warning' | 'danger' | 'info'

const TONES = new Map<string, LogTone>([
  ['damage', 'danger'],
  ['monster', 'good'],
  ['alert', 'warning'],
  ['engage', 'warning'],
  ['combat_initiative', 'warning'],
  ['loot', 'info'],
  ['combat', 'textDim'],
  ['state', 'textDim'],
  ['move', 'textDim'],
  ['trigger', 'textDim'],
])

export function logTone(kind: string): LogTone {
  return TONES.get(kind) ?? 'text'
}
