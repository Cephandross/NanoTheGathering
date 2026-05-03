import { describe, it, expect, beforeEach, vi } from 'vitest'
import { drainQueue } from './events.js'
import { makeGameState, makePermanent } from './testHelpers.js'

vi.mock('./cardLoader.js', () => {
  const cards = {
    'm21_terror_of_the_peaks': {
      id: 'm21_terror_of_the_peaks', name: 'Terror of the Peaks', type: 'Creature',
      subtypes: ['Dragon'], supertypes: [], power: 5, toughness: 4,
      keywords: ['flying'], abilities: ['flying'], implemented: true,
    },
    'm21_mangara_the_diplomat': {
      id: 'm21_mangara_the_diplomat', name: 'Mangara, the Diplomat', type: 'Creature',
      subtypes: ['Human', 'Cleric'], supertypes: ['Legendary'], power: 2, toughness: 4,
      keywords: ['lifelink'], abilities: ['lifelink'], implemented: true,
    },
    'creature_entering': {
      id: 'creature_entering', name: 'Entering Creature', type: 'Creature',
      subtypes: [], supertypes: [], power: 3, toughness: 3,
      keywords: [], abilities: [], implemented: true,
    },
    'noncreature_entering': {
      id: 'noncreature_entering', name: 'Entering Enchantment', type: 'Enchantment',
      subtypes: [], supertypes: [], power: null, toughness: null,
      keywords: [], abilities: [], implemented: true,
    },
    'm21_village_rites': {
      id: 'm21_village_rites', name: 'Village Rites', type: 'Instant',
      subtypes: [], supertypes: [], power: null, toughness: null,
      keywords: [], abilities: [], implemented: true,
    },
    'm21_selfless_savior': {
      id: 'm21_selfless_savior', name: 'Selfless Savior', type: 'Creature',
      subtypes: ['Dog'], supertypes: [], power: 1, toughness: 1,
      keywords: [], abilities: [], implemented: true,
    },
    'm21_azusa_lost_but_seeking': {
      id: 'm21_azusa_lost_but_seeking', name: 'Azusa, Lost but Seeking', type: 'Creature',
      subtypes: ['Human', 'Monk'], supertypes: ['Legendary'], power: 1, toughness: 2,
      keywords: [], abilities: [], implemented: true,
    },
    'm21_liliana_standard_bearer': {
      id: 'm21_liliana_standard_bearer', name: 'Liliana, Standard Bearer', type: 'Creature',
      subtypes: ['Zombie', 'Warlock'], supertypes: ['Legendary'], power: 3, toughness: 1,
      keywords: [], abilities: [], implemented: true,
    },
    'dead_creature': {
      id: 'dead_creature', name: 'Dead Creature', type: 'Creature',
      subtypes: [], supertypes: [], power: 2, toughness: 2,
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

import { handlers } from './cardHandlers.js'

beforeEach(() => {
  drainQueue()
})

// ── m21_terror_of_the_peaks ───────────────────────────────────────────────────

describe('m21_terror_of_the_peaks: onTrigger deals damage equal to entering creature power', () => {
  it('deals damage equal to the entering creature power when triggered', () => {
    const handler = handlers['m21_terror_of_the_peaks']
    const trigger = {
      controller: 'p1',
      sourceInstanceId: 'terror-instance',
      targets: [{ type: 'player', player: 'p2' }],
    }
    const event = { enteringCardId: 'creature_entering', enteringPower: 3 }
    const state = makeGameState()

    const next = handler.onTrigger(state, trigger, event)

    expect(next.players.p2.life).toBe(17)
  })

  it('fizzles when no target is provided', () => {
    const handler = handlers['m21_terror_of_the_peaks']
    const trigger = {
      controller: 'p1',
      sourceInstanceId: 'terror-instance',
      targets: [],
    }
    const event = { enteringCardId: 'creature_entering', enteringPower: 3 }
    const state = makeGameState()

    const next = handler.onTrigger(state, trigger, event)

    expect(next.players.p2.life).toBe(20)
  })

  it('does nothing when entering power is 0', () => {
    const handler = handlers['m21_terror_of_the_peaks']
    const trigger = {
      controller: 'p1',
      sourceInstanceId: 'terror-instance',
      targets: [{ type: 'player', player: 'p2' }],
    }
    const event = { enteringCardId: 'creature_entering', enteringPower: 0 }
    const state = makeGameState()

    const next = handler.onTrigger(state, trigger, event)

    expect(next.players.p2.life).toBe(20)
  })
})

// ── m21_mangara_the_diplomat ──────────────────────────────────────────────────

describe('m21_mangara_the_diplomat: draws on opponent 2+ attackers', () => {
  it('draws a card when opponent attacks with 2 creatures', () => {
    const handler = handlers['m21_mangara_the_diplomat']
    const trigger = {
      controller: 'p1',
      sourceInstanceId: 'mangara-instance',
      sourceEvent: { type: 'ATTACKERS_DECLARED' },
      targets: [],
    }
    const event = { type: 'ATTACKERS_DECLARED' }

    const state = makeGameState({
      combat: {
        attackers: [
          { instanceId: 'a1', controller: 'p2' },
          { instanceId: 'a2', controller: 'p2' },
        ],
        blockers: {},
        damageAssignments: [],
      },
      players: { p1: { hand: [] } },
    })

    const next = handler.onTrigger(state, trigger, event)

    expect(next.players.p1.hand.length).toBe(1)
  })

  it('does not draw when opponent attacks with only 1 creature', () => {
    const handler = handlers['m21_mangara_the_diplomat']
    const trigger = {
      controller: 'p1',
      sourceInstanceId: 'mangara-instance',
      sourceEvent: { type: 'ATTACKERS_DECLARED' },
      targets: [],
    }
    const event = { type: 'ATTACKERS_DECLARED' }

    const state = makeGameState({
      combat: {
        attackers: [{ instanceId: 'a1', controller: 'p2' }],
        blockers: {},
        damageAssignments: [],
      },
      players: { p1: { hand: [] } },
    })

    const next = handler.onTrigger(state, trigger, event)

    expect(next.players.p1.hand.length).toBe(0)
  })

  it('does not draw when the attacker count is for the controller themselves', () => {
    const handler = handlers['m21_mangara_the_diplomat']
    const trigger = {
      controller: 'p1',
      sourceInstanceId: 'mangara-instance',
      sourceEvent: { type: 'ATTACKERS_DECLARED' },
      targets: [],
    }
    const event = { type: 'ATTACKERS_DECLARED' }

    const state = makeGameState({
      combat: {
        attackers: [
          { instanceId: 'a1', controller: 'p1' },
          { instanceId: 'a2', controller: 'p1' },
        ],
        blockers: {},
        damageAssignments: [],
      },
      players: { p1: { hand: [] } },
    })

    const next = handler.onTrigger(state, trigger, event)

    expect(next.players.p1.hand.length).toBe(0)
  })
})

describe('m21_mangara_the_diplomat: draws on opponent 2nd spell', () => {
  it('draws a card when opponent casts their 2nd spell', () => {
    const handler = handlers['m21_mangara_the_diplomat']
    const trigger = {
      controller: 'p1',
      sourceInstanceId: 'mangara-instance',
      sourceEvent: { type: 'SPELL_CAST' },
      targets: [],
    }
    const event = { type: 'SPELL_CAST', controller: 'p2' }

    const state = makeGameState({
      turnState: { spellsCastByPlayer: { p1: 0, p2: 2 } },
      players: { p1: { hand: [] } },
    })

    const next = handler.onTrigger(state, trigger, event)

    expect(next.players.p1.hand.length).toBe(1)
  })

  it('does not draw on opponent 1st or 3rd spell', () => {
    const handler = handlers['m21_mangara_the_diplomat']
    const trigger = {
      controller: 'p1',
      sourceInstanceId: 'mangara-instance',
      sourceEvent: { type: 'SPELL_CAST' },
      targets: [],
    }
    const event = { type: 'SPELL_CAST', controller: 'p2' }

    for (const count of [1, 3]) {
      const state = makeGameState({
        turnState: { spellsCastByPlayer: { p1: 0, p2: count } },
        players: { p1: { hand: [] } },
      })
      const next = handler.onTrigger(state, trigger, event)
      expect(next.players.p1.hand.length).toBe(0)
    }
  })
})

// ── Basic handler existence for all M21 handlers ───────────────────────────────

describe('all M21 handlers export without errors', () => {
  const m21Handlers = [
    'm21_terror_of_the_peaks',
    'm21_elder_gargaroth',
    'm21_brash_taunter',
    'm21_mangara_the_diplomat',
    'm21_liliana_standard_bearer',
    'm21_rin_and_seri_inseparable',
    'm21_grim_tutor',
    'm21_cultivate',
    'm21_azusa_lost_but_seeking',
    'm21_village_rites',
    'm21_peer_into_the_abyss',
    'm21_radha_heart_of_keld',
    'm21_selfless_savior',
    'm21_ghostform',
    'm21_baneslayer_angel',
    'm21_containment_priest',
    'm21_primal_might',
  ]

  for (const cardId of m21Handlers) {
    it(`handler exists for ${cardId}`, () => {
      expect(handlers[cardId]).toBeDefined()
      expect(typeof handlers[cardId]).toBe('object')
    })
  }
})

// ── Additional focused tests ──────────────────────────────────────────────────

describe('m21_village_rites: draws 2 on resolve', () => {
  it('controller draws 2 cards', () => {
    const handler = handlers['m21_village_rites']
    const stackItem = {
      controller: 'p1',
      sourceInstanceId: 'village-rites-instance',
      targets: [],
    }
    const state = makeGameState({ players: { p1: { hand: [] } } })

    const next = handler.onResolve(state, stackItem)

    expect(next.players.p1.hand.length).toBe(2)
  })
})

describe('m21_azusa_lost_but_seeking: sets maxLandsPerTurn on ETB', () => {
  it('sets maxLandsPerTurn to 3 when entering battlefield', () => {
    const handler = handlers['m21_azusa_lost_but_seeking']
    const perm = makePermanent('m21_azusa_lost_but_seeking', {
      controller: 'p1', owner: 'p1',
    })
    const state = makeGameState({ battlefield: [perm] })

    const next = handler.onETB(state, perm.instanceId)

    expect(next.players.p1.maxLandsPerTurn).toBe(3)
  })

  it('resets maxLandsPerTurn to 1 when leaving battlefield', () => {
    const handler = handlers['m21_azusa_lost_but_seeking']
    const state = makeGameState({
      players: { p1: { maxLandsPerTurn: 3 } },
    })

    const next = handler.onLeavesBattlefield(state, 'azusa-instance')

    expect(next.players.p1.maxLandsPerTurn).toBe(1)
  })
})

describe('m21_liliana_standard_bearer: draws based on creaturesDeadThisTurn', () => {
  it('draws cards equal to creaturesDeadThisTurn', () => {
    const handler = handlers['m21_liliana_standard_bearer']
    const perm = makePermanent('m21_liliana_standard_bearer', {
      controller: 'p1', owner: 'p1',
    })
    const state = makeGameState({
      battlefield: [perm],
      turnState: { creaturesDeadThisTurn: 3 },
      players: { p1: { hand: [] } },
    })

    const next = handler.onETB(state, perm.instanceId)

    expect(next.players.p1.hand.length).toBe(3)
  })

  it('draws nothing when no creatures died this turn', () => {
    const handler = handlers['m21_liliana_standard_bearer']
    const perm = makePermanent('m21_liliana_standard_bearer', {
      controller: 'p1', owner: 'p1',
    })
    const state = makeGameState({
      battlefield: [perm],
      turnState: { creaturesDeadThisTurn: 0 },
      players: { p1: { hand: [] } },
    })

    const next = handler.onETB(state, perm.instanceId)

    expect(next.players.p1.hand.length).toBe(0)
  })
})

describe('m21_selfless_savior: grants indestructible on resolve', () => {
  it('gives target creature indestructible until end of turn', () => {
    const handler = handlers['m21_selfless_savior']
    const targetPerm = makePermanent('dead_creature', {
      controller: 'p1', owner: 'p1',
    })
    const stackItem = {
      controller: 'p1',
      sourceInstanceId: 'selfless-instance',
      targets: [{ type: 'permanent', instanceId: targetPerm.instanceId }],
    }
    const state = makeGameState({ battlefield: [targetPerm] })

    const next = handler.onResolve(state, stackItem)

    const updated = next.battlefield.find(p => p.instanceId === targetPerm.instanceId)
    expect(updated.abilities).toContain('indestructible')
    const mod = updated.modifiers.find(m => m.keyword === 'indestructible')
    expect(mod).toBeDefined()
    expect(mod.expires).toBe('end_of_turn')
  })
})
