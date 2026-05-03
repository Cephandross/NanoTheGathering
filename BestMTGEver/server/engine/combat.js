import { executeEffect } from './effects.js'
import { fire } from './events.js'
import { hasKeyword, canBlock, getEffectivePower, getEffectiveToughness, assignTrampleDamage } from './keywords.js'
import { getCard as _getCard } from './cardLoader.js'

function lookupCard(cardId) {
  try { return _getCard(cardId) } catch { return null }
}

// declareAttackers(state, slot, attackerInstanceIds) → GameState
// Validates and records attackers. Taps them (unless vigilance).
export function declareAttackers(state, slot, attackerInstanceIds) {
  const next = structuredClone(state)
  next.version++

  const activePlayer = next.turn.activePlayer
  if (activePlayer !== slot) {
    throw new Error(`[combat] declareAttackers: ${slot} is not the active player`)
  }

  // Check mustAttack creatures are included if able.
  for (const permanent of next.battlefield) {
    if (permanent.controller !== slot) continue
    if (!permanent.flags.mustAttack) continue
    const card = lookupCard(permanent.cardId)
    if (!card || card.type !== 'Creature') continue

    const canAttack = !permanent.tapped &&
      (!permanent.summoningSick || hasKeyword(permanent, 'haste')) &&
      !permanent.flags.cantAttack

    if (canAttack && !attackerInstanceIds.includes(permanent.instanceId)) {
      throw new Error(
        `[combat] declareAttackers: ${permanent.instanceId} has mustAttack and must be included`
      )
    }
  }

  // Validate each declared attacker.
  for (const instanceId of attackerInstanceIds) {
    const permanent = next.battlefield.find(p => p.instanceId === instanceId)
    if (!permanent) {
      throw new Error(`[combat] declareAttackers: attacker ${instanceId} not on battlefield`)
    }
    if (permanent.controller !== slot) {
      throw new Error(`[combat] declareAttackers: ${instanceId} is not controlled by ${slot}`)
    }

    const card = lookupCard(permanent.cardId)
    if (!card || card.type !== 'Creature') {
      throw new Error(`[combat] declareAttackers: ${instanceId} is not a creature`)
    }
    if (permanent.tapped) {
      throw new Error(`[combat] declareAttackers: ${instanceId} is tapped and cannot attack`)
    }
    if (permanent.summoningSick && !hasKeyword(permanent, 'haste')) {
      throw new Error(`[combat] declareAttackers: ${instanceId} has summoning sickness`)
    }
    if (permanent.flags.cantAttack) {
      throw new Error(`[combat] declareAttackers: ${instanceId} has cantAttack flag`)
    }

    // Tap the attacker unless it has vigilance.
    if (!hasKeyword(permanent, 'vigilance')) {
      const idx = next.battlefield.findIndex(p => p.instanceId === instanceId)
      next.battlefield[idx].tapped = true
      fire('PERMANENT_TAPPED', { instanceId })
    }

    fire('CREATURE_ATTACKED', { instanceId, controller: slot })
    console.log(`[combat] attacker declared: ${permanent.cardId} (${instanceId})`)
  }

  // Record attackers in combat state.
  next.combat.declared = true
  next.combat.attackers = attackerInstanceIds.map(instanceId => ({
    instanceId,
    isBlocked: false,
    blockerInstanceIds: [],
    damageOrder: [],
  }))
  next.turnState.attacksThisTurn += attackerInstanceIds.length

  fire('ATTACKERS_DECLARED', {
    attackers: attackerInstanceIds.map(id => ({ instanceId: id, controller: slot })),
  })
  console.log(`[combat] ATTACKERS_DECLARED: ${attackerInstanceIds.length} attacker(s)`)
  return next
}

