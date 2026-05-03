import { getCard } from './cardLoader.js'
import { executeEffect } from './effects.js'
import { fire } from './events.js'

// Try to get a card definition without throwing.
function tryGetCard(cardId) {
  try {
    return getCard(cardId)
  } catch {
    return null
  }
}

// Map basic land type names to their produced mana color.
const LAND_TYPE_TO_COLOR = {
  Plains:   'W',
  Island:   'U',
  Swamp:    'B',
  Mountain: 'R',
  Forest:   'G',
}

// Compute a mana pool that combines the player's current pool with
// potential mana from their untapped lands.
// Returns a plain object — does NOT modify state.
function availableManaPool(state, slot) {
  const pool = { ...state.players[slot].manaPool }

  for (const permanent of state.battlefield) {
    if (permanent.controller !== slot) continue
    if (permanent.tapped) continue

    const card = tryGetCard(permanent.cardId)
    if (!card) continue

    const landTypes = card.landTypes ?? []
    for (const landType of landTypes) {
      const color = LAND_TYPE_TO_COLOR[landType]
      if (color) {
        pool[color] = (pool[color] ?? 0) + 1
      }
    }
  }

  return pool
}

// Check whether a mana pool object can satisfy a ManaCost.
// Pays specific color pips first, then generic from whatever remains.
function poolCanPay(pool, cost) {
  const available = { ...pool }

  // Pay specific colored and colorless pips first.
  for (const color of ['W', 'U', 'B', 'R', 'G', 'C']) {
    const needed = cost[color] ?? 0
    if (available[color] < needed) return false
    available[color] -= needed
  }

  // Pay generic from whatever is left.
  let generic = cost.generic ?? 0
  for (const color of ['C', 'W', 'U', 'B', 'R', 'G']) {
    if (generic <= 0) break
    const take = Math.min(generic, available[color])
    available[color] -= take
    generic -= take
  }

  return generic <= 0
}

// canPayCost(state, slot, cost) → boolean
// Checks mana pool AND available untapped lands. Does not modify state.
export function canPayCost(state, slot, cost) {
  const pool = availableManaPool(state, slot)
  return poolCanPay(pool, cost)
}

// payCost(state, slot, cost) → GameState
// Deducts from the mana pool. Throws if the cost cannot be paid.
// Only deducts from the mana pool — does not auto-tap lands.
export function payCost(state, slot, cost) {
  if (!poolCanPay(state.players[slot].manaPool, cost)) {
    throw new Error(
      `[mana] payCost: ${slot} cannot pay cost ${JSON.stringify(cost)} ` +
      `with pool ${JSON.stringify(state.players[slot].manaPool)}`
    )
  }

  const next = structuredClone(state)
  next.version++
  const pool = next.players[slot].manaPool

  // Pay specific colored and colorless pips first.
  for (const color of ['W', 'U', 'B', 'R', 'G', 'C']) {
    const needed = cost[color] ?? 0
    pool[color] -= needed
  }

  // Pay generic from remaining pool (colorless first, then colors).
  let generic = cost.generic ?? 0
  for (const color of ['C', 'W', 'U', 'B', 'R', 'G']) {
    if (generic <= 0) break
    const take = Math.min(generic, pool[color])
    pool[color] -= take
    generic -= take
  }

  const spent = {}
  for (const color of ['W', 'U', 'B', 'R', 'G', 'C']) {
    const diff = state.players[slot].manaPool[color] - pool[color]
    if (diff > 0) spent[color] = diff
  }
  if (cost.generic) spent.generic = cost.generic

  fire('MANA_SPENT', { player: slot, mana: spent })
  console.log(`[mana] payCost: ${slot} paid ${JSON.stringify(cost)}`)
  return next
}

