import { describe, it, expect, beforeEach } from 'vitest'
import { executeEffect } from './effects.js'
import { makeGameState, makePermanent } from './testHelpers.js'
import { drainQueue } from './events.js'

// Drain events before each test so event assertions start clean.
beforeEach(() => {
  drainQueue()
})

// Helper: assert the original state was not mutated by deep-comparing
// a snapshot taken before the call.
function assertImmutable(original, snapshot) {
  expect(original).toEqual(snapshot)
}

// ─── DEAL_DAMAGE ─────────────────────────────────────────────────────────────

describe('DEAL_DAMAGE', () => {
  it('reduces target player life', () => {
    const state = makeGameState()
    const snapshot = structuredClone(state)

    const next = executeEffect(state, {
      type: 'DEAL_DAMAGE',
      source: 'test_source',
      target: { type: 'player', player: 'p2' },
      amount: 5,
    })

    expect(next.players.p2.life).toBe(15)
    expect(next.players.p1.life).toBe(20)  // untouched
    assertImmutable(state, snapshot)
  })

  it('marks damage on a permanent (does not destroy — SBA handles that)', () => {
    const perm = makePermanent('dummy_card', { controller: 'p1', owner: 'p1' })
    const state = makeGameState({ battlefield: [perm] })
    const snapshot = structuredClone(state)

    const next = executeEffect(state, {
      type: 'DEAL_DAMAGE',
      source: 'test_source',
      target: { type: 'permanent', instanceId: perm.instanceId },
      amount: 3,
    })

    const target = next.battlefield.find(p => p.instanceId === perm.instanceId)
    expect(target.damage).toBe(3)
    expect(state.battlefield[0].damage).toBe(0)  // original untouched
    assertImmutable(state, snapshot)
  })

  it('fizzles silently when target permanent is not on battlefield', () => {
    const state = makeGameState()
    const snapshot = structuredClone(state)

    const next = executeEffect(state, {
      type: 'DEAL_DAMAGE',
      source: 'test_source',
      target: { type: 'permanent', instanceId: 'nonexistent-id' },
      amount: 5,
    })

    // State unchanged except version bump
    expect(next.players.p1.life).toBe(20)
    expect(next.players.p2.life).toBe(20)
    assertImmutable(state, snapshot)
  })

  it('fires DAMAGE_DEALT and LIFE_LOST events when hitting a player', () => {
    const state = makeGameState()
    executeEffect(state, {
      type: 'DEAL_DAMAGE',
      source: 'test_source',
      target: { type: 'player', player: 'p1' },
      amount: 4,
    })
    const events = drainQueue()
    const types = events.map(e => e.type)
    expect(types).toContain('DAMAGE_DEALT')
    expect(types).toContain('LIFE_LOST')
  })
})

// ─── GAIN_LIFE ────────────────────────────────────────────────────────────────

describe('GAIN_LIFE', () => {
  it('increases target player life', () => {
    const state = makeGameState()
    const snapshot = structuredClone(state)

    const next = executeEffect(state, {
      type: 'GAIN_LIFE',
      player: 'p1',
      amount: 3,
    })

    expect(next.players.p1.life).toBe(23)
    expect(next.players.p2.life).toBe(20)
    assertImmutable(state, snapshot)
  })

  it('increases both players life when player is "each"', () => {
    const state = makeGameState()
    const next = executeEffect(state, {
      type: 'GAIN_LIFE',
      player: 'each',
      amount: 2,
    })
    expect(next.players.p1.life).toBe(22)
    expect(next.players.p2.life).toBe(22)
  })

  it('fires LIFE_GAINED event', () => {
    const state = makeGameState()
    executeEffect(state, { type: 'GAIN_LIFE', player: 'p2', amount: 1 })
    const events = drainQueue()
    const gained = events.find(e => e.type === 'LIFE_GAINED')
    expect(gained).toBeDefined()
    expect(gained.payload.player).toBe('p2')
    expect(gained.payload.amount).toBe(1)
  })
})

// ─── DRAW_CARDS ───────────────────────────────────────────────────────────────

