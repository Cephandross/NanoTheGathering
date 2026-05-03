import { describe, it, expect, beforeEach, vi } from 'vitest'
import { drainQueue } from './events.js'
import { makeGameState, makePermanent } from './testHelpers.js'

vi.mock('./cardLoader.js', () => {
  const cards = {
    'nano_wont_drop_it': {
      id: 'nano_wont_drop_it', name: "Won't Drop It", type: 'Enchantment',
      subtypes: ['Aura'], supertypes: [], power: null, toughness: null,
      keywords: [], abilities: [], implemented: true,
    },
    'nano_the_pack_remembers': {
      id: 'nano_the_pack_remembers', name: 'The Pack Remembers', type: 'Enchantment',
      subtypes: [], supertypes: [], power: null, toughness: null,
      keywords: [], abilities: [], implemented: true,
    },
    'nano_separation_anxiety': {
      id: 'nano_separation_anxiety', name: 'Separation Anxiety', type: 'Enchantment',
      subtypes: [], supertypes: [], power: null, toughness: null,
      keywords: [], abilities: [], implemented: true,
    },
    'dog_creature': {
      id: 'dog_creature', name: 'Good Dog', type: 'Creature',
      subtypes: ['Dog'], supertypes: [], power: 2, toughness: 2,
      keywords: [], abilities: [], implemented: true,
    },
    'non_dog_creature': {
      id: 'non_dog_creature', name: 'Bad Cat', type: 'Creature',
      subtypes: ['Cat'], supertypes: [], power: 1, toughness: 1,
      keywords: [], abilities: [], implemented: true,
    },
    'token_nap': {
      id: 'token_nap', name: 'Nap', type: 'Artifact',
      subtypes: [], supertypes: [], power: null, toughness: null,
      keywords: [], abilities: [], isToken: true, implemented: true,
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

import { handlers } from './cardHandlers.js'

beforeEach(() => {
  drainQueue()
})

// ── nano_separation_anxiety ───────────────────────────────────────────────────

describe('nano_separation_anxiety: deals damage equal to departed creature power', () => {
  it('deals damage to the target equal to sourceEvent power', () => {
    const handler = handlers['nano_separation_anxiety']
    const trigger = {
      controller: 'p1',
      sourceInstanceId: 'sep-anxiety-instance',
      targets: [{ type: 'player', player: 'p2' }],
    }
    const event = { cardId: 'dog_creature', controller: 'p1', power: 3 }
    const state = makeGameState()

    const next = handler.onTrigger(state, trigger, event)

    expect(next.players.p2.life).toBe(17)
  })

  it('does nothing when power is 0', () => {
    const handler = handlers['nano_separation_anxiety']
    const trigger = {
      controller: 'p1',
      sourceInstanceId: 'sep-anxiety-instance',
      targets: [{ type: 'player', player: 'p2' }],
    }
    const event = { cardId: 'dog_creature', controller: 'p1', power: 0 }
    const state = makeGameState()

    const next = handler.onTrigger(state, trigger, event)

    expect(next.players.p2.life).toBe(20)
  })

  it('does nothing when no target is provided', () => {
    const handler = handlers['nano_separation_anxiety']
    const trigger = {
      controller: 'p1',
      sourceInstanceId: 'sep-anxiety-instance',
      targets: [],
    }
    const event = { cardId: 'dog_creature', controller: 'p1', power: 4 }
    const state = makeGameState()

    const next = handler.onTrigger(state, trigger, event)

    expect(next.players.p2.life).toBe(20)
  })
})

// ── nano_the_pack_remembers ───────────────────────────────────────────────────

describe('nano_the_pack_remembers: exiles dying Dog with cast permission', () => {
  it('moves a dying Dog from graveyard to exile with castableFrom and additionalCost', () => {
    const handler = handlers['nano_the_pack_remembers']
    const trigger = {
      controller: 'p1',
      sourceInstanceId: 'pack-remembers-instance',
      targets: [],
    }
    const event = { cardId: 'dog_creature', controller: 'p1' }
    const state = makeGameState({
      players: {
        p1: { graveyard: ['dog_creature'] },
      },
    })

    const next = handler.onTrigger(state, trigger, event)

    expect(next.players.p1.graveyard).not.toContain('dog_creature')
    const exiledEntry = next.players.p1.exile.find(
      e => (typeof e === 'string' ? e : e.cardId) === 'dog_creature'
    )
    expect(exiledEntry).toBeDefined()
    expect(exiledEntry.castableFrom).toBe(true)
    expect(exiledEntry.additionalCost).toEqual({ C: 1 })
  })

  it('does not intercept non-Dog creatures', () => {
    const handler = handlers['nano_the_pack_remembers']
    const trigger = {
      controller: 'p1',
      sourceInstanceId: 'pack-remembers-instance',
      targets: [],
    }
    const event = { cardId: 'non_dog_creature', controller: 'p1' }
    const state = makeGameState({
      players: {
        p1: { graveyard: ['non_dog_creature'] },
      },
    })

    const next = handler.onTrigger(state, trigger, event)

    // Non-dog stays in graveyard, nothing exiled
    expect(next.players.p1.graveyard).toContain('non_dog_creature')
    expect(next.players.p1.exile.some(
      e => (typeof e === 'string' ? e : e.cardId) === 'non_dog_creature'
    )).toBe(false)
  })

  it('does not intercept Dogs owned by opponent', () => {
    const handler = handlers['nano_the_pack_remembers']
    const trigger = {
      controller: 'p1',
      sourceInstanceId: 'pack-remembers-instance',
      targets: [],
    }
    // Dog is owned/controlled by p2, controller is p1
    const event = { cardId: 'dog_creature', controller: 'p2' }
    const state = makeGameState({
      players: {
        p2: { graveyard: ['dog_creature'] },
      },
    })

    const next = handler.onTrigger(state, trigger, event)

    // p2's graveyard untouched
    expect(next.players.p2.graveyard).toContain('dog_creature')
  })
})

// ── nano_wont_drop_it ─────────────────────────────────────────────────────────

describe("nano_wont_drop_it: returns to hand when leaving battlefield", () => {
  it('returns the aura to owner hand from graveyard when leaving battlefield', () => {
    const handler = handlers['nano_wont_drop_it']
    const state = makeGameState({
      players: {
        p1: { graveyard: ['nano_wont_drop_it'] },
      },
    })

    const next = handler.onLeavesBattlefield(state, 'some-aura-instance-id')

    expect(next.players.p1.graveyard).not.toContain('nano_wont_drop_it')
    expect(next.players.p1.hand).toContain('nano_wont_drop_it')
  })

  it('returns the aura to owner hand from exile', () => {
    const handler = handlers['nano_wont_drop_it']
    const state = makeGameState({
      players: {
        p1: { exile: [{ cardId: 'nano_wont_drop_it' }] },
      },
    })

    const next = handler.onLeavesBattlefield(state, 'some-aura-instance-id')

    expect(next.players.p1.exile.some(
      e => (typeof e === 'string' ? e : e.cardId) === 'nano_wont_drop_it'
    )).toBe(false)
    expect(next.players.p1.hand).toContain('nano_wont_drop_it')
  })

  it('returns unchanged state if card is not found in any zone', () => {
    const handler = handlers['nano_wont_drop_it']
    const state = makeGameState()

    const next = handler.onLeavesBattlefield(state, 'some-aura-instance-id')

    expect(next).toBe(state)
  })
})

// ── Basic import / no-throw for all handlers ──────────────────────────────────

describe('all handlers can be imported', () => {
  const expectedHandlers = [
    'nano_the_good_years',
    'nano_separation_anxiety',
    'nano_overprotective',
    'nano_the_pack_remembers',
    'nano_territorial_challenge',
    'nano_the_nose_knows',
    'nano_it_followed_me_home',
    'nano_off_the_counter',
    'nano_wont_drop_it',
    'nano_wont_leave_your_side',
    'nano_knows_the_way_home',
    'nano_muddy_floor_clean_heart',
  ]

  for (const cardId of expectedHandlers) {
    it(`handler exists for ${cardId}`, () => {
      expect(handlers[cardId]).toBeDefined()
      expect(typeof handlers[cardId]).toBe('object')
    })
  }
})
