import { describe, expect, it } from 'vitest'
import { NO_GAME, logTone, nextGameState, type GameState } from './gameState'

const PLAYING: GameState = { hp: 20, maxHp: 20, level: 'Level 1', over: false }

describe('nextGameState', () => {
  it('takes both HP numbers', () => {
    expect(nextGameState(NO_GAME, { type: 'hp', hp: 7, maxHp: 25 })).toEqual({ ...NO_GAME, hp: 7, maxHp: 25 })
  })

  it('takes the level name, and a new level ends game over', () => {
    expect(nextGameState(NO_GAME, { type: 'level', name: 'Level 1' }).level).toBe('Level 1')
    const over = nextGameState(PLAYING, { type: 'over' })
    expect(over.over).toBe(true)
    // Restarting enters the level that was left: the name alone says nothing.
    expect(nextGameState(over, { type: 'level', name: 'Level 1' })).toEqual(PLAYING)
  })

  it('returns the same object when nothing changes', () => {
    expect(nextGameState(PLAYING, { type: 'hp', hp: 20, maxHp: 20 })).toBe(PLAYING)
    expect(nextGameState(PLAYING, { type: 'level', name: 'Level 1' })).toBe(PLAYING)
    const over = { ...PLAYING, over: true }
    expect(nextGameState(over, { type: 'over' })).toBe(over)
  })
})

describe('logTone', () => {
  it.each([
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
    ['something new', 'text'],
    ['constructor', 'text'],
  ])('%s is %s', (kind, tone) => {
    expect(logTone(kind)).toBe(tone)
  })
})