describe('DRAW_CARDS', () => {
  it('moves card from library to hand', () => {
    const state = makeGameState()
    const topCard = state.players.p1.library[0]
    const snapshot = structuredClone(state)

    const next = executeEffect(state, {
      type: 'DRAW_CARDS',
      player: 'p1',
      amount: 1,
    })

    expect(next.players.p1.hand).toContain(topCard)
    expect(next.players.p1.library.length).toBe(59)
    expect(next.players.p1.hand.length).toBe(1)
    assertImmutable(state, snapshot)
  })

  it('draws multiple cards in order', () => {
    const state = makeGameState()
    const top3 = state.players.p1.library.slice(0, 3)

    const next = executeEffect(state, {
      type: 'DRAW_CARDS',
      player: 'p1',
      amount: 3,
    })

    expect(next.players.p1.hand).toEqual(top3)
    expect(next.players.p1.library.length).toBe(57)
  })

  it('sets hasDrawnThisTurn and increments cardsDrawnThisTurn', () => {
    const state = makeGameState()
    const next = executeEffect(state, { type: 'DRAW_CARDS', player: 'p1', amount: 1 })
    expect(next.players.p1.hasDrawnThisTurn).toBe(true)
    expect(next.turnState.cardsDrawnThisTurn.p1).toBe(1)
  })

  it('fires CARD_DRAWN event per card drawn', () => {
    const state = makeGameState()
    executeEffect(state, { type: 'DRAW_CARDS', player: 'p1', amount: 2 })
    const events = drainQueue().filter(e => e.type === 'CARD_DRAWN')
    expect(events.length).toBe(2)
  })

  it('does not mutate original state', () => {
    const state = makeGameState()
    const snapshot = structuredClone(state)
    executeEffect(state, { type: 'DRAW_CARDS', player: 'p2', amount: 3 })
    assertImmutable(state, snapshot)
  })
})

// ─── MILL_CARDS ───────────────────────────────────────────────────────────────

describe('MILL_CARDS', () => {
  it('moves top N cards from library to graveyard', () => {
    const state = makeGameState()
    const top2 = state.players.p1.library.slice(0, 2)
    const snapshot = structuredClone(state)

    const next = executeEffect(state, {
      type: 'MILL_CARDS',
      player: 'p1',
      amount: 2,
    })

    expect(next.players.p1.library.length).toBe(58)
    expect(next.players.p1.graveyard[0]).toBe(top2[1])
    expect(next.players.p1.graveyard[1]).toBe(top2[0])
    assertImmutable(state, snapshot)
  })

  it('fires CARD_MILLED event per card', () => {
    const state = makeGameState()
    executeEffect(state, { type: 'MILL_CARDS', player: 'p1', amount: 3 })
    const events = drainQueue().filter(e => e.type === 'CARD_MILLED')
    expect(events.length).toBe(3)
    events.forEach(e => expect(e.payload.player).toBe('p1'))
  })
})

// ─── CREATE_TOKEN ─────────────────────────────────────────────────────────────

describe('CREATE_TOKEN', () => {
  it('adds a token permanent to the battlefield', () => {
    const state = makeGameState()
    const snapshot = structuredClone(state)

    const next = executeEffect(state, {
      type: 'CREATE_TOKEN',
      tokenId: 'token_dog_1_1_white',
      controller: 'p1',
      count: 1,
    })

    expect(next.battlefield.length).toBe(1)
    const token = next.battlefield[0]
    expect(token.cardId).toBe('token_dog_1_1_white')
    expect(token.controller).toBe('p1')
    expect(token.flags.isToken).toBe(true)
    expect(typeof token.instanceId).toBe('string')
    assertImmutable(state, snapshot)
  })

  it('creates N tokens when count > 1', () => {
    const state = makeGameState()
    const next = executeEffect(state, {
      type: 'CREATE_TOKEN',
      tokenId: 'token_dog_1_1_white',
      controller: 'p2',
      count: 3,
    })
    expect(next.battlefield.length).toBe(3)
    expect(next.battlefield.every(p => p.controller === 'p2')).toBe(true)
    // All tokens have unique instanceIds
    const ids = next.battlefield.map(p => p.instanceId)
    expect(new Set(ids).size).toBe(3)
  })

  it('throws when tokenId is not in the card map', () => {
    const state = makeGameState()
    expect(() => executeEffect(state, {
      type: 'CREATE_TOKEN',
      tokenId: 'nonexistent_token',
      controller: 'p1',
      count: 1,
    })).toThrow()
  })

  it('fires PERMANENT_ENTERED event', () => {
    const state = makeGameState()
    executeEffect(state, {
      type: 'CREATE_TOKEN',
      tokenId: 'token_dog_1_1_white',
      controller: 'p1',
      count: 1,
    })
    const events = drainQueue()
    const entered = events.find(e => e.type === 'PERMANENT_ENTERED')
    expect(entered).toBeDefined()
    expect(entered.payload.cardId).toBe('token_dog_1_1_white')
  })
})

