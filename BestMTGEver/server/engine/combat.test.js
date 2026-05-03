import { describe, it, expect, beforeEach, vi } from 'vitest'
import { drainQueue } from './events.js'
import { makeGameState, makePermanent } from './testHelpers.js'

vi.mock('./cardLoader.js', () => {
  const cards = {
    'creature_3_3': {
      id: 'creature_3_3', name: '3/3 Vanilla', type: 'Creature',
      power: 3, toughness: 3, subtypes: [], supertypes: [],
      keywords: [], abilities: [], implemented: true,
    },
    'creature_2_2': {
      id: 'creature_2_2', name: '2/2 Vanilla', type: 'Creature',
      power: 2, toughness: 2, subtypes: [], supertypes: [],
      keywords: [], abilities: [], implemented: true,
    },
    'creature_1_1': {
      id: 'creature_1_1', name: '1/1 Vanilla', type: 'Creature',
      power: 1, toughness: 1, subtypes: [], supertypes: [],
      keywords: [], abilities: [], implemented: true,
    },
    'creature_4_4': {
      id: 'creature_4_4', name: '4/4 Vanilla', type: 'Creature',
      power: 4, toughness: 4, subtypes: [], supertypes: [],
      keywords: [], abilities: [], implemented: true,
    },
    'creature_5_5_trample': {
      id: 'creature_5_5_trample', name: '5/5 Trample', type: 'Creature',
      power: 5, toughness: 5, subtypes: [], supertypes: [],
      keywords: ['trample'], abilities: ['trample'], implemented: true,
    },
    'creature_1_1_deathtouch': {
      id: 'creature_1_1_deathtouch', name: '1/1 Deathtouch', type: 'Creature',
      power: 1, toughness: 1, subtypes: [], supertypes: [],
      keywords: ['deathtouch'], abilities: ['deathtouch'], implemented: true,
    },
    'creature_2_2_lifelink': {
      id: 'creature_2_2_lifelink', name: '2/2 Lifelink', type: 'Creature',
      power: 2, toughness: 2, subtypes: [], supertypes: [],
      keywords: ['lifelink'], abilities: ['lifelink'], implemented: true,
    },
    'creature_3_3_vigilance': {
      id: 'creature_3_3_vigilance', name: '3/3 Vigilance', type: 'Creature',
      power: 3, toughness: 3, subtypes: [], supertypes: [],
      keywords: ['vigilance'], abilities: ['vigilance'], implemented: true,
    },
    'creature_3_3_menace': {
      id: 'creature_3_3_menace', name: '3/3 Menace', type: 'Creature',
      power: 3, toughness: 3, subtypes: [], supertypes: [],
      keywords: ['menace'], abilities: ['menace'], implemented: true,
    },
    'creature_2_4_slumber': {
      id: 'creature_2_4_slumber', name: '2/4 Slumber', type: 'Creature',
      power: 2, toughness: 4, subtypes: [], supertypes: [],
      keywords: [], abilities: [], implemented: true,
    },
    'creature_1_4_bite': {
      id: 'creature_1_4_bite', name: '1/4 Bite', type: 'Creature',
      power: 1, toughness: 4, subtypes: [], supertypes: [],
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

import { declareAttackers, declareBlockers, assignCombatDamage, resolveSlumberChoice, resolveBiteChoice, endCombat } from './combat.js'

function combatState(overrides = {}) {
  return makeGameState({
    phase: 'COMBAT',
    step: 'DECLARE_ATTACKERS',
    turn: { number: 2, activePlayer: 'p1' },
    priority: 'p1',
    ...overrides,
  })
}

beforeEach(() => {
  drainQueue()
})

// ── Test 1: Unblocked attacker deals damage to player ────────────────────────

describe('Test 1: unblocked 3/3 → 3 damage to player', () => {
  it('deals 3 damage to defending player when unblocked', () => {
    const attacker = makePermanent('creature_3_3', {
      controller: 'p1', owner: 'p1', tapped: false, summoningSick: false,
    })
    let state = combatState({ battlefield: [attacker] })
    state = declareAttackers(state, 'p1', [attacker.instanceId])
    const next = assignCombatDamage(state, false)
    expect(next.players.p2.life).toBe(17)
  })
})

// ── Test 2: Blocked 3/3 vs 2/2 → both take damage, blocker dies ─────────────

describe('Test 2: blocked 3/3 vs 2/2 blocker', () => {
  it('deals damage to both creatures; blocker has lethal damage', () => {
    const attacker = makePermanent('creature_3_3', {
      controller: 'p1', owner: 'p1', tapped: false, summoningSick: false,
    })
    const blocker = makePermanent('creature_2_2', {
      controller: 'p2', owner: 'p2', tapped: false, summoningSick: false,
    })
    let state = combatState({ battlefield: [attacker, blocker] })
    state = declareAttackers(state, 'p1', [attacker.instanceId])
    state = declareBlockers(state, 'p2', [{ blockerInstanceId: blocker.instanceId, attackerInstanceId: attacker.instanceId }])
    const next = assignCombatDamage(state, false)

    const updatedAttacker = next.battlefield.find(p => p.instanceId === attacker.instanceId)
    const updatedBlocker = next.battlefield.find(p => p.instanceId === blocker.instanceId)

    // Attacker takes 2 damage from the 2/2
    expect(updatedAttacker.damage).toBe(2)
    // Blocker takes 3 damage (lethal for a 2/2)
    expect(updatedBlocker.damage).toBe(3)
    // Life totals unchanged (combat was blocked)
    expect(next.players.p2.life).toBe(20)

    // Original not mutated
    const blockerOriginal = state.battlefield.find(p => p.instanceId === blocker.instanceId)
    expect(blockerOriginal.damage).toBe(0)
  })
})

// ── Test 3: 5/5 trample vs 2/2 blocker → 2 to blocker, 3 to player ──────────

describe('Test 3: trample overflow', () => {
  it('assigns 2 to the 2/2 blocker and 3 trample to defending player', () => {
    const attacker = makePermanent('creature_5_5_trample', {
      controller: 'p1', owner: 'p1', tapped: false, summoningSick: false,
      abilities: ['trample'],
    })
    const blocker = makePermanent('creature_2_2', {
      controller: 'p2', owner: 'p2', tapped: false, summoningSick: false,
    })
    let state = combatState({ battlefield: [attacker, blocker] })
    state = declareAttackers(state, 'p1', [attacker.instanceId])
    state = declareBlockers(state, 'p2', [{ blockerInstanceId: blocker.instanceId, attackerInstanceId: attacker.instanceId }])
    const next = assignCombatDamage(state, false)

    const updatedBlocker = next.battlefield.find(p => p.instanceId === blocker.instanceId)
    expect(updatedBlocker.damage).toBe(2)
    expect(next.players.p2.life).toBe(17)  // 3 trample damage
  })
})

// ── Test 4: Deathtouch 1/1 kills any blocker ─────────────────────────────────

describe('Test 4: deathtouch 1/1 vs large blocker', () => {
  it('1 deathtouch damage is tracked; SBAs would destroy the blocker', () => {
    const attacker = makePermanent('creature_1_1_deathtouch', {
      controller: 'p1', owner: 'p1', tapped: false, summoningSick: false,
      abilities: ['deathtouch'],
    })
    const blocker = makePermanent('creature_4_4', {
      controller: 'p2', owner: 'p2', tapped: false, summoningSick: false,
    })
    let state = combatState({ battlefield: [attacker, blocker] })
    state = declareAttackers(state, 'p1', [attacker.instanceId])
    state = declareBlockers(state, 'p2', [{ blockerInstanceId: blocker.instanceId, attackerInstanceId: attacker.instanceId }])
    const next = assignCombatDamage(state, false)

    const updatedBlocker = next.battlefield.find(p => p.instanceId === blocker.instanceId)
    // Blocker takes 1 deathtouch damage (SBA would destroy it)
    expect(updatedBlocker.damage).toBe(1)
    // Defending player takes no damage (creature was blocked)
    expect(next.players.p2.life).toBe(20)
  })
})

// ── Test 5: Lifelink 2/2 → controller gains 2 life ───────────────────────────

describe('Test 5: lifelink', () => {
  it('controller gains life equal to combat damage dealt', () => {
    const attacker = makePermanent('creature_2_2_lifelink', {
      controller: 'p1', owner: 'p1', tapped: false, summoningSick: false,
      abilities: ['lifelink'],
    })
    let state = combatState({ battlefield: [attacker] })
    state = declareAttackers(state, 'p1', [attacker.instanceId])
    const next = assignCombatDamage(state, false)

    expect(next.players.p2.life).toBe(18)   // took 2 damage
    expect(next.players.p1.life).toBe(22)   // gained 2 from lifelink
  })
})

// ── Test 6: Double block ──────────────────────────────────────────────────────

describe('Test 6: double block — 4/4 vs [1/1, 2/2]', () => {
  it('attacker distributes damage across multiple blockers', () => {
    const attacker = makePermanent('creature_4_4', {
      controller: 'p1', owner: 'p1', tapped: false, summoningSick: false,
    })
    const blocker1 = makePermanent('creature_1_1', {
      controller: 'p2', owner: 'p2', tapped: false, summoningSick: false,
    })
    const blocker2 = makePermanent('creature_2_2', {
      controller: 'p2', owner: 'p2', tapped: false, summoningSick: false,
    })
    let state = combatState({ battlefield: [attacker, blocker1, blocker2] })
    state = declareAttackers(state, 'p1', [attacker.instanceId])
    state = declareBlockers(state, 'p2', [
      { blockerInstanceId: blocker1.instanceId, attackerInstanceId: attacker.instanceId },
      { blockerInstanceId: blocker2.instanceId, attackerInstanceId: attacker.instanceId },
    ])
    const next = assignCombatDamage(state, false)

    // Attacker assigns lethal to each blocker in order (1/1 first, then 2/2).
    const b1 = next.battlefield.find(p => p.instanceId === blocker1.instanceId)
    const b2 = next.battlefield.find(p => p.instanceId === blocker2.instanceId)

    // Total damage from 4/4 = 4. First 1 to the 1/1 (lethal), remaining 3 to the 2/2.
    expect(b1.damage).toBe(1)
    expect(b2.damage).toBe(3)
    // No damage to defending player (blocked)
    expect(next.players.p2.life).toBe(20)
  })
})

// ── Test 7: Slumber ───────────────────────────────────────────────────────────

describe('Test 7: slumber choice', () => {
  it('2/2 that slumbers becomes 0/4 (power negated, toughness += power)', () => {
    const creature = makePermanent('creature_2_4_slumber', {
      controller: 'p1', owner: 'p1', tapped: false, summoningSick: false,
    })
    const state = combatState({ battlefield: [creature] })
    const next = resolveSlumberChoice(state, creature.instanceId, 'slumber')

    const updated = next.battlefield.find(p => p.instanceId === creature.instanceId)
    expect(updated.flags.slumbered).toBe(true)

    // Power modifier: -2 (from 2/4 creature with power 2)
    // Toughness modifier: +2
    const powerMods = updated.modifiers.filter(m => m.type === 'power')
    const toughnessMods = updated.modifiers.filter(m => m.type === 'toughness')
    expect(powerMods.some(m => m.value === -2)).toBe(true)
    expect(toughnessMods.some(m => m.value === 2)).toBe(true)
  })

  it('"skip" choice does not slumber the creature', () => {
    const creature = makePermanent('creature_2_4_slumber', {
      controller: 'p1', owner: 'p1', tapped: false, summoningSick: false,
    })
    const state = combatState({ battlefield: [creature] })
    const next = resolveSlumberChoice(state, creature.instanceId, 'skip')

    const updated = next.battlefield.find(p => p.instanceId === creature.instanceId)
    expect(updated.flags.slumbered).toBe(false)
    expect(updated.modifiers.length).toBe(0)
  })
})

// ── Test 8: Bite ──────────────────────────────────────────────────────────────

describe('Test 8: bite choice', () => {
  it('1/4 that bites becomes 4/1 (power += toughness-1, toughness -= toughness-1)', () => {
    const creature = makePermanent('creature_1_4_bite', {
      controller: 'p1', owner: 'p1', tapped: false, summoningSick: false,
    })
    const state = combatState({ battlefield: [creature] })
    const next = resolveBiteChoice(state, creature.instanceId, 'bite')

    const updated = next.battlefield.find(p => p.instanceId === creature.instanceId)
    expect(updated.flags.bit).toBe(true)

    // biteAmount = toughness - 1 = 4 - 1 = 3
    const powerMods = updated.modifiers.filter(m => m.type === 'power')
    const toughnessMods = updated.modifiers.filter(m => m.type === 'toughness')
    expect(powerMods.some(m => m.value === 3)).toBe(true)
    expect(toughnessMods.some(m => m.value === -3)).toBe(true)
  })
})

// ── Test 9: Vigilance ─────────────────────────────────────────────────────────

describe('Test 9: vigilance', () => {
  it('creature with vigilance attacks without being tapped', () => {
    const attacker = makePermanent('creature_3_3_vigilance', {
      controller: 'p1', owner: 'p1', tapped: false, summoningSick: false,
      abilities: ['vigilance'],
    })
    const state = combatState({ battlefield: [attacker] })
    const next = declareAttackers(state, 'p1', [attacker.instanceId])

    const updated = next.battlefield.find(p => p.instanceId === attacker.instanceId)
    expect(updated.tapped).toBe(false)
  })
})

// ── Test 10: Menace — single blocker is rejected ──────────────────────────────

describe('Test 10: menace', () => {
  it('rejects a single-blocker assignment for a menace attacker', () => {
    const attacker = makePermanent('creature_3_3_menace', {
      controller: 'p1', owner: 'p1', tapped: false, summoningSick: false,
      abilities: ['menace'],
    })
    const blocker = makePermanent('creature_2_2', {
      controller: 'p2', owner: 'p2', tapped: false, summoningSick: false,
    })
    let state = combatState({ battlefield: [attacker, blocker] })
    state = declareAttackers(state, 'p1', [attacker.instanceId])

    expect(() =>
      declareBlockers(state, 'p2', [{ blockerInstanceId: blocker.instanceId, attackerInstanceId: attacker.instanceId }])
    ).toThrow('menace')
  })
})
