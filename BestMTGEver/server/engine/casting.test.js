import { describe, it, expect, beforeEach, vi } from 'vitest'
import { drainQueue } from './events.js'
import { makeGameState } from './testHelpers.js'

// Mock cardLoader before importing casting so getCard returns test cards.
vi.mock('./cardLoader.js', () => {
  const cards = {
    'test_instant': {
      id: 'test_instant',
      name: 'Test Instant',
      type: 'Instant',
      cost: { R: 1 },
      cmc: 1,
      color: ['R'],
      keywords: [],
      abilities: [{ type: 'triggered', effects: [{ type: 'DEAL_DAMAGE', amount: 2, target: { type: 'player', player: 'p2' } }] }],
      handler: null,
      implemented: true,
    },
    'test_sorcery': {
      id: 'test_sorcery',
      name: 'Test Sorcery',
      type: 'Sorcery',
      cost: { generic: 2 },
      cmc: 2,
      color: [],
      keywords: [],
      abilities: [{ type: 'triggered', effects: [{ type: 'DRAW_CARDS', player: 'controller', amount: 2 }] }],
      handler: null,
      implemented: true,
    },
    'test_creature': {
      id: 'test_creature',
      name: 'Test Creature',
      type: 'Creature',
      cost: { G: 1, generic: 1 },
      cmc: 2,
      color: ['G'],
      keywords: [],
      abilities: [],
      handler: null,
      power: 2,
      toughness: 2,
      subtypes: ['Beast'],
      supertypes: [],
      implemented: true,
    },
    'test_land': {
      id: 'test_land',
      name: 'Test Forest',
      type: 'Land',
      cost: {},
      cmc: 0,
      color: [],
      keywords: [],
      abilities: [],
      handler: null,
      landTypes: ['Forest'],
      implemented: true,
    },
    'test_flash': {
      id: 'test_flash',
      name: 'Test Flash Creature',
      type: 'Creature',
      cost: { W: 1 },
      cmc: 1,
      color: ['W'],
      keywords: ['flash'],
      abilities: [],
      handler: null,
      power: 1,
      toughness: 1,
      subtypes: [],
      supertypes: [],
      implemented: true,
    },
  }
  return {
    getCard: vi.fn((id) => {
      if (!cards[id]) throw new Error(`[cardLoader] getCard: card not found: ${id}`)
      return cards[id]
    }),
    getAllCards: vi.fn(() => Object.values(cards)),
    getImplementedCards: vi.fn(() => Object.values(cards).filter(c => c.implemented)),
    getCardsBySet: vi.fn(() => []),
  }
})

import { canCast, castSpell, playLand } from './casting.js'

function mainPhaseState(overrides = {}) {
  return makeGameState({
    phase: 'MAIN_1',
    step: 'NONE',
    turn: { number: 2, activePlayer: 'p1' },
    priority: 'p1',
    ...overrides,
  })
}

beforeEach(() => {
  drainQueue()
})

// ─── canCast ──────────────────────────────────────────────────────────────────

