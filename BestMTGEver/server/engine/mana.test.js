import { describe, it, expect, beforeEach } from 'vitest'
import { canPayCost, payCost, emptyManaPool, handleXCost } from './mana.js'
import { advancePhase, isMainPhase, isCombatPhase, getCurrentPhase, getCurrentStep } from './phases.js'
import { makeGameState, makePermanent } from './testHelpers.js'
import { drainQueue } from './events.js'

beforeEach(() => {
  drainQueue()
})

// Helper: build a state with specific mana in the pool.
function stateWithPool(slot, pool) {
  return makeGameState({ players: { [slot]: { manaPool: pool } } })
}

// ─── canPayCost ───────────────────────────────────────────────────────────────

describe('canPayCost', () => {
  it('returns true when pool exactly covers a colored cost', () => {
    const state = stateWithPool('p1', { W: 1, U: 0, B: 0, R: 0, G: 0, C: 0 })
    expect(canPayCost(state, 'p1', { W: 1 })).toBe(true)
  })

  it('returns true when pool covers a generic cost', () => {
    const state = stateWithPool('p1', { W: 2, U: 0, B: 0, R: 0, G: 0, C: 0 })
    expect(canPayCost(state, 'p1', { generic: 2 })).toBe(true)
  })

  it('returns true for a mixed cost (colored + generic)', () => {
    const state = stateWithPool('p1', { W: 1, U: 0, B: 0, R: 2, G: 0, C: 0 })
    // {2}{R} → needs 1 R + 2 generic (any color)
    expect(canPayCost(state, 'p1', { R: 1, generic: 2 })).toBe(true)
  })

  it('returns false when pool is empty', () => {
    const state = makeGameState()
    expect(canPayCost(state, 'p1', { G: 1 })).toBe(false)
  })

  it('returns false when pool has wrong color', () => {
    const state = stateWithPool('p1', { W: 1, U: 0, B: 0, R: 0, G: 0, C: 0 })
    expect(canPayCost(state, 'p1', { G: 1 })).toBe(false)
  })

  it('returns false when generic cost exceeds available total', () => {
    const state = stateWithPool('p1', { W: 1, U: 0, B: 0, R: 0, G: 0, C: 0 })
    // Has 1 W but needs 2 generic
    expect(canPayCost(state, 'p1', { generic: 2 })).toBe(false)
  })

  it('enforces color restrictions: cannot use W to pay G pip', () => {
    const state = stateWithPool('p1', { W: 3, U: 0, B: 0, R: 0, G: 0, C: 0 })
    expect(canPayCost(state, 'p1', { G: 1 })).toBe(false)
  })

  it('returns true for {0} cost (empty ManaCost object)', () => {
    const state = makeGameState()
    expect(canPayCost(state, 'p1', {})).toBe(true)
  })

  it('returns true when generic can be paid with colorless mana', () => {
    const state = stateWithPool('p1', { W: 0, U: 0, B: 0, R: 0, G: 0, C: 3 })
    expect(canPayCost(state, 'p1', { generic: 3 })).toBe(true)
  })

  it('returns false when colored pips eat the pool leaving generic unpayable', () => {
    const state = stateWithPool('p1', { W: 1, U: 0, B: 0, R: 0, G: 0, C: 0 })
    // {1}{W}: needs 1 W and 1 generic but only has 1W total
    expect(canPayCost(state, 'p1', { W: 1, generic: 1 })).toBe(false)
  })
})

// ─── payCost ─────────────────────────────────────────────────────────────────

