import { executeEffect } from './effects.js'
import { fire } from './events.js'
import { getCard } from './cardLoader.js'

function tryGetCard(cardId) {
  try { return getCard(cardId) } catch { return null }
}

// Compute effective toughness: base + counters + power/toughness modifiers.
function effectiveToughness(permanent, card) {
  const base = card?.toughness ?? 0
  let value = base + permanent.counters.plusOnePlusOne - permanent.counters.minusOneMinusOne
  for (const mod of permanent.modifiers) {
    if (mod.type === 'toughness') value += mod.value
  }
  return value
}

// Check whether a permanent currently has indestructible.
function isIndestructible(permanent) {
  if (permanent.abilities.includes('indestructible')) return true
  return permanent.modifiers.some(m => m.type === 'keyword_grant' && m.keyword === 'indestructible')
}

// Apply a single SBA pass to `next` (a clone of state).
// Returns true if any SBA triggered, false otherwise.
// Mutates `next` directly (it's already a clone).
function applyOneSBAPass(next) {
  let anyTriggered = false

  // ── SBA 1 & 2: Creature with toughness ≤ 0 or damage ≥ toughness ──────────
  // Collect first to avoid modifying the array mid-loop.
  const toDestroy = []
  for (const permanent of next.battlefield) {
    const card = tryGetCard(permanent.cardId)
    if (!card || card.type !== 'Creature') continue
    if (isIndestructible(permanent)) continue

    const tough = effectiveToughness(permanent, card)
    const zeroToughness = tough <= 0
    const lethalDamage = permanent.damage > 0 && permanent.damage >= tough

    if (zeroToughness || lethalDamage) {
      toDestroy.push(permanent.instanceId)
    }
  }

  for (const instanceId of toDestroy) {
    const perm = next.battlefield.find(p => p.instanceId === instanceId)
    if (!perm) continue  // already removed by a prior SBA in this pass

    const card = tryGetCard(perm.cardId)
    const isCreature = card?.type === 'Creature'
    const effectiveTough = effectiveToughness(perm, card)
    const powerVal = (card?.power ?? 0) + perm.counters.plusOnePlusOne - perm.counters.minusOneMinusOne

    next.battlefield = next.battlefield.filter(p => p.instanceId !== instanceId)
    next.players[perm.owner].graveyard.unshift(perm.cardId)

    fire('PERMANENT_DESTROYED', { instanceId, cardId: perm.cardId })
    fire('PERMANENT_LEFT', { instanceId, cardId: perm.cardId, controller: perm.controller, toZone: 'graveyard' })
    if (isCreature) {
      next.turnState.creaturesDeadThisTurn++
      next.turnState.creaturesThatDiedThisTurn.push(perm.cardId)
      fire('CREATURE_DIED', {
        instanceId,
        cardId: perm.cardId,
        controller: perm.controller,
        power: Math.max(0, powerVal),
        toughness: Math.max(0, effectiveTough),
      })
      console.log(`[sba] creature destroyed: ${perm.cardId} (${instanceId}) — toughness/damage SBA`)
    }
    anyTriggered = true
  }

  // ── SBA 3: Aura with no legal host → graveyard ────────────────────────────
  const aurasToRemove = []
  for (const permanent of next.battlefield) {
    const card = tryGetCard(permanent.cardId)
    if (!card || card.type !== 'Enchantment') continue
    if (!card.subtypes?.includes('Aura')) continue

    const hostId = permanent.attachedTo
    if (!hostId) {
      aurasToRemove.push(permanent.instanceId)
      continue
    }
    const hostExists = next.battlefield.some(p => p.instanceId === hostId)
    if (!hostExists) {
      aurasToRemove.push(permanent.instanceId)
    }
  }

  for (const instanceId of aurasToRemove) {
    const perm = next.battlefield.find(p => p.instanceId === instanceId)
    if (!perm) continue

    next.battlefield = next.battlefield.filter(p => p.instanceId !== instanceId)
    next.players[perm.owner].graveyard.unshift(perm.cardId)
    fire('PERMANENT_LEFT', { instanceId, cardId: perm.cardId, controller: perm.controller, toZone: 'graveyard' })
    console.log(`[sba] aura removed (lost host): ${perm.cardId} (${instanceId})`)
    anyTriggered = true
  }

  // ── SBA 4: Player at life ≤ 0 → game over ────────────────────────────────
  for (const slot of ['p1', 'p2']) {
    if (next.players[slot].life <= 0 && !next.gameOver.winner) {
      const winner = slot === 'p1' ? 'p2' : 'p1'
      next.gameOver = { winner, reason: 'life_total' }
      fire('PLAYER_LOST', { player: slot, reason: 'life_total' })
      console.log(`[sba] player ${slot} lost: life ≤ 0`)
      anyTriggered = true
    }
  }

  // ── SBA 5: Player drew from empty library → game over ─────────────────────
  // Check during DRAW step when active player has empty library.
  if (next.step === 'DRAW' && !next.gameOver.winner) {
    const active = next.turn.activePlayer
    if (next.players[active].library.length === 0 && !next.players[active].hasDrawnThisTurn) {
      const winner = active === 'p1' ? 'p2' : 'p1'
      next.gameOver = { winner, reason: 'drew_from_empty_library' }
      fire('PLAYER_LOST', { player: active, reason: 'drew_from_empty_library' })
      console.log(`[sba] player ${active} lost: drew from empty library`)
      anyTriggered = true
    }
  }

  // ── SBA 6: Two legendary permanents with same cardId, same controller ──────
  // Keep the first one found (index-order), remove all subsequent.
  const seenLegendary = {}
  const legendaryToRemove = []
  for (const permanent of next.battlefield) {
    const card = tryGetCard(permanent.cardId)
    if (!card?.supertypes?.includes('Legendary')) continue

    const key = `${permanent.controller}:${permanent.cardId}`
    if (seenLegendary[key]) {
      legendaryToRemove.push(permanent.instanceId)
    } else {
      seenLegendary[key] = true
    }
  }

  for (const instanceId of legendaryToRemove) {
    const perm = next.battlefield.find(p => p.instanceId === instanceId)
    if (!perm) continue

    next.battlefield = next.battlefield.filter(p => p.instanceId !== instanceId)
    next.players[perm.owner].graveyard.unshift(perm.cardId)
    fire('PERMANENT_LEFT', { instanceId, cardId: perm.cardId, controller: perm.controller, toZone: 'graveyard' })
    console.log(`[sba] legendary rule: removed duplicate ${perm.cardId} (${instanceId})`)
    anyTriggered = true
  }

  // ── SBA 7: Token not on battlefield → removed from all zones ──────────────
  // Tokens only exist on the battlefield. Remove from any player zone.
  for (const slot of ['p1', 'p2']) {
    for (const zone of ['hand', 'graveyard', 'exile']) {
      const zoneArr = next.players[slot][zone]
      const before = zoneArr.length
      next.players[slot][zone] = zoneArr.filter(entry => {
        const cardId = typeof entry === 'string' ? entry : entry.cardId
        const card = tryGetCard(cardId)
        return !card?.isToken
      })
      if (next.players[slot][zone].length !== before) {
        console.log(`[sba] token(s) removed from ${slot}.${zone}`)
        anyTriggered = true
      }
    }
  }

  // ── SBA 8: Planeswalker with 0 or fewer loyalty counters → destroyed ───────
  const planeswalkerToDestroy = []
  for (const permanent of next.battlefield) {
    const card = tryGetCard(permanent.cardId)
    if (!card || card.type !== 'Planeswalker') continue
    if (permanent.counters.loyalty <= 0) {
      planeswalkerToDestroy.push(permanent.instanceId)
    }
  }

  for (const instanceId of planeswalkerToDestroy) {
    const perm = next.battlefield.find(p => p.instanceId === instanceId)
    if (!perm) continue

    next.battlefield = next.battlefield.filter(p => p.instanceId !== instanceId)
    next.players[perm.owner].graveyard.unshift(perm.cardId)
    fire('PERMANENT_DESTROYED', { instanceId, cardId: perm.cardId })
    fire('PERMANENT_LEFT', { instanceId, cardId: perm.cardId, controller: perm.controller, toZone: 'graveyard' })
    console.log(`[sba] planeswalker destroyed: ${perm.cardId} (${instanceId}) — 0 loyalty`)
    anyTriggered = true
  }

  // ── SBA 9: +1/+1 and -1/-1 counters on same permanent → net to one type ───
  for (let i = 0; i < next.battlefield.length; i++) {
    const perm = next.battlefield[i]
    const plus = perm.counters.plusOnePlusOne
    const minus = perm.counters.minusOneMinusOne
    if (plus > 0 && minus > 0) {
      const net = Math.min(plus, minus)
      next.battlefield[i].counters.plusOnePlusOne -= net
      next.battlefield[i].counters.minusOneMinusOne -= net
      console.log(`[sba] counter netting on ${perm.instanceId}: removed ${net} of each type`)
      anyTriggered = true
    }
  }

  return anyTriggered
}

// checkSBAs(state) → GameState
// Checks all SBAs simultaneously in a single pass, applies all that trigger,
// then repeats until no new SBAs trigger (cascade loop).
export function checkSBAs(state) {
  // Clone once for this check cycle.
  let next = structuredClone(state)
  next.version++

  const triggered = applyOneSBAPass(next)

  if (!triggered) {
    return next
  }

  // At least one SBA fired — check again (cascade).
  console.log(`[sba] SBAs triggered — checking again for cascade`)
  return checkSBAs(next)
}
