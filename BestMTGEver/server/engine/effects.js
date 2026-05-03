import crypto from 'crypto'
import { fire } from './events.js'
import { getCard } from './cardLoader.js'

// Try to get a card definition without throwing — returns null for unknown ids.
// Used when a dummy/missing cardId should not crash the engine.
function tryGetCard(cardId) {
  try {
    return getCard(cardId)
  } catch {
    return null
  }
}

// Resolve "controller" / "opponent" relative references to a concrete PlayerSlot.
function resolvePlayer(playerRef, context) {
  if (playerRef === 'controller') {
    if (!context.controller) {
      throw new Error(`[effects] resolvePlayer: "controller" used but context.controller is not set`)
    }
    return context.controller
  }
  if (playerRef === 'opponent') {
    if (!context.controller) {
      throw new Error(`[effects] resolvePlayer: "opponent" used but context.controller is not set`)
    }
    return context.controller === 'p1' ? 'p2' : 'p1'
  }
  return playerRef  // already a concrete PlayerSlot: "p1" | "p2"
}

// Build a fresh Permanent object for a card entering the battlefield.
function makeNewPermanent(cardId, controller, owner) {
  return {
    instanceId: crypto.randomUUID(),
    cardId,
    controller,
    owner,
    tapped: false,
    faceDown: false,
    summoningSick: true,
    damage: 0,
    counters: {
      plusOnePlusOne: 0,
      minusOneMinusOne: 0,
      loyalty: 0,
      charge: 0,
      relentless: 0,
      year: 0,
      other: {},
    },
    attachments: [],
    modifiers: [],
    abilities: [],
    flags: {
      slumbered: false,
      bit: false,
      mustAttack: false,
      cantAttack: false,
      cantBlock: false,
      mustBeBlocked: false,
      phased: false,
      isToken: false,
    },
  }
}

// Map the string counter type used in effects to the field name in permanent.counters.
// Returns null for types stored in counters.other.
function getCounterKey(counterType) {
  if (counterType === '+1/+1')   return 'plusOnePlusOne'
  if (counterType === '-1/-1')   return 'minusOneMinusOne'
  if (counterType === 'loyalty') return 'loyalty'
  if (counterType === 'charge')  return 'charge'
  if (counterType === 'relentless') return 'relentless'
  if (counterType === 'year')    return 'year'
  return null  // falls into counters.other
}

// Remove a permanent from battlefield and move its cardId to owner's graveyard.
// Mutates next (already a structuredClone).
function movePermanentToGraveyard(next, permanent) {
  next.battlefield = next.battlefield.filter(p => p.instanceId !== permanent.instanceId)
  next.players[permanent.owner].graveyard.unshift(permanent.cardId)
}

// Compute effective power or toughness for a permanent, accounting for counters.
function effectivePower(permanent, card) {
  const base = card?.power ?? 0
  return Math.max(0, base + permanent.counters.plusOnePlusOne - permanent.counters.minusOneMinusOne)
}

function effectiveToughness(permanent, card) {
  const base = card?.toughness ?? 0
  return Math.max(0, base + permanent.counters.plusOnePlusOne - permanent.counters.minusOneMinusOne)
}

// executeEffect(state, effect, context?) → GameState
//
// context is optional. Provide it when effects use relative player references:
//   context.controller   — PlayerSlot of the effect's controller
//   context.xValue       — chosen value of X (for X spells)
//   context.sourceInstanceId — instanceId of the source permanent (for sourcePower amounts)
//
// NEVER mutates state. Returns a new state object via structuredClone.
// Does NOT call checkSBAs — that is the caller's responsibility.