describe('payCost', () => {
  it('deducts colored mana from pool', () => {
    const state = stateWithPool('p1', { W: 2, U: 1, B: 0, R: 0, G: 0, C: 0 })
    const snapshot = structuredClone(state)

    const next = payCost(state, 'p1', { W: 1 })

    expect(next.players.p1.manaPool.W).toBe(1)
    expect(next.players.p1.manaPool.U).toBe(1)  // untouched
    // Original not mutated
    expect(state.players.p1.manaPool.W).toBe(2)
    expect(state).toEqual(snapshot)
  })

  it('deducts generic mana using colorless first', () => {
    const state = stateWithPool('p1', { W: 1, U: 0, B: 0, R: 0, G: 0, C: 2 })
    const next = payCost(state, 'p1', { generic: 2 })
    expect(next.players.p1.manaPool.C).toBe(0)
    expect(next.players.p1.manaPool.W).toBe(1)  // W untouched (C paid first)
  })

  it('deducts generic mana from colored pool when no colorless available', () => {
    const state = stateWithPool('p1', { W: 3, U: 0, B: 0, R: 0, G: 0, C: 0 })
    const next = payCost(state, 'p1', { generic: 2 })
    expect(next.players.p1.manaPool.W).toBe(1)
  })

  it('pays mixed cost correctly', () => {
    const state = stateWithPool('p1', { W: 1, U: 0, B: 0, R: 1, G: 1, C: 0 })
    // Pay {1}{R}: 1 R pip + 1 generic
    const next = payCost(state, 'p1', { R: 1, generic: 1 })
    expect(next.players.p1.manaPool.R).toBe(0)
    // Generic paid from C (0), then W (1) → W becomes 0
    expect(next.players.p1.manaPool.W).toBe(0)
    expect(next.players.p1.manaPool.G).toBe(1)  // untouched
  })

  it('throws when cost cannot be paid', () => {
    const state = makeGameState()
    expect(() => payCost(state, 'p1', { G: 1 })).toThrow('[mana] payCost')
  })

  it('throws when generic exceeds pool', () => {
    const state = stateWithPool('p1', { W: 1, U: 0, B: 0, R: 0, G: 0, C: 0 })
    expect(() => payCost(state, 'p1', { generic: 3 })).toThrow('[mana] payCost')
  })

  it('does not mutate original state', () => {
    const state = stateWithPool('p1', { W: 3, U: 0, B: 0, R: 0, G: 0, C: 0 })
    const snapshot = structuredClone(state)
    payCost(state, 'p1', { W: 2 })
    expect(state).toEqual(snapshot)
  })

  it('fires MANA_SPENT event', () => {
    const state = stateWithPool('p1', { W: 1, U: 0, B: 0, R: 0, G: 0, C: 0 })
    payCost(state, 'p1', { W: 1 })
    const events = drainQueue()
    const spent = events.find(e => e.type === 'MANA_SPENT')
    expect(spent).toBeDefined()
    expect(spent.payload.player).toBe('p1')
  })

  it('increments version', () => {
    const state = stateWithPool('p1', { W: 1, U: 0, B: 0, R: 0, G: 0, C: 0 })
    const next = payCost(state, 'p1', { W: 1 })
    expect(next.version).toBe(state.version + 1)
  })
})

// ─── emptyManaPool ────────────────────────────────────────────────────────────

describe('emptyManaPool', () => {
  it('sets all pool values to zero', () => {
    const state = stateWithPool('p1', { W: 2, U: 1, B: 3, R: 1, G: 2, C: 1 })
    const snapshot = structuredClone(state)

    const next = emptyManaPool(state, 'p1')

    const pool = next.players.p1.manaPool
    expect(pool.W).toBe(0)
    expect(pool.U).toBe(0)
    expect(pool.B).toBe(0)
    expect(pool.R).toBe(0)
    expect(pool.G).toBe(0)
    expect(pool.C).toBe(0)
  })

  it('does not affect the other player\'s pool', () => {
    const state = makeGameState({
      players: {
        p1: { manaPool: { W: 1, U: 0, B: 0, R: 0, G: 0, C: 0 } },
        p2: { manaPool: { G: 2, W: 0, U: 0, B: 0, R: 0, C: 0 } },
      }
    })
    const next = emptyManaPool(state, 'p1')
    expect(next.players.p1.manaPool.W).toBe(0)
    expect(next.players.p2.manaPool.G).toBe(2)  // p2 untouched
  })

  it('does not mutate original state', () => {
    const state = stateWithPool('p2', { R: 3, W: 0, U: 0, B: 0, G: 0, C: 0 })
    const snapshot = structuredClone(state)
    emptyManaPool(state, 'p2')
    expect(state).toEqual(snapshot)
  })

  it('returns the same state reference when pool is already empty (no-op)', () => {
    const state = makeGameState()
    const result = emptyManaPool(state, 'p1')
    expect(result).toBe(state)  // same reference, no clone needed
  })
})

// ─── handleXCost ─────────────────────────────────────────────────────────────