describe('canCast', () => {
  it('returns legal=false when card is not in hand', () => {
    const state = mainPhaseState({ players: { p1: { manaPool: { R: 1, W: 0, U: 0, B: 0, G: 0, C: 0 } } } })
    const result = canCast(state, 'p1', 'test_instant')
    expect(result.legal).toBe(false)
    expect(result.reason).toMatch(/not in/)
  })

  it('returns legal=false when casting sorcery outside main phase', () => {
    const state = makeGameState({
      phase: 'COMBAT',
      step: 'DECLARE_ATTACKERS',
      priority: 'p1',
      players: {
        p1: {
          hand: ['test_sorcery'],
          manaPool: { R: 0, W: 0, U: 0, B: 0, G: 2, C: 2 },
        }
      }
    })
    const result = canCast(state, 'p1', 'test_sorcery')
    expect(result.legal).toBe(false)
    expect(result.reason).toMatch(/main phase/)
  })

  it('returns legal=false when sorcery would be cast with stack non-empty', () => {
    const state = mainPhaseState({
      players: { p1: { hand: ['test_sorcery'], manaPool: { R: 0, W: 0, U: 0, B: 0, G: 0, C: 2 } } },
      stack: [{ id: 'existing', type: 'spell', cardId: 'other', controller: 'p2', targets: [], xValue: 0, effects: [] }],
    })
    const result = canCast(state, 'p1', 'test_sorcery')
    expect(result.legal).toBe(false)
    expect(result.reason).toMatch(/empty stack/)
  })

  it('returns legal=false when player lacks mana', () => {
    const state = mainPhaseState({
      players: { p1: { hand: ['test_instant'] } }
    })
    // p1 has empty mana pool
    const result = canCast(state, 'p1', 'test_instant')
    expect(result.legal).toBe(false)
    expect(result.reason).toMatch(/cannot pay cost/)
  })

  it('returns legal=false when player does not have priority', () => {
    const state = mainPhaseState({
      priority: 'p2',
      players: { p1: { hand: ['test_instant'], manaPool: { R: 1, W: 0, U: 0, B: 0, G: 0, C: 0 } } }
    })
    const result = canCast(state, 'p1', 'test_instant')
    expect(result.legal).toBe(false)
    expect(result.reason).toMatch(/priority/)
  })

  it('returns legal=true for a castable instant during combat', () => {
    const state = makeGameState({
      phase: 'COMBAT',
      step: 'DECLARE_ATTACKERS',
      priority: 'p1',
      players: {
        p1: {
          hand: ['test_instant'],
          manaPool: { R: 1, W: 0, U: 0, B: 0, G: 0, C: 0 }
        }
      }
    })
    expect(canCast(state, 'p1', 'test_instant').legal).toBe(true)
  })

  it('returns legal=true for a sorcery when conditions are met', () => {
    const state = mainPhaseState({
      players: { p1: { hand: ['test_sorcery'], manaPool: { R: 0, W: 0, U: 0, B: 0, G: 0, C: 2 } } }
    })
    expect(canCast(state, 'p1', 'test_sorcery').legal).toBe(true)
  })
})

// ─── castSpell ────────────────────────────────────────────────────────────────

describe('castSpell', () => {
  it('removes the card from the caster\'s hand', () => {
    const state = mainPhaseState({
      players: { p1: { hand: ['test_instant'], manaPool: { R: 1, W: 0, U: 0, B: 0, G: 0, C: 0 } } }
    })
    const snapshot = structuredClone(state)
    const next = castSpell(state, 'p1', 'test_instant')
    expect(next.players.p1.hand).not.toContain('test_instant')
    // Original not mutated
    expect(state).toEqual(snapshot)
  })

  it('places a StackItem on the stack', () => {
    const state = mainPhaseState({
      players: { p1: { hand: ['test_instant'], manaPool: { R: 1, W: 0, U: 0, B: 0, G: 0, C: 0 } } }
    })
    const next = castSpell(state, 'p1', 'test_instant')
    expect(next.stack.length).toBe(1)
    const item = next.stack[0]
    expect(item.cardId).toBe('test_instant')
    expect(item.controller).toBe('p1')
    expect(item.type).toBe('spell')
  })

  it('deducts mana from the pool after casting', () => {
    const state = mainPhaseState({
      players: { p1: { hand: ['test_instant'], manaPool: { R: 2, W: 0, U: 0, B: 0, G: 0, C: 0 } } }
    })
    const next = castSpell(state, 'p1', 'test_instant')
    expect(next.players.p1.manaPool.R).toBe(1)  // paid 1 R
  })

  it('fires the SPELL_CAST event', () => {
    const state = mainPhaseState({
      players: { p1: { hand: ['test_instant'], manaPool: { R: 1, W: 0, U: 0, B: 0, G: 0, C: 0 } } }
    })
    castSpell(state, 'p1', 'test_instant')
    const events = drainQueue()
    const cast = events.find(e => e.type === 'SPELL_CAST')
    expect(cast).toBeDefined()
    expect(cast.payload.cardId).toBe('test_instant')
    expect(cast.payload.controller).toBe('p1')
  })

  it('throws when casting is illegal (card not in hand)', () => {
    const state = mainPhaseState({
      players: { p1: { manaPool: { R: 1, W: 0, U: 0, B: 0, G: 0, C: 0 } } }
    })
    expect(() => castSpell(state, 'p1', 'test_instant')).toThrow('[casting]')
  })

  it('does not mutate the original state', () => {
    const state = mainPhaseState({
      players: { p1: { hand: ['test_instant'], manaPool: { R: 1, W: 0, U: 0, B: 0, G: 0, C: 0 } } }
    })
    const snapshot = structuredClone(state)
    castSpell(state, 'p1', 'test_instant')
    expect(state).toEqual(snapshot)
  })

  it('includes a RETURN_TO_BATTLEFIELD effect for creature spells', () => {
    const state = mainPhaseState({
      players: { p1: { hand: ['test_creature'], manaPool: { R: 0, W: 0, U: 0, B: 0, G: 2, C: 0 } } }
    })
    const next = castSpell(state, 'p1', 'test_creature')
    const item = next.stack[0]
    const rtb = item.effects.find(e => e.type === 'RETURN_TO_BATTLEFIELD')
    expect(rtb).toBeDefined()
    expect(rtb.cardId).toBe('test_creature')
    expect(rtb.controller).toBe('p1')
  })

  it('increments spellsCastByPlayer', () => {
    const state = mainPhaseState({
      players: { p1: { hand: ['test_instant'], manaPool: { R: 1, W: 0, U: 0, B: 0, G: 0, C: 0 } } }
    })
    const next = castSpell(state, 'p1', 'test_instant')
    expect(next.turnState.spellsCastByPlayer.p1).toBe(1)
  })
})