export function executeEffect(state, effect, context = {}) {
  const next = structuredClone(state)
  next.version++

  switch (effect.type) {

    // ─── Damage & life ────────────────────────────────────────────────────────

    case 'DEAL_DAMAGE': {
      let amount = effect.amount
      if (amount === 'xValue') {
        amount = context.xValue ?? 0
      } else if (amount === 'sourcePower') {
        const src = state.battlefield.find(p => p.instanceId === effect.source)
        const srcCard = src ? tryGetCard(src.cardId) : null
        amount = src ? effectivePower(src, srcCard) : 0
      } else if (amount === 'sourceToughness') {
        const src = state.battlefield.find(p => p.instanceId === effect.source)
        const srcCard = src ? tryGetCard(src.cardId) : null
        amount = src ? effectiveToughness(src, srcCard) : 0
      }

      if (amount <= 0) break

      if (effect.target.type === 'player') {
        const slot = effect.target.player
        next.players[slot].life -= amount
        fire('DAMAGE_DEALT', { sourceCardId: effect.source, targetPlayer: slot, amount })
        fire('LIFE_LOST', { player: slot, amount })
        console.log(`[effects] DEAL_DAMAGE ${amount} → player ${slot}`)
      } else if (effect.target.type === 'permanent') {
        const instanceId = effect.target.instanceId
        const idx = next.battlefield.findIndex(p => p.instanceId === instanceId)
        if (idx === -1) {
          console.log(`[effects] DEAL_DAMAGE: target ${instanceId} not on battlefield — fizzled`)
          break
        }
        next.battlefield[idx].damage += amount
        fire('DAMAGE_DEALT', { sourceCardId: effect.source, targetInstanceId: instanceId, amount })
        console.log(`[effects] DEAL_DAMAGE ${amount} → permanent ${instanceId}`)
      }
      break
    }

    case 'GAIN_LIFE': {
      let amount = effect.amount
      if (amount === 'creaturesDeadThisTurn') amount = state.turnState.creaturesDeadThisTurn
      else if (amount === 'dogsControlled') {
        const ctrl = resolvePlayer('controller', context)
        amount = state.battlefield.filter(p => {
          if (p.controller !== ctrl) return false
          const card = tryGetCard(p.cardId)
          return card?.subtypes?.includes('Dog')
        }).length
      }

      if (amount <= 0) break

      if (effect.player === 'each') {
        for (const slot of ['p1', 'p2']) {
          next.players[slot].life += amount
          fire('LIFE_GAINED', { player: slot, amount })
        }
        console.log(`[effects] GAIN_LIFE ${amount} each`)
      } else {
        const slot = resolvePlayer(effect.player, context)
        next.players[slot].life += amount
        fire('LIFE_GAINED', { player: slot, amount })
        console.log(`[effects] GAIN_LIFE ${amount} → ${slot}`)
      }
      break
    }

    case 'LOSE_LIFE': {
      const amount = effect.amount
      const slot = resolvePlayer(effect.player, context)
      next.players[slot].life -= amount
      fire('LIFE_LOST', { player: slot, amount })
      console.log(`[effects] LOSE_LIFE ${amount} → ${slot}`)
      break
    }

    // ─── Cards & zones ────────────────────────────────────────────────────────

    case 'DRAW_CARDS': {
      const slots = effect.player === 'each' ? ['p1', 'p2'] : [resolvePlayer(effect.player, context)]
      for (const slot of slots) {
        let amount = effect.amount
        if (amount === 'xValue') amount = context.xValue ?? 0
        else if (amount === 'halfLibrary') amount = Math.ceil(next.players[slot].library.length / 2)

        for (let i = 0; i < amount; i++) {
          if (next.players[slot].library.length === 0) {
            console.log(`[effects] DRAW_CARDS: ${slot} has empty library — draw skipped (SBA will handle)`)
            break
          }
          const cardId = next.players[slot].library.shift()
          next.players[slot].hand.push(cardId)
          next.players[slot].hasDrawnThisTurn = true
          next.turnState.cardsDrawnThisTurn[slot]++
          fire('CARD_DRAWN', { player: slot, cardId })
          console.log(`[effects] DRAW_CARDS: ${slot} drew ${cardId}`)
        }
      }
      break
    }

    case 'DISCARD_CARDS': {
      const slots = effect.player === 'each' ? ['p1', 'p2'] : [resolvePlayer(effect.player, context)]
      for (const slot of slots) {
        const hand = next.players[slot].hand
        const count = effect.amount === 'all' ? hand.length : Math.min(effect.amount, hand.length)
        let discarded = []

        if (effect.mode === 'random') {
          // Random discard: shuffle-based selection
          const shuffled = [...hand].sort(() => Math.random() - 0.5)
          discarded = shuffled.slice(0, count)
          next.players[slot].hand = hand.filter(c => !discarded.includes(c))
        } else {
          // "choose" or "controller_chooses": discard from end of hand (engine will
          // prompt for choice via socket; for deterministic resolution, take last N)
          discarded = hand.splice(hand.length - count, count)
        }

        for (const cardId of discarded) {
          next.players[slot].graveyard.unshift(cardId)
          fire('CARD_DISCARDED', { player: slot, cardId })
          console.log(`[effects] DISCARD_CARDS: ${slot} discarded ${cardId}`)
        }
      }
      break
    }

    case 'MILL_CARDS': {
      const slots = effect.player === 'each' ? ['p1', 'p2'] : [effect.player]
      for (const slot of slots) {
        const count = Math.min(effect.amount, next.players[slot].library.length)
        for (let i = 0; i < count; i++) {
          const cardId = next.players[slot].library.shift()
          next.players[slot].graveyard.unshift(cardId)
          fire('CARD_MILLED', { player: slot, cardId })
          console.log(`[effects] MILL_CARDS: ${slot} milled ${cardId}`)
        }
      }
      break
    }

    // ─── Permanents ───────────────────────────────────────────────────────────

    case 'CREATE_TOKEN': {
      const tokenDef = tryGetCard(effect.tokenId)
      if (!tokenDef) {
        throw new Error(`[effects] CREATE_TOKEN: token definition not found: ${effect.tokenId}`)
      }
      const controller = resolvePlayer(effect.controller, context)
      for (let i = 0; i < effect.count; i++) {
        const permanent = makeNewPermanent(effect.tokenId, controller, controller)
        permanent.flags.isToken = true
        // Copy static keywords from token definition into abilities list
        if (tokenDef.keywords && tokenDef.keywords.length > 0) {
          permanent.abilities = [...tokenDef.keywords]
        }
        next.battlefield.push(permanent)
        fire('PERMANENT_ENTERED', {
          instanceId: permanent.instanceId,
          cardId: effect.tokenId,
          controller,
          fromZone: 'stack',
        })
        console.log(`[effects] CREATE_TOKEN: ${effect.tokenId} for ${controller} (${permanent.instanceId})`)
      }
      break
    }

    case 'ADD_COUNTERS': {
      const instanceId = effect.target.instanceId
      const idx = next.battlefield.findIndex(p => p.instanceId === instanceId)
      if (idx === -1) {
        console.log(`[effects] ADD_COUNTERS: permanent ${instanceId} not on battlefield — fizzled`)
        break
      }
      const key = getCounterKey(effect.counterType)
      if (key) {
        next.battlefield[idx].counters[key] += effect.amount
      } else {
        next.battlefield[idx].counters.other[effect.counterType] =
          (next.battlefield[idx].counters.other[effect.counterType] ?? 0) + effect.amount
      }
      fire('COUNTER_ADDED', { instanceId, counterType: effect.counterType, amount: effect.amount })
      console.log(`[effects] ADD_COUNTERS: +${effect.amount} ${effect.counterType} on ${instanceId}`)
      break
    }

    case 'REMOVE_COUNTERS': {
      const instanceId = effect.target.instanceId
      const idx = next.battlefield.findIndex(p => p.instanceId === instanceId)
      if (idx === -1) {
        console.log(`[effects] REMOVE_COUNTERS: permanent ${instanceId} not on battlefield — fizzled`)
        break
      }
      const key = getCounterKey(effect.counterType)
      if (key) {
        next.battlefield[idx].counters[key] = Math.max(0, next.battlefield[idx].counters[key] - effect.amount)
      } else {
        const cur = next.battlefield[idx].counters.other[effect.counterType] ?? 0
        next.battlefield[idx].counters.other[effect.counterType] = Math.max(0, cur - effect.amount)
      }
      fire('COUNTER_REMOVED', { instanceId, counterType: effect.counterType, amount: effect.amount })
      console.log(`[effects] REMOVE_COUNTERS: -${effect.amount} ${effect.counterType} on ${instanceId}`)
      break
    }

    case 'DESTROY_PERMANENT': {
      const instanceId = effect.target.instanceId
      const permanent = next.battlefield.find(p => p.instanceId === instanceId)
      if (!permanent) {
        console.log(`[effects] DESTROY_PERMANENT: ${instanceId} not found — fizzled`)
        break
      }
      const card = tryGetCard(permanent.cardId)
      const isCreature = card?.type === 'Creature'

      movePermanentToGraveyard(next, permanent)
      fire('PERMANENT_DESTROYED', { instanceId, cardId: permanent.cardId })
      fire('PERMANENT_LEFT', {
        instanceId,
        cardId: permanent.cardId,
        controller: permanent.controller,
        toZone: 'graveyard',
      })
      if (isCreature) {
        next.turnState.creaturesDeadThisTurn++
        next.turnState.creaturesThatDiedThisTurn.push(permanent.cardId)
        fire('CREATURE_DIED', {
          instanceId,
          cardId: permanent.cardId,
          controller: permanent.controller,
          power: effectivePower(permanent, card),
          toughness: effectiveToughness(permanent, card),
        })
        console.log(`[effects] DESTROY_PERMANENT: creature ${permanent.cardId} (${instanceId}) → graveyard`)
      } else {
        console.log(`[effects] DESTROY_PERMANENT: ${permanent.cardId} (${instanceId}) → graveyard`)
      }
      break
    }

    case 'EXILE_PERMANENT': {
      const instanceId = effect.target.instanceId
      const permanent = next.battlefield.find(p => p.instanceId === instanceId)
      if (!permanent) {
        console.log(`[effects] EXILE_PERMANENT: ${instanceId} not found — fizzled`)
        break
      }
      next.battlefield = next.battlefield.filter(p => p.instanceId !== instanceId)
      const exiledCard = { cardId: permanent.cardId }
      if (effect.castableFrom) exiledCard.castableFrom = true
      if (effect.additionalCost) exiledCard.additionalCost = effect.additionalCost
      next.players[permanent.owner].exile.push(exiledCard)
      fire('PERMANENT_LEFT', {
        instanceId,
        cardId: permanent.cardId,
        controller: permanent.controller,
        toZone: 'exile',
      })
      fire('CARD_EXILED', { instanceId, cardId: permanent.cardId, fromZone: 'battlefield' })
      console.log(`[effects] EXILE_PERMANENT: ${permanent.cardId} (${instanceId}) → exile`)
      break
    }

    case 'EXILE_FROM_ZONE': {
      const slot = effect.player
      const zoneArr = next.players[slot][effect.zone]
      const count = effect.count === 'all' ? zoneArr.length : Math.min(effect.count, zoneArr.length)
      const exiled = zoneArr.splice(0, count)
      for (const entry of exiled) {
        const cardId = typeof entry === 'string' ? entry : entry.cardId
        next.players[slot].exile.push({ cardId })
        fire('CARD_EXILED', { cardId, fromZone: effect.zone })
        console.log(`[effects] EXILE_FROM_ZONE: ${cardId} from ${slot}.${effect.zone}`)
      }
      break
    }

    case 'RETURN_TO_HAND': {
      if (effect.target.type === 'permanent') {
        const instanceId = effect.target.instanceId
        const permanent = next.battlefield.find(p => p.instanceId === instanceId)
        if (!permanent) {
          console.log(`[effects] RETURN_TO_HAND: ${instanceId} not on battlefield — fizzled`)
          break
        }
        next.battlefield = next.battlefield.filter(p => p.instanceId !== instanceId)
        next.players[permanent.owner].hand.push(permanent.cardId)
        fire('PERMANENT_LEFT', {
          instanceId,
          cardId: permanent.cardId,
          controller: permanent.controller,
          toZone: 'hand',
        })
        fire('CARD_RETURNED', { cardId: permanent.cardId, toZone: 'hand' })
        console.log(`[effects] RETURN_TO_HAND: ${permanent.cardId} → ${permanent.owner}'s hand`)
      } else if (effect.target.type === 'card_in_zone') {
        const slot = effect.target.player
        const zone = effect.target.zone
        const cardId = effect.target.cardId
        const zoneArr = next.players[slot][zone]
        const idx = zoneArr.findIndex(c => (typeof c === 'string' ? c : c.cardId) === cardId)
        if (idx === -1) {
          console.log(`[effects] RETURN_TO_HAND: ${cardId} not in ${slot}.${zone} — fizzled`)
          break
        }
        zoneArr.splice(idx, 1)
        next.players[slot].hand.push(cardId)
        fire('CARD_RETURNED', { cardId, toZone: 'hand' })
        console.log(`[effects] RETURN_TO_HAND: ${cardId} from ${slot}.${zone} → hand`)
      }
      break
    }

    case 'RETURN_TO_BATTLEFIELD': {
      const controller = resolvePlayer(effect.controller, context)
      const cardId = effect.cardId
      if (!cardId) {
        // Filter-based selection requires a pending prompt — not implemented in engine core
        console.log('[effects] RETURN_TO_BATTLEFIELD: filter-based selection not yet implemented')
        break
      }
      // Remove from source zone (search owner's zone — owner is the controller by default)
      const fromZoneArr = next.players[controller][effect.fromZone]
      const idx = fromZoneArr.findIndex(c => (typeof c === 'string' ? c : c.cardId) === cardId)
      if (idx !== -1) fromZoneArr.splice(idx, 1)

      const permanent = makeNewPermanent(cardId, controller, controller)
      if (effect.tapped) permanent.tapped = true
      if (effect.withCounters) {
        for (const [type, amount] of Object.entries(effect.withCounters)) {
          const key = getCounterKey(type)
          if (key) permanent.counters[key] = amount
          else permanent.counters.other[type] = amount
        }
      }
      next.battlefield.push(permanent)
      fire('PERMANENT_ENTERED', {
        instanceId: permanent.instanceId,
        cardId,
        controller,
        fromZone: effect.fromZone,
      })
      console.log(`[effects] RETURN_TO_BATTLEFIELD: ${cardId} → battlefield for ${controller}`)
      break
    }

    case 'TAP_PERMANENT': {
      const instanceId = effect.target.instanceId
      const idx = next.battlefield.findIndex(p => p.instanceId === instanceId)
      if (idx === -1) {
        console.log(`[effects] TAP_PERMANENT: ${instanceId} not found — fizzled`)
        break
      }
      next.battlefield[idx].tapped = true
      fire('PERMANENT_TAPPED', { instanceId })
      console.log(`[effects] TAP_PERMANENT: ${instanceId}`)
      break
    }

    case 'UNTAP_PERMANENT': {
      const instanceId = effect.target.instanceId
      const idx = next.battlefield.findIndex(p => p.instanceId === instanceId)
      if (idx === -1) {
        console.log(`[effects] UNTAP_PERMANENT: ${instanceId} not found — fizzled`)
        break
      }
      next.battlefield[idx].tapped = false
      fire('PERMANENT_UNTAPPED', { instanceId })
      console.log(`[effects] UNTAP_PERMANENT: ${instanceId}`)
      break
    }

    case 'GAIN_CONTROL': {
      const instanceId = effect.target.instanceId
      const idx = next.battlefield.findIndex(p => p.instanceId === instanceId)
      if (idx === -1) {
        console.log(`[effects] GAIN_CONTROL: ${instanceId} not found — fizzled`)
        break
      }
      const newController = resolvePlayer('controller', context)
      next.battlefield[idx].controller = newController
      if (effect.becomesSubtype) {
        next.battlefield[idx].modifiers.push({
          type: 'keyword_grant',
          keyword: `subtype:${effect.becomesSubtype}`,
          sourceId: context.sourceInstanceId ?? 'unknown',
          expires: effect.untilEndOfTurn ? 'end_of_turn' : 'permanent',
        })
      }
      console.log(`[effects] GAIN_CONTROL: ${instanceId} → ${newController}`)
      break
    }

    // ─── Stats & keywords ─────────────────────────────────────────────────────

    case 'MODIFY_STATS': {
      const instanceId = effect.target.instanceId
      const idx = next.battlefield.findIndex(p => p.instanceId === instanceId)
      if (idx === -1) {
        console.log(`[effects] MODIFY_STATS: ${instanceId} not found — fizzled`)
        break
      }
      const sourceId = context.sourceInstanceId ?? 'unknown'
      if (effect.powerMod !== undefined && effect.powerMod !== null) {
        const value = typeof effect.powerMod === 'number' ? effect.powerMod : 0
        next.battlefield[idx].modifiers.push({ type: 'power', value, sourceId, expires: effect.expires })
      }
      if (effect.toughnessMod !== undefined && effect.toughnessMod !== null) {
        const value = typeof effect.toughnessMod === 'number' ? effect.toughnessMod : 0
        next.battlefield[idx].modifiers.push({ type: 'toughness', value, sourceId, expires: effect.expires })
      }
      console.log(`[effects] MODIFY_STATS on ${instanceId}: p=${effect.powerMod} t=${effect.toughnessMod}`)
      break
    }

    case 'GAIN_KEYWORD': {
      const keyword = effect.keyword
      const sourceId = context.sourceInstanceId ?? 'unknown'

      let targets = []
      if (typeof effect.target === 'string') {
        // "all_controlled_dogs" | "all_controlled_creatures"
        const ctrl = context.controller
        targets = next.battlefield.filter(p => {
          if (p.controller !== ctrl) return false
          const card = tryGetCard(p.cardId)
          if (effect.target === 'all_controlled_dogs')      return card?.subtypes?.includes('Dog')
          if (effect.target === 'all_controlled_creatures') return card?.type === 'Creature'
          return false
        })
      } else {
        const perm = next.battlefield.find(p => p.instanceId === effect.target.instanceId)
        if (perm) targets = [perm]
      }

      for (const perm of targets) {
        perm.modifiers.push({ type: 'keyword_grant', keyword, sourceId, expires: effect.expires })
        if (!perm.abilities.includes(keyword)) perm.abilities.push(keyword)
        console.log(`[effects] GAIN_KEYWORD: "${keyword}" → ${perm.instanceId}`)
      }
      break
    }

    case 'REMOVE_KEYWORD': {
      const instanceId = effect.target.instanceId
      const idx = next.battlefield.findIndex(p => p.instanceId === instanceId)
      if (idx === -1) break
      next.battlefield[idx].modifiers = next.battlefield[idx].modifiers.filter(
        m => !(m.type === 'keyword_grant' && m.keyword === effect.keyword)
      )
      next.battlefield[idx].abilities = next.battlefield[idx].abilities.filter(k => k !== effect.keyword)
      console.log(`[effects] REMOVE_KEYWORD: "${effect.keyword}" from ${instanceId}`)
      break
    }

    case 'PREVENT_DAMAGE': {
      const instanceId = effect.target.instanceId
      const idx = next.battlefield.findIndex(p => p.instanceId === instanceId)
      if (idx !== -1) {
        next.battlefield[idx].modifiers.push({
          type: 'prevent_damage',
          value: effect.amount,
          sourceId: context.sourceInstanceId ?? 'unknown',
          expires: 'end_of_turn',
        })
        console.log(`[effects] PREVENT_DAMAGE: ${effect.amount} prevention on ${instanceId}`)
      }
      break
    }

    // ─── Library ──────────────────────────────────────────────────────────────

    case 'SEARCH_LIBRARY': {
      // Actual card selection is driven by ACTION_SEARCH_CHOICE from the client.
      // This effect fires the event so the server can attach a pending prompt.
      fire('LIBRARY_SEARCHED', { player: effect.player })
      console.log(`[effects] SEARCH_LIBRARY: ${effect.player} searches (${JSON.stringify(effect.filter)})`)
      break
    }

    case 'SHUFFLE_LIBRARY': {
      const slot = effect.player
      const lib = next.players[slot].library
      for (let i = lib.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[lib[i], lib[j]] = [lib[j], lib[i]]
      }
      fire('LIBRARY_SHUFFLED', { player: slot })
      console.log(`[effects] SHUFFLE_LIBRARY: ${slot}`)
      break
    }

    case 'PUT_ON_TOP_OF_LIBRARY': {
      const slot = effect.player
      const fromArr = next.players[slot][effect.fromZone]
      const idx = fromArr.findIndex(c => (typeof c === 'string' ? c : c.cardId) === effect.cardId)
      if (idx !== -1) {
        fromArr.splice(idx, 1)
        next.players[slot].library.unshift(effect.cardId)
        fire('CARD_RETURNED', { cardId: effect.cardId, toZone: 'library' })
        console.log(`[effects] PUT_ON_TOP_OF_LIBRARY: ${effect.cardId} → top of ${slot}'s library`)
      }
      break
    }

    // ─── Hidden information ───────────────────────────────────────────────────

    case 'LOOK_AT_HAND': {
      // No state change — the server reveals hidden hand data to the viewing player
      // via a personalized state update. The effect signals that look occurred.
      console.log(`[effects] LOOK_AT_HAND: ${effect.viewingPlayer} looks at ${effect.targetPlayer}'s hand`)
      break
    }

    case 'LOOK_AT_LIBRARY_TOP': {
      // No state change — server will include top N cards in personalized state for viewer.
      console.log(`[effects] LOOK_AT_LIBRARY_TOP: ${effect.player} looks at top ${effect.count} cards`)
      break
    }

    // ─── Modal choices ────────────────────────────────────────────────────────

    case 'CHOOSE_MODAL': {
      // Creates a pending choice. Resolution happens when server receives ACTION_CHOOSE_MODAL.
      // The server attaches pendingPrompt after calling this effect.
      console.log(`[effects] CHOOSE_MODAL: ${effect.controller} chooses from ${effect.options.length} options`)
      break
    }

    // ─── Combat helpers ───────────────────────────────────────────────────────

    case 'FIGHT': {
      const srcPerm = next.battlefield.find(p => p.instanceId === effect.source.instanceId)
      const tgtPerm = next.battlefield.find(p => p.instanceId === effect.target.instanceId)
      if (!srcPerm || !tgtPerm) {
        console.log('[effects] FIGHT: one or both permanents not found — fizzled')
        break
      }
      const srcCard = tryGetCard(srcPerm.cardId)
      const tgtCard = tryGetCard(tgtPerm.cardId)
      const srcPower = effectivePower(srcPerm, srcCard)
      const tgtPower = effectivePower(tgtPerm, tgtCard)

      const sIdx = next.battlefield.findIndex(p => p.instanceId === srcPerm.instanceId)
      const tIdx = next.battlefield.findIndex(p => p.instanceId === tgtPerm.instanceId)
      next.battlefield[sIdx].damage += tgtPower
      next.battlefield[tIdx].damage += srcPower

      fire('DAMAGE_DEALT', { sourceCardId: srcPerm.cardId, targetInstanceId: tgtPerm.instanceId, amount: srcPower })
      fire('DAMAGE_DEALT', { sourceCardId: tgtPerm.cardId, targetInstanceId: srcPerm.instanceId, amount: tgtPower })
      console.log(`[effects] FIGHT: ${srcPerm.instanceId}(${srcPower}) vs ${tgtPerm.instanceId}(${tgtPower})`)
      break
    }

    // ─── Flags & modifiers ────────────────────────────────────────────────────

    case 'ADDITIONAL_LAND_PLAY': {
      next.players[effect.player].maxLandsPerTurn += effect.count
      console.log(`[effects] ADDITIONAL_LAND_PLAY: ${effect.player} +${effect.count} land(s)/turn`)
      break
    }

    case 'PRODUCE_MANA': {
      const slot = resolvePlayer(effect.player, context)
      const mana = effect.mana ?? {}
      for (const [color, amount] of Object.entries(mana)) {
        if (next.players[slot].manaPool[color] !== undefined) {
          next.players[slot].manaPool[color] += amount
        }
      }
      fire('MANA_PRODUCED', { player: slot, mana })
      console.log(`[effects] PRODUCE_MANA: ${JSON.stringify(mana)} → ${slot}`)
      break
    }

    case 'SET_FLAG': {
      const idx = next.battlefield.findIndex(p => p.instanceId === effect.instanceId)
      if (idx === -1) {
        console.log(`[effects] SET_FLAG: permanent ${effect.instanceId} not found`)
        break
      }
      next.battlefield[idx].flags[effect.flag] = effect.value
      console.log(`[effects] SET_FLAG: ${effect.flag}=${effect.value} on ${effect.instanceId}`)
      break
    }

    case 'ADD_MODIFIER': {
      const idx = next.battlefield.findIndex(p => p.instanceId === effect.instanceId)
      if (idx === -1) {
        console.log(`[effects] ADD_MODIFIER: permanent ${effect.instanceId} not found`)
        break
      }
      next.battlefield[idx].modifiers.push({ ...effect.modifier })
      console.log(`[effects] ADD_MODIFIER: ${effect.modifier.type} on ${effect.instanceId}`)
      break
    }

    case 'REMOVE_MODIFIER': {
      const idx = next.battlefield.findIndex(p => p.instanceId === effect.instanceId)
      if (idx === -1) break
      next.battlefield[idx].modifiers = next.battlefield[idx].modifiers.filter(
        m => m.sourceId !== effect.sourceId
      )
      console.log(`[effects] REMOVE_MODIFIER: source=${effect.sourceId} from ${effect.instanceId}`)
      break
    }

    case 'MOVE_TO_GRAVEYARD': {
      if (effect.target.type === 'permanent') {
        const instanceId = effect.target.instanceId
        const permanent = next.battlefield.find(p => p.instanceId === instanceId)
        if (!permanent) break
        movePermanentToGraveyard(next, permanent)
        fire('PERMANENT_LEFT', {
          instanceId,
          cardId: permanent.cardId,
          controller: permanent.controller,
          toZone: 'graveyard',
        })
        console.log(`[effects] MOVE_TO_GRAVEYARD: ${permanent.cardId} (${instanceId})`)
      } else if (effect.target.type === 'card_in_zone') {
        const slot = effect.target.player
        const zone = effect.fromZone ?? 'hand'
        const zoneArr = next.players[slot][zone]
        const idx = zoneArr.findIndex(c => (typeof c === 'string' ? c : c.cardId) === effect.target.cardId)
        if (idx !== -1) {
          const removed = zoneArr.splice(idx, 1)[0]
          const cardId = typeof removed === 'string' ? removed : removed.cardId
          next.players[slot].graveyard.unshift(cardId)
          fire('CARD_DISCARDED', { player: slot, cardId })
          console.log(`[effects] MOVE_TO_GRAVEYARD: ${cardId} from ${slot}.${zone}`)
        }
      }
      break
    }

    default: {
      throw new Error(`[effects] executeEffect: unknown effect type: "${effect.type}"`)
    }
  }

  return next
}
