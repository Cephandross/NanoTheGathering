import crypto from 'crypto'
import { getCard } from './cardLoader.js'
import { canPayCost, payCost, handleXCost } from './mana.js'
import { pushStack } from './stack.js'
import { executeEffect } from './effects.js'
import { fire } from './events.js'
import { isMainPhase } from './phases.js'

const INSTANT_SPEED_TYPES = new Set(['Instant'])
const SORCERY_SPEED_TYPES = new Set(['Sorcery', 'Creature', 'Enchantment', 'Artifact'])
const PERMANENT_TYPES = new Set(['Creature', 'Enchantment', 'Artifact', 'Planeswalker'])

// canCast(state, slot, cardId) → { legal: boolean, reason?: string }
// Does not modify state.
export function canCast(state, slot, cardId) {
  // Card must be in the player's hand.
  if (!state.players[slot].hand.includes(cardId)) {
    return { legal: false, reason: `[casting] canCast: ${cardId} is not in ${slot}'s hand` }
  }

  let card
  try {
    card = getCard(cardId)
  } catch {
    return { legal: false, reason: `[casting] canCast: card definition not found for ${cardId}` }
  }

  // Timing rules.
  const isInstantSpeed = INSTANT_SPEED_TYPES.has(card.type) || card.keywords?.includes('flash')
  const hasPriority = state.priority === slot

  if (!hasPriority) {
    return { legal: false, reason: `[casting] canCast: ${slot} does not have priority` }
  }

  if (!isInstantSpeed) {
    // Sorcery speed: main phase, stack empty.
    if (!isMainPhase(state)) {
      return { legal: false, reason: `[casting] canCast: ${cardId} requires main phase` }
    }
    if (state.stack.length > 0) {
      return { legal: false, reason: `[casting] canCast: ${cardId} requires an empty stack` }
    }
    if (state.turn.activePlayer !== slot) {
      return { legal: false, reason: `[casting] canCast: ${cardId} requires it to be your turn` }
    }
  }

  // Mana check. X spells are always potentially affordable at X=0.
  const cost = card.cost ?? {}
  const hasXCost = cost.X === true
  const effectiveCost = hasXCost ? { ...cost, X: undefined, generic: (cost.generic ?? 0) } : cost

  if (!canPayCost(state, slot, effectiveCost)) {
    return {
      legal: false,
      reason: `[casting] canCast: ${slot} cannot pay cost ${JSON.stringify(cost)}`
    }
  }

  // Additional cost satisfiable (sacrifice).
  const additionalCost = card.additionalCost
  if (additionalCost) {
    const target = additionalCost.target
    const count = additionalCost.count ?? 1
    const candidates = state.battlefield.filter(p => {
      if (p.controller !== slot) return false
      if (target === 'creature') {
        try {
          const c = getCard(p.cardId)
          return c.type === 'Creature'
        } catch { return false }
      }
      if (target === 'artifact') {
        try {
          const c = getCard(p.cardId)
          return c.type === 'Artifact'
        } catch { return false }
      }
      if (target === 'land') {
        try {
          const c = getCard(p.cardId)
          return c.type === 'Land'
        } catch { return false }
      }
      return true  // 'permanent' matches anything
    })

    if (candidates.length < count) {
      return {
        legal: false,
        reason: `[casting] canCast: cannot satisfy additional cost — need ${count} ${target}(s) to sacrifice`
      }
    }
  }

  return { legal: true }
}

// Build the StackItem effects list for a spell.
// For permanent-type spells, the card enters the battlefield on resolution.
// For instants/sorceries, effects come from declarative abilities.
// Handler cards have empty effects (server calls handler.onResolve instead).
function buildEffects(card, slot, targets, xValue) {
  // Permanent-type spells: entering the battlefield IS the resolution effect.
  // RETURN_TO_BATTLEFIELD with fromZone 'graveyard' gracefully skips removal
  // (the card isn't in the graveyard — it was removed from hand when cast).
  if (PERMANENT_TYPES.has(card.type)) {
    return [{ type: 'RETURN_TO_BATTLEFIELD', cardId: card.id, controller: slot, fromZone: 'graveyard' }]
  }

  // Handler cards: no declarative effects — server calls onResolve.
  if (card.handler) {
    return []
  }

  // Declarative cards: collect effects from all abilities.
  const effects = []
  for (const ability of (card.abilities ?? [])) {
    if (ability.effects && Array.isArray(ability.effects)) {
      effects.push(...ability.effects)
    }
  }
  return effects
}