// declareBlockers(state, slot, blockerPairs) → GameState
// blockerPairs: [{ blockerInstanceId, attackerInstanceId }]
export function declareBlockers(state, slot, blockerPairs) {
  const activePlayer = state.turn.activePlayer
  const defendingSlot = activePlayer === 'p1' ? 'p2' : 'p1'

  if (slot !== defendingSlot) {
    throw new Error(`[combat] declareBlockers: ${slot} is not the defending player`)
  }

  const next = structuredClone(state)
  next.version++

  // Validate each blocker.
  for (const { blockerInstanceId, attackerInstanceId } of blockerPairs) {
    const blocker = next.battlefield.find(p => p.instanceId === blockerInstanceId)
    if (!blocker) {
      throw new Error(`[combat] declareBlockers: blocker ${blockerInstanceId} not on battlefield`)
    }
    if (blocker.controller !== slot) {
      throw new Error(`[combat] declareBlockers: blocker ${blockerInstanceId} not controlled by ${slot}`)
    }
    if (blocker.tapped || blocker.flags.cantBlock) {
      throw new Error(`[combat] declareBlockers: blocker ${blockerInstanceId} cannot block`)
    }

    const attacker = next.battlefield.find(p => p.instanceId === attackerInstanceId)
    if (!attacker) {
      throw new Error(`[combat] declareBlockers: attacker ${attackerInstanceId} not found`)
    }

    // Flying/reach check.
    if (!canBlock(blocker, attacker)) {
      throw new Error(
        `[combat] declareBlockers: ${blockerInstanceId} cannot block ${attackerInstanceId} (flying rule)`
      )
    }

    fire('CREATURE_BLOCKED', { attackerInstanceId, blockerInstanceId })
    console.log(`[combat] blocker declared: ${blocker.cardId} blocks ${attacker.cardId}`)
  }

  // Menace check: any attacker with menace must be blocked by 2+ blockers.
  const blockerCountPerAttacker = {}
  for (const { attackerInstanceId } of blockerPairs) {
    blockerCountPerAttacker[attackerInstanceId] = (blockerCountPerAttacker[attackerInstanceId] ?? 0) + 1
  }
  for (const [attackerInstanceId, count] of Object.entries(blockerCountPerAttacker)) {
    const attacker = next.battlefield.find(p => p.instanceId === attackerInstanceId)
    if (attacker && hasKeyword(attacker, 'menace') && count < 2) {
      throw new Error(
        `[combat] declareBlockers: ${attackerInstanceId} has menace and must be blocked by 2+ creatures`
      )
    }
  }

  // Update combat state: mark attackers as blocked and record their blocker lists.
  next.combat.blockers = blockerPairs.map(p => ({ ...p }))

  for (const { blockerInstanceId, attackerInstanceId } of blockerPairs) {
    const attackerRecord = next.combat.attackers.find(a => a.instanceId === attackerInstanceId)
    if (attackerRecord) {
      if (!attackerRecord.blockerInstanceIds.includes(blockerInstanceId)) {
        attackerRecord.blockerInstanceIds.push(blockerInstanceId)
      }
      attackerRecord.isBlocked = true
    }
  }

  // Mark unblocked attackers.
  for (const attackerRecord of next.combat.attackers) {
    if (!attackerRecord.isBlocked) {
      const attacker = next.battlefield.find(p => p.instanceId === attackerRecord.instanceId)
      if (attacker) {
        fire('CREATURE_UNBLOCKED', { instanceId: attackerRecord.instanceId })
      }
    }
  }

  fire('BLOCKERS_DECLARED', { blockers: blockerPairs })
  console.log(`[combat] BLOCKERS_DECLARED: ${blockerPairs.length} blocker(s)`)
  return next
}

