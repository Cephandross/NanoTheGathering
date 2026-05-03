import { describe, it, expect, beforeEach, vi } from 'vitest'
import { drainQueue } from './events.js'
import { makeGameState, makePermanent } from './testHelpers.js'

// Mock cardLoader to control card definitions.
vi.mock('./cardLoader.js', () => {
  const cards = {
    'creature_normal': {
      id: 'creature_normal',
      name: 'Normal Creature',
      type: 'Creature',
      power: 2,
      toughness: 2,
      subtypes: ['Beast'],
      supertypes: [],
      keywords: [],
      abilities: [],
      implemented: true,
    },
    'creature_indestructible': {
      id: 'creature_indestructible',
      name: 'Indestructible Creature',
      type: 'Creature',
      power: 3,
      toughness: 3,
      subtypes: [],
      supertypes: [],
      keywords: ['indestructible'],
      abilities: ['indestructible'],
      implemented: true,
    },
    'aura_normal': {
      id: 'aura_normal',
      name: 'Test Aura',
      type: 'Enchantment',
      subtypes: ['Aura'],
      supertypes: [],
      power: null,
      toughness: null,
      keywords: [],
      abilities: [],
      implemented: true,
    },
    'legendary_creature': {
      id: 'legendary_creature',
      name: 'Legendary Guy',
      type: 'Creature',
      power: 3,
      toughness: 3,
      subtypes: ['Human'],
      supertypes: ['Legendary'],
      keywords: [],
      abilities: [],
      implemented: true,
    },
    'token_dog': {
      id: 'token_dog',
      name: 'Dog Token',
      type: 'Creature',
      power: 1,
      toughness: 1,
      subtypes: ['Dog'],
      supertypes: [],
      keywords: [],
      abilities: [],
      isToken: true,
      implemented: true,
    },
    'planeswalker_stub': {
      id: 'planeswalker_stub',
      name: 'Stub Planeswalker',
      type: 'Planeswalker',
      power: null,
      toughness: null,
      subtypes: ['TestWalker'],
      supertypes: [],
      keywords: [],
      abilities: [],
      implemented: false,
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

import { checkSBAs } from './sba.js'

beforeEach(() => {
  drainQueue()
})

// ─── SBA 1: Creature with toughness 0 ─────────────────────────────────────────

describe('SBA 1: creature toughness ≤ 0', () => {
  it('destroys a creature whose effective toughness is 0', () => {
    // 2/2 with 2 -1/-1 counters → effective toughness 0
    const perm = makePermanent('creature_normal', {
      controller: 'p1',
      counters: { plusOnePlusOne: 0, minusOneMinusOne: 2, loyalty: 0, charge: 0, relentless: 0, year: 0, other: {} },
    })
    const state = makeGameState({ battlefield: [perm] })
    const snapshot = structuredClone(state)

    const next = checkSBAs(state)

    // Creature is no longer on the battlefield
    expect(next.battlefield.some(p => p.instanceId === perm.instanceId)).toBe(false)
    // Card in graveyard
    expect(next.players.p1.graveyard).toContain('creature_normal')
    // Original not mutated
    expect(state).toEqual(snapshot)
  })

  it('fires CREATURE_DIED event', () => {
    const perm = makePermanent('creature_normal', {
      counters: { plusOnePlusOne: 0, minusOneMinusOne: 2, loyalty: 0, charge: 0, relentless: 0, year: 0, other: {} },
    })
    const state = makeGameState({ battlefield: [perm] })
    checkSBAs(state)
    const events = drainQueue()
    const died = events.find(e => e.type === 'CREATURE_DIED')
    expect(died).toBeDefined()
    expect(died.payload.cardId).toBe('creature_normal')
  })
})

// ─── SBA 2: Creature with damage ≥ toughness ──────────────────────────────────

describe('SBA 2: creature damage ≥ toughness', () => {
  it('destroys a creature with lethal damage', () => {
    const perm = makePermanent('creature_normal', { damage: 2 })  // 2/2 with 2 damage
    const state = makeGameState({ battlefield: [perm] })

    const next = checkSBAs(state)

    expect(next.battlefield.some(p => p.instanceId === perm.instanceId)).toBe(false)
    expect(next.players.p1.graveyard).toContain('creature_normal')
  })

  it('does not destroy a creature with less than lethal damage', () => {
    const perm = makePermanent('creature_normal', { damage: 1 })  // 2/2 with 1 damage
    const state = makeGameState({ battlefield: [perm] })

    const next = checkSBAs(state)

    expect(next.battlefield.some(p => p.instanceId === perm.instanceId)).toBe(true)
  })
})

// ─── SBA 3: Indestructible creature NOT destroyed ─────────────────────────────

describe('SBA 3: indestructible creature exemption', () => {
  it('does not destroy a creature with damage ≥ toughness when indestructible', () => {
    // 3/3 indestructible with 5 damage
    const perm = makePermanent('creature_indestructible', {
      damage: 5,
      abilities: ['indestructible'],
    })
    const state = makeGameState({ battlefield: [perm] })

    const next = checkSBAs(state)

    expect(next.battlefield.some(p => p.instanceId === perm.instanceId)).toBe(true)
  })

  it('does not destroy an indestructible creature with toughness reduced to 0 via modifier', () => {
    // indestructible prevents destruction but not toughness ≤ 0 check...
    // Per architecture: indestructible exception only for SBA 2.
    // SBA 1 (toughness ≤ 0) also skips indestructible per the prompt.
    const perm = makePermanent('creature_indestructible', {
      abilities: ['indestructible'],
      counters: { plusOnePlusOne: 0, minusOneMinusOne: 3, loyalty: 0, charge: 0, relentless: 0, year: 0, other: {} },
    })
    const state = makeGameState({ battlefield: [perm] })

    const next = checkSBAs(state)

    // Indestructible skips both SBA 1 and SBA 2
    expect(next.battlefield.some(p => p.instanceId === perm.instanceId)).toBe(true)
  })
})

// ─── SBA 4: Aura host has left ────────────────────────────────────────────────

describe('SBA 4: aura with no host → graveyard', () => {
  it('moves an aura to graveyard when its host is gone', () => {
    const aura = makePermanent('aura_normal', {
      attachedTo: 'nonexistent-host',
      owner: 'p1',
      controller: 'p1',
    })
    const state = makeGameState({ battlefield: [aura] })

    const next = checkSBAs(state)

    expect(next.battlefield.some(p => p.instanceId === aura.instanceId)).toBe(false)
    expect(next.players.p1.graveyard).toContain('aura_normal')
  })

  it('does not remove an aura whose host is still on the battlefield', () => {
    const host = makePermanent('creature_normal', { controller: 'p2' })
    const aura = makePermanent('aura_normal', {
      attachedTo: host.instanceId,
      owner: 'p1',
      controller: 'p1',
    })
    const state = makeGameState({ battlefield: [host, aura] })

    const next = checkSBAs(state)

    expect(next.battlefield.some(p => p.instanceId === aura.instanceId)).toBe(true)
  })
})

// ─── SBA 5: Player at 0 life ──────────────────────────────────────────────────

describe('SBA 5: player at 0 life → game over', () => {
  it('sets gameOver.winner when a player reaches 0 life', () => {
    const state = makeGameState({
      players: { p1: { life: 0 } }
    })

    const next = checkSBAs(state)

    expect(next.gameOver.winner).toBe('p2')
    expect(next.gameOver.reason).toBe('life_total')
  })

  it('fires PLAYER_LOST event', () => {
    const state = makeGameState({ players: { p2: { life: -3 } } })
    checkSBAs(state)
    const events = drainQueue()
    const lost = events.find(e => e.type === 'PLAYER_LOST')
    expect(lost).toBeDefined()
    expect(lost.payload.player).toBe('p2')
  })

  it('p1 wins when p2 is at negative life', () => {
    const state = makeGameState({ players: { p2: { life: -5 } } })
    const next = checkSBAs(state)
    expect(next.gameOver.winner).toBe('p1')
  })
})

// ─── SBA 6: Legendary rule ────────────────────────────────────────────────────

describe('SBA 6: two legendary permanents → one removed', () => {
  it('removes the second legendary when the same player controls two copies', () => {
    const leg1 = makePermanent('legendary_creature', { controller: 'p1', owner: 'p1' })
    const leg2 = makePermanent('legendary_creature', { controller: 'p1', owner: 'p1' })
    const state = makeGameState({ battlefield: [leg1, leg2] })

    const next = checkSBAs(state)

    const remaining = next.battlefield.filter(p => p.cardId === 'legendary_creature')
    expect(remaining.length).toBe(1)
    // First one is kept (by index order)
    expect(remaining[0].instanceId).toBe(leg1.instanceId)
  })

  it('does not apply legendary rule when each player controls one copy', () => {
    const leg1 = makePermanent('legendary_creature', { controller: 'p1', owner: 'p1' })
    const leg2 = makePermanent('legendary_creature', { controller: 'p2', owner: 'p2' })
    const state = makeGameState({ battlefield: [leg1, leg2] })

    const next = checkSBAs(state)

    expect(next.battlefield.filter(p => p.cardId === 'legendary_creature').length).toBe(2)
  })
})

// ─── SBA 7: Token not on battlefield ─────────────────────────────────────────

describe('SBA 7: token in non-battlefield zone ceases to exist', () => {
  it('removes a token that ended up in the graveyard', () => {
    const state = makeGameState({
      players: { p1: { graveyard: ['token_dog', 'creature_normal'] } }
    })

    const next = checkSBAs(state)

    expect(next.players.p1.graveyard).not.toContain('token_dog')
    expect(next.players.p1.graveyard).toContain('creature_normal')
  })

  it('removes a token in exile', () => {
    const state = makeGameState({
      players: { p2: { exile: [{ cardId: 'token_dog' }] } }
    })

    const next = checkSBAs(state)

    expect(next.players.p2.exile.some(e => (typeof e === 'string' ? e : e.cardId) === 'token_dog')).toBe(false)
  })
})

// ─── SBA 8: +1/+1 and -1/-1 counters ─────────────────────────────────────────

describe('SBA 9: +1/+1 and -1/-1 counters net to one type', () => {
  it('removes equal amounts of both counter types', () => {
    const perm = makePermanent('creature_normal', {
      counters: { plusOnePlusOne: 3, minusOneMinusOne: 2, loyalty: 0, charge: 0, relentless: 0, year: 0, other: {} },
    })
    const state = makeGameState({ battlefield: [perm] })

    const next = checkSBAs(state)

    const updated = next.battlefield.find(p => p.instanceId === perm.instanceId)
    expect(updated.counters.plusOnePlusOne).toBe(1)
    expect(updated.counters.minusOneMinusOne).toBe(0)
  })

  it('nets correctly when -1/-1 outnumber +1/+1', () => {
    // creature_normal is 2/2; with 1 +1/+1 and 2 -1/-1, after netting:
    // 0 +1/+1 and 1 -1/-1 → effective toughness 2 - 1 = 1 (creature survives)
    const perm = makePermanent('creature_normal', {
      counters: { plusOnePlusOne: 1, minusOneMinusOne: 2, loyalty: 0, charge: 0, relentless: 0, year: 0, other: {} },
    })
    const state = makeGameState({ battlefield: [perm] })

    const next = checkSBAs(state)

    const updated = next.battlefield.find(p => p.instanceId === perm.instanceId)
    expect(updated).toBeDefined()
    expect(updated.counters.plusOnePlusOne).toBe(0)
    expect(updated.counters.minusOneMinusOne).toBe(1)
  })
})

// ─── SBA 9 (cascade): destroying a creature triggers an aura SBA ──────────────

describe('SBA cascade: creature death triggers aura SBA', () => {
  it('aura falls off when its host creature dies to damage in same SBA check', () => {
    // Creature with lethal damage — its death should cause the aura to also be removed.
    const creature = makePermanent('creature_normal', {
      instanceId: 'creature-host',
      damage: 2,  // lethal for 2/2
      controller: 'p1',
      owner: 'p1',
    })
    const aura = makePermanent('aura_normal', {
      attachedTo: 'creature-host',
      controller: 'p1',
      owner: 'p1',
    })
    const state = makeGameState({ battlefield: [creature, aura] })

    const next = checkSBAs(state)

    // Both removed: creature by damage SBA, aura by host-left SBA in cascade
    expect(next.battlefield.some(p => p.instanceId === creature.instanceId)).toBe(false)
    expect(next.battlefield.some(p => p.instanceId === aura.instanceId)).toBe(false)
    expect(next.players.p1.graveyard).toContain('aura_normal')
  })
})