// ─── ADD_COUNTERS ─────────────────────────────────────────────────────────────

describe('ADD_COUNTERS', () => {
  it('increments +1/+1 counter on permanent', () => {
    const perm = makePermanent('dummy_card')
    const state = makeGameState({ battlefield: [perm] })
    const snapshot = structuredClone(state)

    const next = executeEffect(state, {
      type: 'ADD_COUNTERS',
      target: { type: 'permanent', instanceId: perm.instanceId },
      counterType: '+1/+1',
      amount: 2,
    })

    const found = next.battlefield.find(p => p.instanceId === perm.instanceId)
    expect(found.counters.plusOnePlusOne).toBe(2)
    expect(state.battlefield[0].counters.plusOnePlusOne).toBe(0)  // original untouched
    assertImmutable(state, snapshot)
  })

  it('stores unknown counter types in counters.other', () => {
    const perm = makePermanent('dummy_card')
    const state = makeGameState({ battlefield: [perm] })

    const next = executeEffect(state, {
      type: 'ADD_COUNTERS',
      target: { type: 'permanent', instanceId: perm.instanceId },
      counterType: 'time',
      amount: 3,
    })

    const found = next.battlefield.find(p => p.instanceId === perm.instanceId)
    expect(found.counters.other['time']).toBe(3)
  })

  it('fires COUNTER_ADDED event', () => {
    const perm = makePermanent('dummy_card')
    const state = makeGameState({ battlefield: [perm] })
    executeEffect(state, {
      type: 'ADD_COUNTERS',
      target: { type: 'permanent', instanceId: perm.instanceId },
      counterType: '+1/+1',
      amount: 1,
    })
    const events = drainQueue()
    const added = events.find(e => e.type === 'COUNTER_ADDED')
    expect(added).toBeDefined()
    expect(added.payload.counterType).toBe('+1/+1')
  })

  it('fizzles silently when target is not on battlefield', () => {
    const state = makeGameState()
    const snapshot = structuredClone(state)
    const next = executeEffect(state, {
      type: 'ADD_COUNTERS',
      target: { type: 'permanent', instanceId: 'ghost-id' },
      counterType: '+1/+1',
      amount: 1,
    })
    expect(next.battlefield.length).toBe(0)
    assertImmutable(state, snapshot)
  })
})

// ─── DESTROY_PERMANENT ────────────────────────────────────────────────────────

describe('DESTROY_PERMANENT', () => {
  it('removes permanent from battlefield and adds to graveyard', () => {
    const perm = makePermanent('dummy_card', { owner: 'p1', controller: 'p1' })
    const state = makeGameState({ battlefield: [perm] })
    const snapshot = structuredClone(state)

    const next = executeEffect(state, {
      type: 'DESTROY_PERMANENT',
      target: { type: 'permanent', instanceId: perm.instanceId },
    })

    expect(next.battlefield.length).toBe(0)
    expect(next.players.p1.graveyard).toContain('dummy_card')
    assertImmutable(state, snapshot)
  })

  it('fires CREATURE_DIED when the card type is Creature', () => {
    // token_dog_1_1_white is a real token of type Creature in the card map
    const perm = makePermanent('token_dog_1_1_white', {
      owner: 'p1', controller: 'p1', flags: { isToken: true }
    })
    const state = makeGameState({ battlefield: [perm] })

    executeEffect(state, {
      type: 'DESTROY_PERMANENT',
      target: { type: 'permanent', instanceId: perm.instanceId },
    })

    const events = drainQueue()
    const died = events.find(e => e.type === 'CREATURE_DIED')
    expect(died).toBeDefined()
    expect(died.payload.cardId).toBe('token_dog_1_1_white')
  })

  it('increments creaturesDeadThisTurn when creature dies', () => {
    const perm = makePermanent('token_dog_1_1_white', { owner: 'p1', controller: 'p1' })
    const state = makeGameState({ battlefield: [perm] })

    const next = executeEffect(state, {
      type: 'DESTROY_PERMANENT',
      target: { type: 'permanent', instanceId: perm.instanceId },
    })

    expect(next.turnState.creaturesDeadThisTurn).toBe(1)
    expect(next.turnState.creaturesThatDiedThisTurn).toContain('token_dog_1_1_white')
  })

  it('fizzles silently when target is not on battlefield', () => {
    const state = makeGameState()
    const snapshot = structuredClone(state)
    const next = executeEffect(state, {
      type: 'DESTROY_PERMANENT',
      target: { type: 'permanent', instanceId: 'ghost-id' },
    })
    assertImmutable(state, snapshot)
  })
})