describe('handleXCost', () => {
  it('pays X=2 by deducting 2 generic from pool', () => {
    const state = stateWithPool('p1', { W: 0, U: 0, B: 0, R: 2, G: 0, C: 0 })
    const next = handleXCost(state, 'p1', { X: true }, 2)
    expect(next.players.p1.manaPool.R).toBe(0)
  })

  it('pays {X}{R}{R} correctly with X=3', () => {
    // {X}{R}{R} with X=3 = 5 total mana: 2 R + 3 generic
    const state = stateWithPool('p1', { W: 0, U: 0, B: 0, R: 4, G: 1, C: 0 })
    const next = handleXCost(state, 'p1', { X: true, R: 2 }, 3)
    // 2 R paid as pips, 3 generic paid from remaining (2 R + 1 G)
    expect(next.players.p1.manaPool.R).toBe(0)
    expect(next.players.p1.manaPool.G).toBe(0)
  })

  it('throws when pool cannot afford the X cost', () => {
    const state = stateWithPool('p1', { W: 1, U: 0, B: 0, R: 0, G: 0, C: 0 })
    expect(() => handleXCost(state, 'p1', { X: true, G: 1 }, 2)).toThrow('[mana] payCost')
  })

  it('throws when cost does not contain X', () => {
    const state = stateWithPool('p1', { W: 2, U: 0, B: 0, R: 0, G: 0, C: 0 })
    expect(() => handleXCost(state, 'p1', { W: 1 }, 1)).toThrow('[mana] handleXCost')
  })

  it('allows X=0 (pays only the remaining cost)', () => {
    const state = stateWithPool('p1', { W: 1, U: 0, B: 0, R: 0, G: 0, C: 0 })
    const next = handleXCost(state, 'p1', { X: true, W: 1 }, 0)
    expect(next.players.p1.manaPool.W).toBe(0)
  })

  it('does not mutate original state', () => {
    const state = stateWithPool('p1', { W: 0, U: 3, B: 0, R: 0, G: 0, C: 0 })
    const snapshot = structuredClone(state)
    handleXCost(state, 'p1', { X: true }, 3)
    expect(state).toEqual(snapshot)
  })
})

// ─── advancePhase (turn sequence) ────────────────────────────────────────────

describe('advancePhase', () => {
  it('advances from BEGINNING/UNTAP to BEGINNING/UPKEEP', () => {
    const state = makeGameState()  // starts at BEGINNING/UNTAP
    const next = advancePhase(state)
    expect(next.phase).toBe('BEGINNING')
    expect(next.step).toBe('UPKEEP')
  })

  it('cycles through the full turn sequence in order', () => {
    const expectedSequence = [
      // Starting at UNTAP, each advancePhase call produces the next entry.
      ['BEGINNING', 'UPKEEP'],
      ['BEGINNING', 'DRAW'],
      ['MAIN_1',    'NONE'],
      ['COMBAT',    'BEGINNING_OF_COMBAT'],
      ['COMBAT',    'DECLARE_ATTACKERS'],
      ['COMBAT',    'DECLARE_BLOCKERS'],
      ['COMBAT',    'FIRST_STRIKE_DAMAGE'],
      ['COMBAT',    'COMBAT_DAMAGE'],
      ['COMBAT',    'END_OF_COMBAT'],
      ['MAIN_2',    'NONE'],
      ['ENDING',    'END_STEP'],
      ['ENDING',    'CLEANUP'],
      // After CLEANUP: turn 2, p2's turn, back to UNTAP
      ['BEGINNING', 'UNTAP'],
    ]

    let state = makeGameState()  // turn 1, p1, BEGINNING/UNTAP
    for (const [phase, step] of expectedSequence) {
      state = advancePhase(state)
      expect(state.phase).toBe(phase)
      expect(state.step).toBe(step)
    }
  })

  it('switches active player after CLEANUP', () => {
    // Advance p1's full turn (13 steps from UNTAP to CLEANUP and past)
    let state = makeGameState()
    for (let i = 0; i < 13; i++) {
      state = advancePhase(state)
    }
    // Should now be at p2's UNTAP
    expect(state.turn.activePlayer).toBe('p2')
    expect(state.turn.number).toBe(2)
  })

  it('increments turn number on turn transition', () => {
    let state = makeGameState()
    // Advance through the whole first turn
    for (let i = 0; i < 13; i++) state = advancePhase(state)
    expect(state.turn.number).toBe(2)
  })

  it('untaps active player\'s permanents on entering UNTAP', () => {
    // p2 has a tapped permanent; after p1's turn ends (CLEANUP → UNTAP),
    // p2 becomes active and their permanents should be untapped.
    const p2Perm = makePermanent('token_dog_1_1_white', { controller: 'p2', tapped: true })
    const state = makeGameState({
      turn: { number: 1, activePlayer: 'p1' },
      phase: 'ENDING',
      step: 'CLEANUP',
      battlefield: [p2Perm],
    })
    const next = advancePhase(state)
    // Now turn 2, p2 is the active player entering UNTAP
    expect(next.phase).toBe('BEGINNING')
    expect(next.step).toBe('UNTAP')
    expect(next.turn.activePlayer).toBe('p2')
    const perm = next.battlefield.find(p => p.instanceId === p2Perm.instanceId)
    expect(perm.tapped).toBe(false)
  })

  it('resets turnState at UNTAP', () => {
    let state = makeGameState({
      turnState: {
        spellsCastByPlayer: { p1: 3, p2: 2 },
        creaturesDeadThisTurn: 5,
        creaturesThatDiedThisTurn: ['card_a'],
        damageTakenByPermanent: { 'abc': 3 },
        cardsDrawnThisTurn: { p1: 2, p2: 0 },
        attacksThisTurn: 2,
      },
      phase: 'ENDING',
      step: 'CLEANUP',
    })
    const next = advancePhase(state)  // transitions to next player's UNTAP
    expect(next.turnState.spellsCastByPlayer.p1).toBe(0)
    expect(next.turnState.creaturesDeadThisTurn).toBe(0)
    expect(next.turnState.creaturesThatDiedThisTurn).toEqual([])
    expect(next.turnState.attacksThisTurn).toBe(0)
  })

  it('skips draw on turn 1', () => {
    // Advance from UPKEEP to DRAW on turn 1 — no card should be drawn
    let state = makeGameState({
      phase: 'BEGINNING',
      step: 'UPKEEP',
      turn: { number: 1, activePlayer: 'p1' },
    })
    const libSizeBefore = state.players.p1.library.length
    const next = advancePhase(state)
    expect(next.step).toBe('DRAW')
    expect(next.players.p1.library.length).toBe(libSizeBefore)  // no draw
    expect(next.players.p1.hand.length).toBe(0)
  })

  it('draws on turn 2 (second player\'s first draw)', () => {
    let state = makeGameState({
      phase: 'BEGINNING',
      step: 'UPKEEP',
      turn: { number: 2, activePlayer: 'p2' },
    })
    const libSizeBefore = state.players.p2.library.length
    const next = advancePhase(state)
    expect(next.step).toBe('DRAW')
    expect(next.players.p2.library.length).toBe(libSizeBefore - 1)
    expect(next.players.p2.hand.length).toBe(1)
  })

  it('removes damage from permanents at CLEANUP', () => {
    const damagedPerm = makePermanent('token_dog_1_1_white', { controller: 'p1', damage: 3 })
    const state = makeGameState({
      phase: 'ENDING',
      step: 'END_STEP',
      battlefield: [damagedPerm],
    })
    const next = advancePhase(state)  // END_STEP → CLEANUP, entry actions clear damage
    expect(next.step).toBe('CLEANUP')
    const perm = next.battlefield.find(p => p.instanceId === damagedPerm.instanceId)
    expect(perm.damage).toBe(0)
  })

  it('empties mana pools when leaving a step', () => {
    let state = stateWithPool('p1', { W: 2, U: 0, B: 0, R: 0, G: 0, C: 0 })
    state = { ...state, phase: 'BEGINNING', step: 'UPKEEP' }
    const next = advancePhase(state)
    // Pools should be emptied on transition
    expect(next.players.p1.manaPool.W).toBe(0)
  })

  it('sets priority to active player after advance', () => {
    const state = makeGameState()
    const next = advancePhase(state)
    expect(next.priority).toBe(next.turn.activePlayer)
  })

  it('does not mutate original state', () => {
    const state = makeGameState()
    const snapshot = structuredClone(state)
    advancePhase(state)
    expect(state).toEqual(snapshot)
  })
})