// castSpell(state, slot, cardId, targets, xValue) → GameState
// Executes the full casting flow: validates, pays costs, removes from hand,
// creates StackItem, pushes to stack, fires SPELL_CAST.
export function castSpell(state, slot, cardId, targets = [], xValue = 0) {
  const check = canCast(state, slot, cardId)
  if (!check.legal) {
    throw new Error(check.reason)
  }

  const card = getCard(cardId)
  const cost = card.cost ?? {}
  const hasXCost = cost.X === true

  // Pay mana cost.
  let next
  if (hasXCost) {
    next = handleXCost(state, slot, cost, xValue)
  } else {
    next = payCost(state, slot, cost)
  }

  // Remove card from player's hand.
  next = structuredClone(next)
  next.version++
  const handIdx = next.players[slot].hand.indexOf(cardId)
  next.players[slot].hand.splice(handIdx, 1)

  // Track spell cast.
  next.turnState.spellsCastByPlayer[slot]++

  // Create StackItem.
  const effects = buildEffects(card, slot, targets, xValue)
  const stackItem = {
    id: crypto.randomUUID(),
    type: 'spell',
    cardId,
    controller: slot,
    targets: targets ?? [],
    xValue,
    effects,
  }

  // Push to stack (creates another clone internally).
  next = pushStack(next, stackItem)

  fire('SPELL_CAST', {
    cardId,
    controller: slot,
    stackItemId: stackItem.id,
    targets: targets ?? [],
    xValue,
  })

  console.log(`[casting] castSpell: ${slot} cast ${cardId} (stack item ${stackItem.id})`)
  return next
}

// playLand(state, slot, cardId) → GameState
// Validates land play rules and places the land directly on the battlefield.
// Lands do not use the stack.
export function playLand(state, slot, cardId) {
  if (!state.players[slot].hand.includes(cardId)) {
    throw new Error(`[casting] playLand: ${cardId} is not in ${slot}'s hand`)
  }

  if (!isMainPhase(state)) {
    throw new Error(`[casting] playLand: can only play a land during main phase`)
  }

  if (state.stack.length > 0) {
    throw new Error(`[casting] playLand: can only play a land when the stack is empty`)
  }

  if (state.turn.activePlayer !== slot) {
    throw new Error(`[casting] playLand: can only play a land on your own turn`)
  }

  const landsPlayed = state.players[slot].landsPlayedThisTurn
  const maxLands = state.players[slot].maxLandsPerTurn

  if (landsPlayed >= maxLands) {
    throw new Error(
      `[casting] playLand: ${slot} has already played ${landsPlayed} land(s) this turn (max ${maxLands})`
    )
  }

  let card
  try {
    card = getCard(cardId)
  } catch {
    throw new Error(`[casting] playLand: card definition not found for ${cardId}`)
  }

  if (card.type !== 'Land') {
    throw new Error(`[casting] playLand: ${cardId} is not a Land`)
  }

  // Remove from hand.
  let next = structuredClone(state)
  next.version++
  const handIdx = next.players[slot].hand.indexOf(cardId)
  next.players[slot].hand.splice(handIdx, 1)

  // Increment land play counter.
  next.players[slot].landsPlayedThisTurn++
  next.players[slot].hasPlayedLandThisTurn = true

  // Create permanent on the battlefield.
  next = executeEffect(next, {
    type: 'RETURN_TO_BATTLEFIELD',
    cardId,
    controller: slot,
    fromZone: 'graveyard',  // card isn't in graveyard — skip removal step gracefully
  }, { controller: slot })

  // Re-find the permanent that was just created to get its instanceId for the LAND_PLAYED event.
  const landPermanent = next.battlefield.find(
    p => p.cardId === cardId && p.controller === slot
  )
  const instanceId = landPermanent?.instanceId ?? 'unknown'

  fire('LAND_PLAYED', { player: slot, cardId, instanceId })
  console.log(`[casting] playLand: ${slot} played ${cardId} (${instanceId})`)
  return next
}