// assignCombatDamage(state, firstStrike) → GameState
// firstStrike=true: only first/double strikers deal damage.
// firstStrike=false: only non-first-strike and double strikers deal damage.
export function assignCombatDamage(state, firstStrike = false) {
  let next = structuredClone(state)
  next.version++

  const activePlayer = next.turn.activePlayer
  const defendingPlayer = activePlayer === 'p1' ? 'p2' : 'p1'

  for (const attackerRecord of next.combat.attackers) {
    const attacker = next.battlefield.find(p => p.instanceId === attackerRecord.instanceId)
    if (!attacker) continue  // attacker may have died in first strike damage

    const hasFirstStrike = hasKeyword(attacker, 'first strike')
    const hasDoubleStrike = hasKeyword(attacker, 'double strike')

    // Determine if this attacker deals damage in this pass.
    const dealsInFirstPass = hasFirstStrike || hasDoubleStrike
    const dealsInSecondPass = !hasFirstStrike || hasDoubleStrike

    if (firstStrike && !dealsInFirstPass) continue
    if (!firstStrike && !dealsInSecondPass) continue

    const attackerPower = getEffectivePower(next, attacker)
    if (attackerPower <= 0) continue

    const hasTramp = hasKeyword(attacker, 'trample')
    const attackerHasLifelink = hasKeyword(attacker, 'lifelink')

    if (attackerRecord.isBlocked && attackerRecord.blockerInstanceIds.length > 0) {
      // Collect the live blockers in damage-order.
      const orderedBlockers = (attackerRecord.damageOrder.length > 0
        ? attackerRecord.damageOrder
        : attackerRecord.blockerInstanceIds
      ).map(id => next.battlefield.find(p => p.instanceId === id)).filter(Boolean)

      let lifeTotalDamageDealt = 0

      if (hasTramp) {
        const assignments = assignTrampleDamage(attacker, orderedBlockers, attackerPower)
        for (const { instanceId, amount } of assignments) {
          if (instanceId === 'player') {
            const idx = next.battlefield.findIndex(p => p.instanceId === attackerRecord.instanceId)
            next.players[defendingPlayer].life -= amount
            fire('COMBAT_DAMAGE_DEALT', {
              sourceInstanceId: attackerRecord.instanceId,
              targetPlayer: defendingPlayer,
              amount,
            })
            console.log(`[combat] trample: ${amount} → ${defendingPlayer}`)
            lifeTotalDamageDealt += amount
          } else {
            const targetIdx = next.battlefield.findIndex(p => p.instanceId === instanceId)
            if (targetIdx !== -1) {
              next.battlefield[targetIdx].damage += amount
              fire('COMBAT_DAMAGE_DEALT', {
                sourceInstanceId: attackerRecord.instanceId,
                targetInstanceId: instanceId,
                amount,
              })
              console.log(`[combat] trample: ${amount} → blocker ${instanceId}`)
              lifeTotalDamageDealt += amount
            }
          }
        }
      } else {
        // Distribute attacker's damage across blockers in order.
        // Rule: must assign at least lethal to each blocker before moving to the next.
        // The last blocker in the list receives all remaining damage.
        let remaining = attackerPower
        for (let bi = 0; bi < orderedBlockers.length; bi++) {
          if (remaining <= 0) break
          const blocker = orderedBlockers[bi]
          const blockerIdx = next.battlefield.findIndex(p => p.instanceId === blocker.instanceId)
          if (blockerIdx === -1) continue

          const isLastBlocker = bi === orderedBlockers.length - 1
          let assigned
          if (isLastBlocker) {
            assigned = remaining  // all remaining damage to the last blocker
          } else {
            const blockerToughness = getEffectiveToughness(next, blocker)
            const lethal = Math.max(1, blockerToughness - blocker.damage)
            assigned = Math.min(remaining, lethal)
          }

          next.battlefield[blockerIdx].damage += assigned
          remaining -= assigned
          fire('COMBAT_DAMAGE_DEALT', {
            sourceInstanceId: attackerRecord.instanceId,
            targetInstanceId: blocker.instanceId,
            amount: assigned,
          })
          console.log(`[combat] ${assigned} damage → blocker ${blocker.instanceId}`)
          lifeTotalDamageDealt += assigned
        }
      }

      // Lifelink: gain life equal to total damage dealt.
      if (attackerHasLifelink && lifeTotalDamageDealt > 0) {
        next.players[activePlayer].life += lifeTotalDamageDealt
        fire('LIFE_GAINED', { player: activePlayer, amount: lifeTotalDamageDealt })
        console.log(`[combat] lifelink: ${activePlayer} gains ${lifeTotalDamageDealt}`)
      }

      // Record damage dealt for bite reward tracking.
      next.combat.damageDealtThisCombat.push({
        sourceInstanceId: attackerRecord.instanceId,
        targetType: 'blockers',
        blockerInstanceIds: orderedBlockers.map(b => b.instanceId),
      })
    } else if (!attackerRecord.isBlocked) {
      // Unblocked: all damage to defending player.
      next.players[defendingPlayer].life -= attackerPower
      fire('COMBAT_DAMAGE_DEALT', {
        sourceInstanceId: attackerRecord.instanceId,
        targetPlayer: defendingPlayer,
        amount: attackerPower,
      })
      console.log(`[combat] ${attackerPower} unblocked damage → ${defendingPlayer}`)

      if (attackerHasLifelink) {
        next.players[activePlayer].life += attackerPower
        fire('LIFE_GAINED', { player: activePlayer, amount: attackerPower })
        console.log(`[combat] lifelink: ${activePlayer} gains ${attackerPower}`)
      }

      next.combat.damageDealtThisCombat.push({
        sourceInstanceId: attackerRecord.instanceId,
        targetType: 'player',
        targetPlayer: defendingPlayer,
        amount: attackerPower,
      })
    }
  }

  // Blockers deal damage back to their attacker.
  for (const { blockerInstanceId, attackerInstanceId } of (next.combat.blockers ?? [])) {
    const blocker = next.battlefield.find(p => p.instanceId === blockerInstanceId)
    const attacker = next.battlefield.find(p => p.instanceId === attackerInstanceId)
    if (!blocker || !attacker) continue

    const hasFirstStrikeBlocker = hasKeyword(blocker, 'first strike')
    const hasDoubleStrikeBlocker = hasKeyword(blocker, 'double strike')
    const dealsInFirstPassBlocker = hasFirstStrikeBlocker || hasDoubleStrikeBlocker
    const dealsInSecondPassBlocker = !hasFirstStrikeBlocker || hasDoubleStrikeBlocker

    if (firstStrike && !dealsInFirstPassBlocker) continue
    if (!firstStrike && !dealsInSecondPassBlocker) continue

    const blockerPower = getEffectivePower(next, blocker)
    if (blockerPower <= 0) continue

    const attackerIdx = next.battlefield.findIndex(p => p.instanceId === attackerInstanceId)
    if (attackerIdx === -1) continue

    next.battlefield[attackerIdx].damage += blockerPower

    fire('COMBAT_DAMAGE_DEALT', {
      sourceInstanceId: blockerInstanceId,
      targetInstanceId: attackerInstanceId,
      amount: blockerPower,
    })
    console.log(`[combat] blocker deals ${blockerPower} → attacker ${attackerInstanceId}`)

    const blockerHasLifelink = hasKeyword(blocker, 'lifelink')
    if (blockerHasLifelink && blockerPower > 0) {
      const blockerController = blocker.controller
      next.players[blockerController].life += blockerPower
      fire('LIFE_GAINED', { player: blockerController, amount: blockerPower })
    }
  }

  return next
}

