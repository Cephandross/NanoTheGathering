import { describe, it, expect, beforeEach, vi } from 'vitest'
import { fire, drainQueue } from './events.js'
import { makeGameState, makePermanent } from './testHelpers.js'

vi.mock('./cardLoader.js', () => {
  const cards = {
    'test_creature_prowess': {
      id: 'test_creature_prowess', name: 'Prowess Guy', type: 'Creature',
      power: 1, toughness: 1, subtypes: [], supertypes: [],
      keywords: ['prowess'], abilities: ['prowess'], implemented: true,
    },
    'test_instant': {
      id: 'test_instant', name: 'Test Instant', type: 'Instant',
      power: null, toughness: null, subtypes: [], supertypes: [],
      keywords: [], abilities: [], implemented: true,
    },
    'test_creature_spell': {
      id: 'test_creature_spell', name: 'Test Creature', type: 'Creature',
      power: 2, toughness: 2, subtypes: [], supertypes: [],
      keywords: [], abilities: [], implemented: true,
    },
    'test_triggered_creature': {
      id: 'test_triggered_creature', name: 'Triggered Creature', type: 'Creature',
      power: 2, toughness: 2, subtypes: [], supertypes: [],
      keywords: [], abilities: [], implemented: true,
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

import { registerCardTriggers, drainTriggerQueue, clearPendingQueue, getPendingCount } from './triggers.js'

beforeEach(() => {
  drainQueue()
  clearPendingQueue()
})

// ── Test 1: registerCardTriggers queues trigger when event fires ──────────────

describe('registerCardTriggers: trigger queued when event fires', () => {
  it('queues a PendingTrigger when the registered event fires', () => {
    registerCardTriggers('test_triggered_creature', [
      {
        type: 'triggered',
        trigger: 'CREATURE_BLOCKED',
        effects: [{ type: 'DRAW_CARD', target: { type: 'player', slot: 'p1' } }],
      },
    ])

    expect(getPendingCount()).toBe(0)

    fire('CREATURE_BLOCKED', { instanceId: 'some-perm', controller: 'p1' })
    drainQueue()

    expect(getPendingCount()).toBe(1)
  })
})

// ── Test 2: drainTriggerQueue puts trigger on stack ───────────────────────────

describe('drainTriggerQueue: trigger appears on stack', () => {
  it('creates a StackItem on state.stack when triggered permanent is on battlefield', () => {
    registerCardTriggers('test_triggered_creature', [
      {
        type: 'triggered',
        trigger: 'CREATURE_ATTACKED',
        effects: [{ type: 'DRAW_CARD', target: { type: 'player', slot: 'p1' } }],
      },
    ])

    const perm = makePermanent('test_triggered_creature', {
      controller: 'p1', owner: 'p1',
    })
    const state = makeGameState({
      battlefield: [perm],
      turn: { number: 1, activePlayer: 'p1' },
    })

    fire('CREATURE_ATTACKED', { instanceId: perm.instanceId, controller: 'p1' })
    drainQueue()

    expect(getPendingCount()).toBe(1)

    const next = drainTriggerQueue(state)

    expect(next.stack.length).toBe(1)
    expect(next.stack[0].cardId).toBe('test_triggered_creature')
    expect(next.stack[0].type).toBe('ability')
    expect(next.stack[0].controller).toBe('p1')
    expect(getPendingCount()).toBe(0)
  })
})

// ── Test 3: trigger skipped if source not on battlefield ─────────────────────

describe('drainTriggerQueue: trigger skipped if source not on battlefield', () => {
  it('does not push to stack if source permanent is absent', () => {
    registerCardTriggers('test_triggered_creature', [
      {
        type: 'triggered',
        trigger: 'CREATURE_DIED',
        effects: [],
      },
    ])

    const state = makeGameState({
      battlefield: [],
      turn: { number: 1, activePlayer: 'p1' },
    })

    fire('CREATURE_DIED', { cardId: 'test_triggered_creature', controller: 'p1' })
    drainQueue()

    const next = drainTriggerQueue(state)

    expect(next.stack.length).toBe(0)
  })
})

// ── Test 4: prowess triggers on noncreature spell ────────────────────────────

describe('prowess: queues +1/+1 modifier on noncreature spell cast', () => {
  it('queues a MODIFY_STATS trigger for a prowess creature when a noncreature spell is cast', () => {
    const prowessPerm = makePermanent('test_creature_prowess', {
      controller: 'p1', owner: 'p1',
      abilities: ['prowess'],
    })
    const state = makeGameState({
      battlefield: [prowessPerm],
      turn: { number: 1, activePlayer: 'p1' },
    })

    fire('SPELL_CAST', { cardId: 'test_instant', controller: 'p1' })
    drainQueue()

    const next = drainTriggerQueue(state)

    // Prowess creature gets a +1/+1 modifier on the stack
    expect(next.stack.length).toBe(1)
    const item = next.stack[0]
    expect(item.cardId).toBe('test_creature_prowess')
    expect(item.effects[0].type).toBe('MODIFY_STATS')
    expect(item.effects[0].powerMod).toBe(1)
    expect(item.effects[0].toughnessMod).toBe(1)
  })
})

// ── Test 5: prowess does NOT trigger on creature spells ──────────────────────

describe('prowess: does not trigger on creature spell', () => {
  it('does not queue a trigger when a creature spell is cast', () => {
    const prowessPerm = makePermanent('test_creature_prowess', {
      controller: 'p1', owner: 'p1',
      abilities: ['prowess'],
    })
    const state = makeGameState({
      battlefield: [prowessPerm],
      turn: { number: 1, activePlayer: 'p1' },
    })

    fire('SPELL_CAST', { cardId: 'test_creature_spell', controller: 'p1' })
    drainQueue()

    const next = drainTriggerQueue(state)

    expect(next.stack.length).toBe(0)
  })
})

// ── Test 6: APNAP ordering — active player triggers first ────────────────────

describe('drainTriggerQueue: APNAP ordering', () => {
  it('active player triggers appear before non-active player triggers', () => {
    registerCardTriggers('test_triggered_creature', [
      {
        type: 'triggered',
        trigger: 'LAND_PLAYED',
        effects: [],
      },
    ])

    const p1Perm = makePermanent('test_triggered_creature', {
      controller: 'p1', owner: 'p1',
    })
    const p2Perm = makePermanent('test_triggered_creature', {
      controller: 'p2', owner: 'p2',
    })
    const state = makeGameState({
      battlefield: [p1Perm, p2Perm],
      turn: { number: 1, activePlayer: 'p1' },
    })

    fire('LAND_PLAYED', { controller: 'p1' })
    drainQueue()

    const next = drainTriggerQueue(state)

    // Both triggered — p1 (active) should be pushed first, so appears at higher index
    // (stack is LIFO: last pushed resolves first; active player triggers pushed first)
    expect(next.stack.length).toBe(2)
    // p2 was pushed last → resolves first (stack[0])
    expect(next.stack[0].controller).toBe('p2')
    expect(next.stack[1].controller).toBe('p1')
  })
})

// ── Test 7: no triggers → state unchanged ────────────────────────────────────

describe('drainTriggerQueue: empty queue returns same state', () => {
  it('returns the input state unchanged when no triggers are pending', () => {
    const state = makeGameState({
      turn: { number: 1, activePlayer: 'p1' },
    })
    const next = drainTriggerQueue(state)
    expect(next).toBe(state)
  })
})