// ─── EXILE_PERMANENT ──────────────────────────────────────────────────────────

describe('EXILE_PERMANENT', () => {
  it('removes permanent from battlefield and adds to owner exile', () => {
    const perm = makePermanent('dummy_card', { owner: 'p1', controller: 'p1' })
    const state = makeGameState({ battlefield: [perm] })
    const snapshot = structuredClone(state)

    const next = executeEffect(state, {
      type: 'EXILE_PERMANENT',
      target: { type: 'permanent', instanceId: perm.instanceId },
    })

    expect(next.battlefield.length).toBe(0)
    expect(next.players.p1.graveyard.length).toBe(0)
    expect(next.players.p1.exile.length).toBe(1)
    expect(next.players.p1.exile[0].cardId).toBe('dummy_card')
    assertImmutable(state, snapshot)
  })

  it('sets castableFrom flag when specified', () => {
    const perm = makePermanent('dummy_card', { owner: 'p1', controller: 'p1' })
    const state = makeGameState({ battlefield: [perm] })

    const next = executeEffect(state, {
      type: 'EXILE_PERMANENT',
      target: { type: 'permanent', instanceId: perm.instanceId },
      castableFrom: true,
    })

    expect(next.players.p1.exile[0].castableFrom).toBe(true)
  })

  it('fires PERMANENT_LEFT and CARD_EXILED events', () => {
    const perm = makePermanent('dummy_card', { owner: 'p1', controller: 'p1' })
    const state = makeGameState({ battlefield: [perm] })

    executeEffect(state, {
      type: 'EXILE_PERMANENT',
      target: { type: 'permanent', instanceId: perm.instanceId },
    })

    const events = drainQueue()
    const types = events.map(e => e.type)
    expect(types).toContain('PERMANENT_LEFT')
    expect(types).toContain('CARD_EXILED')
  })
})

// ─── RETURN_TO_HAND ───────────────────────────────────────────────────────────

describe('RETURN_TO_HAND', () => {
  it('returns a battlefield permanent to its owner\'s hand', () => {
    const perm = makePermanent('dummy_card', { owner: 'p1', controller: 'p2' })
    const state = makeGameState({ battlefield: [perm] })
    const snapshot = structuredClone(state)

    const next = executeEffect(state, {
      type: 'RETURN_TO_HAND',
      target: { type: 'permanent', instanceId: perm.instanceId },
    })

    expect(next.battlefield.length).toBe(0)
    // Card returns to OWNER's hand (p1), not controller's
    expect(next.players.p1.hand).toContain('dummy_card')
    assertImmutable(state, snapshot)
  })

  it('returns a card from graveyard to hand via card_in_zone target', () => {
    const state = makeGameState({ players: { p1: { graveyard: ['graveyard_card'] } } })
    const snapshot = structuredClone(state)

    const next = executeEffect(state, {
      type: 'RETURN_TO_HAND',
      target: { type: 'card_in_zone', player: 'p1', zone: 'graveyard', cardId: 'graveyard_card' },
    })

    expect(next.players.p1.graveyard.length).toBe(0)
    expect(next.players.p1.hand).toContain('graveyard_card')
    assertImmutable(state, snapshot)
  })

  it('fires CARD_RETURNED event', () => {
    const perm = makePermanent('dummy_card', { owner: 'p1', controller: 'p1' })
    const state = makeGameState({ battlefield: [perm] })

    executeEffect(state, {
      type: 'RETURN_TO_HAND',
      target: { type: 'permanent', instanceId: perm.instanceId },
    })

    const events = drainQueue()
    const returned = events.find(e => e.type === 'CARD_RETURNED')
    expect(returned).toBeDefined()
    expect(returned.payload.toZone).toBe('hand')
  })
})