// produceMana(state, instanceId, abilityIndex?) → GameState
// Taps a land (or activates an Artifact mana ability) and adds mana to the
// controlling player's pool. Mana abilities do not use the stack (§16).
// abilityIndex is required for non-land mana abilities so the right effect runs.
export function produceMana(state, instanceId, abilityIndex = null) {
  const permanent = state.battlefield.find(p => p.instanceId === instanceId)
  if (!permanent) {
    throw new Error(`[mana] produceMana: permanent ${instanceId} not found on battlefield`)
  }

  const card = tryGetCard(permanent.cardId)
  const landTypes = card?.landTypes ?? []
  const isLand = card?.type === 'Land' || landTypes.length > 0

  // For non-land permanents: find the mana ability at abilityIndex.
  const ability = (abilityIndex !== null && card?.abilities) ? card.abilities[abilityIndex] : null
  const isArtifactMana = !isLand && ability?.isManaAbility === true

  if (!isLand && !isArtifactMana) {
    throw new Error(`[mana] produceMana: ${instanceId} (${permanent.cardId}) is not a land or mana-producing permanent`)
  }

  if (permanent.tapped) {
    throw new Error(`[mana] produceMana: ${instanceId} is already tapped`)
  }

  if (state.priority !== permanent.controller) {
    throw new Error(
      `[mana] produceMana: ${permanent.controller} does not have priority ` +
      `(priority is ${state.priority})`
    )
  }

  const controller = permanent.controller

  if (isLand) {
    // Tap the land via the effect system so PERMANENT_TAPPED fires.
    let next = executeEffect(state, {
      type: 'TAP_PERMANENT',
      target: { type: 'permanent', instanceId },
    })

    const produced = {}
    for (const landType of landTypes) {
      const color = LAND_TYPE_TO_COLOR[landType]
      if (color) {
        next.players[controller].manaPool[color]++
        produced[color] = (produced[color] ?? 0) + 1
      }
    }

    if (Object.keys(produced).length > 0) {
      fire('MANA_PRODUCED', { player: controller, mana: produced })
      console.log(`[mana] produceMana: ${controller} produced ${JSON.stringify(produced)} from ${instanceId}`)
    }

    return next
  }

  // Artifact mana ability: pay costs (tap and/or sacrifice), then run effects.
  const cost = ability.cost ?? {}
  let next = state

  if (cost.tap) {
    next = executeEffect(next, {
      type: 'TAP_PERMANENT',
      target: { type: 'permanent', instanceId },
    })
  }

  if (cost.sacrifice === 'self') {
    next = executeEffect(next, {
      type: 'DESTROY_PERMANENT',
      target: { type: 'permanent', instanceId },
    })
  }

  // Execute the ability's effects (e.g. PRODUCE_MANA).
  const effects = Array.isArray(ability.effect) ? ability.effect : (ability.effect ? [ability.effect] : [])
  for (const effect of effects) {
    next = executeEffect(next, effect, { controller })
  }

  console.log(`[mana] produceMana: ${controller} activated mana ability ${abilityIndex} on ${instanceId}`)
  return next
}

// emptyManaPool(state, slot) → GameState
// Sets all mana pool values to 0 for the given player.
// Called at the end of each step.
export function emptyManaPool(state, slot) {
  const pool = state.players[slot].manaPool
  const isEmpty = Object.values(pool).every(v => v === 0)
  if (isEmpty) return state  // skip clone when no-op

  const next = structuredClone(state)
  next.version++
  next.players[slot].manaPool = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }
  fire('MANA_EMPTIED', { player: slot })
  console.log(`[mana] emptyManaPool: ${slot}`)
  return next
}

// handleXCost(state, slot, cost, xValue) → GameState
// Validates and pays a cost that contains X.
// xValue replaces X in the cost; the remaining cost + xValue generic is paid.
export function handleXCost(state, slot, cost, xValue) {
  if (!cost.X) {
    throw new Error(`[mana] handleXCost: cost does not contain X: ${JSON.stringify(cost)}`)
  }
  if (typeof xValue !== 'number' || xValue < 0) {
    throw new Error(`[mana] handleXCost: invalid xValue: ${xValue}`)
  }

  // Build the effective cost: strip X flag, add xValue to generic.
  const effectiveCost = { ...cost }
  delete effectiveCost.X
  effectiveCost.generic = (effectiveCost.generic ?? 0) + xValue

  console.log(`[mana] handleXCost: X=${xValue}, effective cost: ${JSON.stringify(effectiveCost)}`)
  return payCost(state, slot, effectiveCost)
}