// resolveSlumberChoice(state, instanceId, choice) → GameState
// choice: "slumber" | "skip"
// If "slumber": creature's power → 0, toughness += original power.
export function resolveSlumberChoice(state, instanceId, choice) {
  if (choice !== 'slumber') return state

  const permanent = state.battlefield.find(p => p.instanceId === instanceId)
  if (!permanent) {
    throw new Error(`[combat] resolveSlumberChoice: ${instanceId} not on battlefield`)
  }

  const currentPower = getEffectivePower(state, permanent)

  // Power becomes 0: modifier = -currentPower.
  // Toughness increases by currentPower.
  let next = executeEffect(state, {
    type: 'MODIFY_STATS',
    target: { type: 'permanent', instanceId },
    powerMod: -currentPower,
    toughnessMod: currentPower,
    expires: 'end_of_combat',
  }, { controller: permanent.controller, sourceInstanceId: instanceId })

  // Set the slumbered flag.
  const idx = next.battlefield.findIndex(p => p.instanceId === instanceId)
  if (idx !== -1) {
    next = structuredClone(next)
    next.version++
    next.battlefield[idx].flags.slumbered = true
  }

  console.log(`[combat] slumber: ${permanent.cardId} (${instanceId}) became 0/${getEffectiveToughness(state, permanent) + currentPower}`)
  return next
}

// resolveBiteChoice(state, instanceId, choice) → GameState
// choice: "bite" | "skip"
// If "bite": creature's toughness decreases by (toughness-1), power increases by same.
export function resolveBiteChoice(state, instanceId, choice) {
  if (choice !== 'bite') return state

  const permanent = state.battlefield.find(p => p.instanceId === instanceId)
  if (!permanent) {
    throw new Error(`[combat] resolveBiteChoice: ${instanceId} not on battlefield`)
  }

  const currentToughness = getEffectiveToughness(state, permanent)
  const biteAmount = Math.max(0, currentToughness - 1)

  let next = executeEffect(state, {
    type: 'MODIFY_STATS',
    target: { type: 'permanent', instanceId },
    powerMod: biteAmount,
    toughnessMod: -biteAmount,
    expires: 'end_of_combat',
  }, { controller: permanent.controller, sourceInstanceId: instanceId })

  // Set the bit flag.
  const idx = next.battlefield.findIndex(p => p.instanceId === instanceId)
  if (idx !== -1) {
    next = structuredClone(next)
    next.version++
    next.battlefield[idx].flags.bit = true
  }

  console.log(`[combat] bite: ${permanent.cardId} (${instanceId}) gained +${biteAmount}/-${biteAmount}`)
  return next
}

// endCombat(state) → GameState
// Fires slumber/bite rewards, resets combat flags, fires COMBAT_ENDED.
export function endCombat(state) {
  let next = structuredClone(state)
  next.version++

  // Reset slumbered and bit flags on all permanents.
  // Also clear combat-scoped end-of-combat modifiers (already handled at CLEANUP
  // for end_of_turn, but end_of_combat modifiers are removed here).
  for (let i = 0; i < next.battlefield.length; i++) {
    next.battlefield[i].flags.slumbered = false
    next.battlefield[i].flags.bit = false
    next.battlefield[i].modifiers = next.battlefield[i].modifiers.filter(
      m => m.expires !== 'end_of_combat'
    )
  }

  fire('COMBAT_ENDED', {})
  console.log(`[combat] COMBAT_ENDED`)
  return next
}