// ─── TAP_PERMANENT ────────────────────────────────────────────────────────────

describe('TAP_PERMANENT', () => {
  it('sets tapped = true on the permanent', () => {
    const perm = makePermanent('dummy_card', { tapped: false })
    const state = makeGameState({ battlefield: [perm] })
    const snapshot = structuredClone(state)

    const next = executeEffect(state, {
      type: 'TAP_PERMANENT',
      target: { type: 'permanent', instanceId: perm.instanceId },
    })

    const found = next.battlefield.find(p => p.instanceId === perm.instanceId)
    expect(found.tapped).toBe(true)
    expect(state.battlefield[0].tapped).toBe(false)  // original untouched
    assertImmutable(state, snapshot)
  })

  it('fires PERMANENT_TAPPED event', () => {
    const perm = makePermanent('dummy_card')
    const state = makeGameState({ battlefield: [perm] })

    executeEffect(state, {
      type: 'TAP_PERMANENT',
      target: { type: 'permanent', instanceId: perm.instanceId },
    })

    const events = drainQueue()
    const tapped = events.find(e => e.type === 'PERMANENT_TAPPED')
    expect(tapped).toBeDefined()
    expect(tapped.payload.instanceId).toBe(perm.instanceId)
  })

  it('fizzles silently when permanent is not on battlefield', () => {
    const state = makeGameState()
    const snapshot = structuredClone(state)
    const next = executeEffect(state, {
      type: 'TAP_PERMANENT',
      target: { type: 'permanent', instanceId: 'ghost-id' },
    })
    assertImmutable(state, snapshot)
  })
})

// ─── UNTAP_PERMANENT ──────────────────────────────────────────────────────────

describe('UNTAP_PERMANENT', () => {
  it('sets tapped = false on a previously tapped permanent', () => {
    const perm = makePermanent('dummy_card', { tapped: true })
    const state = makeGameState({ battlefield: [perm] })
    const snapshot = structuredClone(state)

    const next = executeEffect(state, {
      type: 'UNTAP_PERMANENT',
      target: { type: 'permanent', instanceId: perm.instanceId },
    })

    const found = next.battlefield.find(p => p.instanceId === perm.instanceId)
    expect(found.tapped).toBe(false)
    expect(state.battlefield[0].tapped).toBe(true)  // original untouched
    assertImmutable(state, snapshot)
  })
})

// ─── General immutability ─────────────────────────────────────────────────────

describe('immutability (all effects)', () => {
  it('version increments on every call', () => {
    const state = makeGameState()
    expect(state.version).toBe(0)
    const next = executeEffect(state, { type: 'GAIN_LIFE', player: 'p1', amount: 1 })
    expect(next.version).toBe(1)
  })

  it('chained calls each return an independent new state', () => {
    const state = makeGameState()
    const a = executeEffect(state, { type: 'GAIN_LIFE', player: 'p1', amount: 5 })
    const b = executeEffect(state, { type: 'GAIN_LIFE', player: 'p1', amount: 10 })
    // Both start from the original state — not from each other
    expect(a.players.p1.life).toBe(25)
    expect(b.players.p1.life).toBe(30)
    expect(state.players.p1.life).toBe(20)  // original unchanged
  })
})

// ─── LOSE_LIFE ────────────────────────────────────────────────────────────────

describe('LOSE_LIFE', () => {
  it('reduces player life', () => {
    const state = makeGameState()
    const next = executeEffect(state, {
      type: 'LOSE_LIFE',
      player: 'p2',
      amount: 3,
    })
    expect(next.players.p2.life).toBe(17)
    expect(state.players.p2.life).toBe(20)
  })
})

// ─── Unknown effect type ──────────────────────────────────────────────────────

describe('unknown effect type', () => {
  it('throws a descriptive error', () => {
    const state = makeGameState()
    expect(() => executeEffect(state, { type: 'MADE_UP_TYPE' })).toThrow('[effects] executeEffect: unknown effect type')
  })
})