// ─── Phase selector helpers ───────────────────────────────────────────────────

describe('phase selectors', () => {
  it('isMainPhase returns true for MAIN_1', () => {
    const state = makeGameState({ phase: 'MAIN_1', step: 'NONE' })
    expect(isMainPhase(state)).toBe(true)
  })

  it('isMainPhase returns true for MAIN_2', () => {
    const state = makeGameState({ phase: 'MAIN_2', step: 'NONE' })
    expect(isMainPhase(state)).toBe(true)
  })

  it('isMainPhase returns false for COMBAT', () => {
    const state = makeGameState({ phase: 'COMBAT', step: 'BEGINNING_OF_COMBAT' })
    expect(isMainPhase(state)).toBe(false)
  })

  it('isCombatPhase returns true during COMBAT', () => {
    const state = makeGameState({ phase: 'COMBAT', step: 'DECLARE_ATTACKERS' })
    expect(isCombatPhase(state)).toBe(true)
  })

  it('isCombatPhase returns false during MAIN_1', () => {
    const state = makeGameState({ phase: 'MAIN_1', step: 'NONE' })
    expect(isCombatPhase(state)).toBe(false)
  })

  it('getCurrentPhase and getCurrentStep return correct values', () => {
    const state = makeGameState({ phase: 'ENDING', step: 'END_STEP' })
    expect(getCurrentPhase(state)).toBe('ENDING')
    expect(getCurrentStep(state)).toBe('END_STEP')
  })
})