// ─── playLand ─────────────────────────────────────────────────────────────────

describe('playLand', () => {
  it('removes the land from hand and puts it on the battlefield', () => {
    const state = mainPhaseState({
      players: { p1: { hand: ['test_land'] } }
    })
    const snapshot = structuredClone(state)
    const next = playLand(state, 'p1', 'test_land')
    expect(next.players.p1.hand).not.toContain('test_land')
    expect(next.battlefield.some(p => p.cardId === 'test_land')).toBe(true)
    expect(state).toEqual(snapshot)
  })

  it('increments landsPlayedThisTurn', () => {
    const state = mainPhaseState({
      players: { p1: { hand: ['test_land'] } }
    })
    const next = playLand(state, 'p1', 'test_land')
    expect(next.players.p1.landsPlayedThisTurn).toBe(1)
  })

  it('throws when playing a second land in a turn', () => {
    const state = mainPhaseState({
      players: { p1: { hand: ['test_land'], landsPlayedThisTurn: 1, maxLandsPerTurn: 1 } }
    })
    expect(() => playLand(state, 'p1', 'test_land')).toThrow('already played')
  })

  it('throws when playing a land outside main phase', () => {
    const state = makeGameState({
      phase: 'COMBAT',
      step: 'DECLARE_ATTACKERS',
      turn: { number: 1, activePlayer: 'p1' },
      priority: 'p1',
      players: { p1: { hand: ['test_land'] } }
    })
    expect(() => playLand(state, 'p1', 'test_land')).toThrow('main phase')
  })

  it('fires LAND_PLAYED event', () => {
    const state = mainPhaseState({
      players: { p1: { hand: ['test_land'] } }
    })
    playLand(state, 'p1', 'test_land')
    const events = drainQueue()
    const landEvent = events.find(e => e.type === 'LAND_PLAYED')
    expect(landEvent).toBeDefined()
    expect(landEvent.payload.cardId).toBe('test_land')
    expect(landEvent.payload.player).toBe('p1')
  })

  it('allows playing two lands when maxLandsPerTurn is 2', () => {
    const state = mainPhaseState({
      players: { p1: { hand: ['test_land'], landsPlayedThisTurn: 1, maxLandsPerTurn: 2 } }
    })
    expect(() => playLand(state, 'p1', 'test_land')).not.toThrow()
  })

  it('does not mutate original state', () => {
    const state = mainPhaseState({
      players: { p1: { hand: ['test_land'] } }
    })
    const snapshot = structuredClone(state)
    playLand(state, 'p1', 'test_land')
    expect(state).toEqual(snapshot)
  })
})
