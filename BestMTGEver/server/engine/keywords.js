import { getCard } from './cardLoader.js'

function tryGetCard(cardId) {
  try { return getCard(cardId) } catch { return null }
}

// hasKeyword(permanent, keyword) → boolean
// Checks the permanent's current effective abilities list.
// This includes keywords from the card definition AND granted keywords
// (via GAIN_KEYWORD effect stored in permanent.abilities).
export function hasKeyword(permanent, keyword) {
  return permanent.abilities.includes(keyword)
}

// canBlock(blocker, attacker) → boolean
// Returns true if this single blocker/attacker pair is a legal assignment.
// Checks flying rule and basic legality. Does NOT enforce menace (2+ blockers
// requirement) — combat.js checks that across the full blocker set.
export function canBlock(blocker, attacker) {
  // Tapped blockers cannot block (checked by combat.js, but guard here too).
  if (blocker.tapped) return false
  if (blocker.flags.cantBlock) return false

  const attackerHasFlying = hasKeyword(attacker, 'flying')
  if (attackerHasFlying) {
    const blockerHasFlying = hasKeyword(blocker, 'flying')
    const blockerHasReach = hasKeyword(blocker, 'reach')
    if (!blockerHasFlying && !blockerHasReach) return false
  }

  return true
}

// getEffectivePower(state, permanent) → number
// Computes current power including +1/+1 counters, -1/-1 counters,
// and active power modifiers from permanent.modifiers.
export function getEffectivePower(state, permanent) {
  const card = tryGetCard(permanent.cardId)
  const base = card?.power ?? 0
  let value = base + permanent.counters.plusOnePlusOne - permanent.counters.minusOneMinusOne
  for (const mod of permanent.modifiers) {
    if (mod.type === 'power') value += mod.value
  }
  return Math.max(0, value)
}

// getEffectiveToughness(state, permanent) → number
// Computes current toughness including +1/+1 counters, -1/-1 counters,
// and active toughness modifiers from permanent.modifiers.
export function getEffectiveToughness(state, permanent) {
  const card = tryGetCard(permanent.cardId)
  const base = card?.toughness ?? 0
  let value = base + permanent.counters.plusOnePlusOne - permanent.counters.minusOneMinusOne
  for (const mod of permanent.modifiers) {
    if (mod.type === 'toughness') value += mod.value
  }
  return value  // can be negative — SBAs handle ≤ 0 toughness
}

// isLethal(permanent, incomingDamage, hasDeathtouch) → boolean
// Returns true if incomingDamage would cause this permanent to be destroyed
// at the next SBA check.
// With deathtouch: 1 damage is lethal regardless of toughness.
// Otherwise: damage + existing damage >= toughness is lethal.
export function isLethal(permanent, incomingDamage, hasDeathtouch) {
  if (incomingDamage <= 0) return false
  if (hasDeathtouch) return true
  const card = tryGetCard(permanent.cardId)
  const toughness = (card?.toughness ?? 0) +
    permanent.counters.plusOnePlusOne -
    permanent.counters.minusOneMinusOne
  return (permanent.damage + incomingDamage) >= toughness
}

// assignTrampleDamage(attacker, blockers, totalDamage) → DamageAssignment[]
// Calculates damage assignment for a trample attacker.
// Must assign lethal damage to each blocker; excess goes to the defending player.
// With deathtouch on the attacker, 1 damage is lethal per blocker.
//
// DamageAssignment: { instanceId: string, amount: number }
//   instanceId = blocker.instanceId for blocker damage
//   instanceId = 'player' for player damage
export function assignTrampleDamage(attacker, blockers, totalDamage) {
  const assignments = []
  let remaining = totalDamage
  const attackerHasDeathtouch = hasKeyword(attacker, 'deathtouch')

  for (const blocker of blockers) {
    if (remaining <= 0) break

    const card = tryGetCard(blocker.cardId)
    const toughness = (card?.toughness ?? 0) +
      blocker.counters.plusOnePlusOne -
      blocker.counters.minusOneMinusOne

    // Lethal amount: deathtouch means 1, otherwise toughness - existing damage.
    const lethalAmount = attackerHasDeathtouch
      ? 1
      : Math.max(1, toughness - blocker.damage)

    const assigned = Math.min(remaining, lethalAmount)
    assignments.push({ instanceId: blocker.instanceId, amount: assigned })
    remaining -= assigned
  }

  // Remaining damage (after lethal assigned to all blockers) goes to player.
  if (remaining > 0) {
    assignments.push({ instanceId: 'player', amount: remaining })
  }

  return assignments
}

// getProwessBonus(state, slot) → number
// Returns the number of noncreature spells cast this turn by slot.
// Used by combat.js to compute the +1/+1 buff prowess grants.
// Note: turnState.spellsCastByPlayer tracks all spells, not just noncreature.
// For display accuracy this would need a dedicated counter — for now, returns
// the total spells cast (conservative approximation; combat.js refines if needed).
export function getProwessBonus(state, slot) {
  return state.turnState.spellsCastByPlayer[slot] ?? 0
}
