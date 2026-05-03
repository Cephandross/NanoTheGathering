import crypto from 'crypto'
import { makeGameState } from './engine/gameState.js'
import { getCard } from './engine/cardLoader.js'
import { passPriority } from './engine/priority.js'
import { castSpell, playLand, canCast } from './engine/casting.js'
import { declareAttackers, declareBlockers, assignCombatDamage, resolveSlumberChoice, resolveBiteChoice, endCombat } from './engine/combat.js'
import { checkSBAs } from './engine/sba.js'
import { drainTriggerQueue } from './engine/triggers.js'
import { drainQueue, fire } from './engine/events.js'
import { produceMana, payCost, handleXCost } from './engine/mana.js'
import { executeEffect } from './engine/effects.js'
import { pushStack } from './engine/stack.js'
import { hasKeyword } from './engine/keywords.js'
import { advancePhase } from './engine/phases.js'
import { buildAnimationHints } from './gameServer.buildAnimationHints.js'

// Room state — §29.1. Single room, never destroyed.
const room = {
  id: 'main',
  state: 'idle',
  p1Socket: null,
  p2Socket: null,
  p1DeckId: null,
  p2DeckId: null,
  p1DeckCards: null,   // string[] of 60 cardIds
  p2DeckCards: null,
  p1DeckFormat: null,  // "nano_only" | "nano_m21"
  p2DeckFormat: null,
  gameState: null,
  waitingFor: null,  // { type, slot, data } — pending prompt state
}

// Mulligan tracking — reset each game
let mulligan = {
  p1HandSize: 7,
  p1Kept: false,
  p2HandSize: 7,
  p2Kept: false,
}

// Reconnect timers — keyed by slot
let p1DisconnectTimer = null
let p2DisconnectTimer = null

// ── Helpers ────────────────────────────────────────────────────────────────────

// personalizeState per §19.1 — strips hidden information for the recipient.
function personalizeState(state, slot) {
  const opponent = slot === 'p1' ? 'p2' : 'p1'
  return {
    ...state,
    players: {
      ...state.players,
      [opponent]: {
        ...state.players[opponent],
        hand: { count: state.players[opponent].hand.length },
        library: { count: state.players[opponent].library.length },
      },
      [slot]: {
        ...state.players[slot],
        library: { count: state.players[slot].library.length },
      },
    },
  }
}

function emitGameStateUpdate(animations = []) {
  const state = room.gameState
  if (!state) return
  if (room.p1Socket) {
    room.p1Socket.emit('GAME_STATE_UPDATE', {
      state: personalizeState(state, 'p1'),
      animations,
    })
  }
  if (room.p2Socket) {
    room.p2Socket.emit('GAME_STATE_UPDATE', {
      state: personalizeState(state, 'p2'),
      animations,
    })
  }
}

function buildRoomStateMsg() {
  return {
    roomState: room.state,
    p1Connected: room.p1Socket !== null,
    p2Connected: room.p2Socket !== null,
    p1DeckSelected: room.p1DeckCards !== null,
    p2DeckSelected: room.p2DeckCards !== null,
  }
}

function emitRoomState(io) {
  io.to('main').emit('ROOM_STATE', buildRoomStateMsg())
}

function getSlotForSocket(socketId) {
  if (room.p1Socket?.id === socketId) return 'p1'
  if (room.p2Socket?.id === socketId) return 'p2'
  return null
}

// Fisher-Yates shuffle — modifies array in place
function shuffleArray(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
}

// Deck validation per §24. Returns { valid, reason }.
function validateDeck(deckCards, format) {
  if (deckCards.length !== 60) {
    return {
      valid: false,
      reason: `Deck must contain exactly 60 cards (${deckCards.length} found)`,
    }
  }

  // Count by card name (for 4-of rule). Basic lands are exempt.
  const nameCounts = {}
  for (const cardId of deckCards) {
    let card
    try {
      card = getCard(cardId)
    } catch {
      return { valid: false, reason: `Unknown card id: ${cardId}` }
    }

    if (!card.implemented) {
      return { valid: false, reason: `${card.name} is not yet implemented` }
    }

    if (format === 'nano_only' && card.set !== 'nano') {
      return { valid: false, reason: `${card.name} is not legal in this format` }
    }

    const isBasicLand = card.supertypes?.includes('Basic')
    if (!isBasicLand) {
      nameCounts[card.name] = (nameCounts[card.name] || 0) + 1
    }
  }

  for (const [name, count] of Object.entries(nameCounts)) {
    if (count > 4) {
      return {
        valid: false,
        reason: `Too many copies of ${name} (${count} found, max 4)`,
      }
    }
  }

  return { valid: true }
}

// Build initial game state with coin flip, shuffle, and opening hands.
function initializeGameState(p1DeckCards, p2DeckCards) {
  const firstPlayer = Math.random() < 0.5 ? 'p1' : 'p2'

  // makeGameState copies the arrays into library[]
  const state = makeGameState([...p1DeckCards], [...p2DeckCards])

  state.turn.activePlayer = firstPlayer
  state.priority = firstPlayer

  shuffleArray(state.players.p1.library)
  shuffleArray(state.players.p2.library)

  // Deal 7 cards to each player
  for (let i = 0; i < 7; i++) {
    state.players.p1.hand.push(state.players.p1.library.shift())
    state.players.p2.hand.push(state.players.p2.library.shift())
  }

  // Turn 1 skips UNTAP (§23.1 step 5)
  state.phase = 'BEGINNING'
  state.step = 'UPKEEP'

  console.log(`[gameServer] coin flip → ${firstPlayer} goes first`)
  return state
}

// Called when both players have kept their hands.
function startGame() {
  room.state = 'active'
  emitRoomState(_io)
  emitGameStateUpdate()
  console.log('[gameServer] Mulligan phase complete — game active')
}

// ── Post-action processing ────────────────────────────────────────────────────
// Captured when initGameServer runs — lets processAfterAction emit GAME_OVER.
let _io = null

// True if any combatant in the current combat has first or double strike.
function checkForFirstStrikers(state) {
  const attackerIds = new Set(state.combat.attackers.map(a => a.instanceId))
  const blockerIds = new Set(state.combat.blockers.map(b => b.blockerInstanceId))
  const combatantIds = new Set([...attackerIds, ...blockerIds])

  for (const permanent of state.battlefield) {
    if (!combatantIds.has(permanent.instanceId)) continue
    if (hasKeyword(permanent, 'first_strike') || hasKeyword(permanent, 'double_strike')) {
      return true
    }
  }
  return false
}

// Handle automatic step-entry actions: UNTAP auto-advance, combat damage auto-deal.
// Steps that require auto-actions: UNTAP (advance immediately), FIRST_STRIKE_DAMAGE,
// COMBAT_DAMAGE, END_OF_COMBAT.
// Uses a loop so UNTAP → UPKEEP and FIRST_STRIKE_DAMAGE-skip → COMBAT_DAMAGE work correctly.
function applyStepEntryActions(prevState) {
  let prevStep = prevState.step
  let prevPhase = prevState.phase

  for (let guard = 0; guard < 20; guard++) {
    const step = room.gameState.step
    const phase = room.gameState.phase

    if (step === prevStep && phase === prevPhase) return

    prevStep = step
    prevPhase = phase

    // Auto-advance steps that require no player input.
    // UNTAP, UPKEEP, DRAW: beginning phase — no player actions needed.
    // END_STEP, CLEANUP: ending phase — auto-discard and damage cleanup happen inside advancePhase.
    if (step === 'UNTAP' || step === 'UPKEEP' || step === 'DRAW' ||
        step === 'END_STEP' || step === 'CLEANUP') {
      room.gameState = advancePhase(room.gameState)
      continue
    }

    // Skip entire combat phase if the active player has no valid attackers.
    if (step === 'BEGINNING_OF_COMBAT') {
      if (!hasValidAttackers(room.gameState)) {
        console.log('[gameServer] No valid attackers — skipping combat phase')
        while (room.gameState.phase === 'COMBAT') {
          room.gameState = advancePhase(room.gameState)
        }
      } else {
        // Advance past BEGINNING_OF_COMBAT to DECLARE_ATTACKERS automatically.
        room.gameState = advancePhase(room.gameState)
      }
      continue
    }

    if (step === 'FIRST_STRIKE_DAMAGE') {
      if (!checkForFirstStrikers(room.gameState)) {
        room.gameState = advancePhase(room.gameState)
      } else {
        room.gameState = assignCombatDamage(room.gameState, true)
      }
      continue
    }

    if (step === 'COMBAT_DAMAGE') {
      room.gameState = assignCombatDamage(room.gameState, false)
      continue
    }

    if (step === 'END_OF_COMBAT') {
      room.gameState = endCombat(room.gameState)
      continue
    }

    break
  }
}

// Called after every successful engine action.
// 1. Applies step-entry auto-actions (UNTAP advance, combat damage).
// 2. Checks SBAs until stable.
// 3. Drains the event queue (dispatches events to trigger handlers).
// 4. Drains trigger queue onto the stack.
// 5. Builds animation hints and emits GAME_STATE_UPDATE.
// 6. Emits GAME_OVER if the game ended during processing.
function processAfterAction(prevState) {
  applyStepEntryActions(prevState)

  const allFiredEvents = []

  // SBA + event drain loop: keep going while new events fire.
  let changed = true
  while (changed) {
    changed = false
    room.gameState = checkSBAs(room.gameState)
    const firedEvents = drainQueue()
    allFiredEvents.push(...firedEvents)
    room.gameState = drainTriggerQueue(room.gameState)
    if (firedEvents.length > 0) changed = true
  }

  const animations = buildAnimationHints(allFiredEvents, prevState, room.gameState)
  emitGameStateUpdate(animations)

  if (room.gameState.gameOver?.winner) {
    room.state = 'finished'
    _io.to('main').emit('GAME_OVER', {
      winner: room.gameState.gameOver.winner,
      reason: room.gameState.gameOver.reason ?? 'life_total',
    })
    console.log(`[gameServer] game over — winner: ${room.gameState.gameOver.winner}`)
  }
}

// ── Auto-tap helpers ──────────────────────────────────────────────────────────

function tryGetCard(cardId) {
  try { return getCard(cardId) } catch { return null }
}

const LAND_COLOR_MAP = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' }

// Tap the minimum set of untapped lands needed to cover whatever mana cost
// isn't already in the player's pool. Called before castSpell so payCost
// finds a funded pool instead of throwing.
function autoTapForCast(state, slot, cost) {
  let next = state

  // Tap for specific colored pips first.
  for (const color of ['W', 'U', 'B', 'R', 'G']) {
    const needed = cost[color] ?? 0
    if (needed <= 0) continue
    let stillNeeded = needed - (next.players[slot].manaPool[color] ?? 0)
    if (stillNeeded <= 0) continue

    const colorLands = next.battlefield.filter(p => {
      if (p.controller !== slot || p.tapped) return false
      const card = tryGetCard(p.cardId)
      return card?.landTypes?.some(lt => LAND_COLOR_MAP[lt] === color)
    })

    for (const land of colorLands) {
      if (stillNeeded <= 0) break
      try { next = produceMana(next, land.instanceId) } catch { /* already tapped or no priority */ }
      stillNeeded--
    }
  }

  // Tap any land for generic mana.
  const generic = cost.generic ?? 0
  if (generic > 0) {
    const totalPool = Object.values(next.players[slot].manaPool).reduce((s, v) => s + v, 0)
    let stillGeneric = generic - totalPool
    if (stillGeneric > 0) {
      const anyLands = next.battlefield.filter(p => {
        if (p.controller !== slot || p.tapped) return false
        const card = tryGetCard(p.cardId)
        return card?.type === 'Land' && (card?.landTypes?.length ?? 0) > 0
      })
      for (const land of anyLands) {
        if (stillGeneric <= 0) break
        try { next = produceMana(next, land.instanceId) } catch { /* skip */ }
        stillGeneric--
      }
    }
  }

  return next
}

// Returns true if the active player has at least one untapped, non-sick creature.
function hasValidAttackers(state) {
  const slot = state.turn.activePlayer
  return state.battlefield.some(p => {
    if (p.controller !== slot || p.tapped || p.summoningSick) return false
    const card = tryGetCard(p.cardId)
    return card?.type === 'Creature'
  })
}

// Build effects for a spell card, mirroring casting.js/buildEffects.
// Used by completeCastAfterAdditionalCost to avoid calling canCast again.
const SPELL_PERMANENT_TYPES = new Set(['Creature', 'Enchantment', 'Artifact', 'Planeswalker'])
function buildSpellEffects(card, slot) {
  if (SPELL_PERMANENT_TYPES.has(card.type)) {
    return [{ type: 'RETURN_TO_BATTLEFIELD', cardId: card.id, controller: slot, fromZone: 'graveyard' }]
  }
  if (card.handler) return []
  const effects = []
  for (const ability of (card.abilities ?? [])) {
    if (ability.effects && Array.isArray(ability.effects)) {
      effects.push(...ability.effects)
    }
  }
  return effects
}

// Complete a spell cast AFTER the additional cost has already been satisfied.
// Skips canCast (including the additional-cost check) because we already paid it.
function completeCastAfterAdditionalCost(state, slot, cardId, targets, xValue) {
  const card = getCard(cardId)
  const cost = card.cost ?? {}
  const hasXCost = cost.X === true

  let next
  if (hasXCost) {
    next = handleXCost(state, slot, cost, xValue)
  } else {
    next = payCost(state, slot, cost)
  }

  next = structuredClone(next)
  next.version++
  const handIdx = next.players[slot].hand.indexOf(cardId)
  if (handIdx !== -1) {
    next.players[slot].hand.splice(handIdx, 1)
  }
  next.turnState.spellsCastByPlayer[slot]++

  const effects = buildSpellEffects(card, slot)
  const stackItem = {
    id: crypto.randomUUID(),
    type: 'spell',
    cardId,
    controller: slot,
    targets: targets ?? [],
    xValue: xValue ?? 0,
    effects,
  }

  next = pushStack(next, stackItem)
  fire('SPELL_CAST', { cardId, controller: slot, stackItemId: stackItem.id, targets, xValue })
  console.log(`[gameServer] ${slot} completed cast of ${cardId} after additional cost`)
  return next
}

// ── Server ─────────────────────────────────────────────────────────────────────

export function initGameServer(io) {
  _io = io
  io.on('connection', (socket) => {
    console.log('[gameServer] client connected:', socket.id)

    let assignedSlot = null

    // Evict stale sockets: with polling transport, the old socket object can still
    // sit in the slot briefly before its disconnect event fires. If it's no longer
    // connected, clear it now so the new connection can take the slot.
    if (room.p1Socket && !room.p1Socket.connected) {
      console.log('[gameServer] evicting stale p1 socket', room.p1Socket.id)
      room.p1Socket = null
    }
    if (room.p2Socket && !room.p2Socket.connected) {
      console.log('[gameServer] evicting stale p2 socket', room.p2Socket.id)
      room.p2Socket = null
    }

    // Reconnect: game in progress (active or waiting/mulligan), slot is empty, timer running.
    const gameInProgress = (room.state === 'active' || room.state === 'waiting') && room.gameState !== null
    if (gameInProgress && room.p1Socket === null && p1DisconnectTimer !== null) {
      clearTimeout(p1DisconnectTimer)
      p1DisconnectTimer = null
      room.p1Socket = socket
      assignedSlot = 'p1'
      console.log('[gameServer] p1 reconnected')
    } else if (gameInProgress && room.p2Socket === null && p2DisconnectTimer !== null) {
      clearTimeout(p2DisconnectTimer)
      p2DisconnectTimer = null
      room.p2Socket = socket
      assignedSlot = 'p2'
      console.log('[gameServer] p2 reconnected')
    } else if (room.p1Socket === null) {
      room.p1Socket = socket
      assignedSlot = 'p1'
      room.state = 'waiting'
    } else if (room.p2Socket === null) {
      room.p2Socket = socket
      assignedSlot = 'p2'
    } else {
      socket.emit('ACTION_REJECTED', { action: 'connect', reason: 'Game already in progress' })
      socket.disconnect()
      return
    }

    socket.join('main')

    socket.emit('PLAYER_ASSIGNED', { playerSlot: assignedSlot })
    socket.emit('ROOM_STATE', buildRoomStateMsg())

    // Send current game state on reconnect
    if (room.gameState && room.state === 'active') {
      socket.emit('GAME_STATE_UPDATE', {
        state: personalizeState(room.gameState, assignedSlot),
        animations: [],
      })
    }

    // Notify both sockets that room membership changed
    emitRoomState(io)

    console.log(`[gameServer] ${assignedSlot} assigned to socket ${socket.id}`)

    // ── ACTION_SELECT_DECK ───────────────────────────────────────────────────
    socket.on('ACTION_SELECT_DECK', (payload) => {
      try {
        const slot = getSlotForSocket(socket.id)
        if (!slot) return

        const { deckId, deckCards, format } = payload
        if (!Array.isArray(deckCards) || deckCards.length === 0) {
          socket.emit('ACTION_REJECTED', {
            action: 'ACTION_SELECT_DECK',
            reason: 'Missing deckCards array',
          })
          return
        }

        if (slot === 'p1') {
          room.p1DeckId = deckId ?? null
          room.p1DeckCards = deckCards
          room.p1DeckFormat = format ?? 'nano_m21'
        } else {
          room.p2DeckId = deckId ?? null
          room.p2DeckCards = deckCards
          room.p2DeckFormat = format ?? 'nano_m21'
        }

        console.log(`[gameServer] ${slot} selected deck (${deckCards.length} cards)`)
        emitRoomState(io)
      } catch (err) {
        console.error('[gameServer] ACTION_SELECT_DECK error:', err)
        io.to('main').emit('SERVER_ERROR', { message: err.message })
      }
    })

    // ── ACTION_START_GAME ────────────────────────────────────────────────────
    socket.on('ACTION_START_GAME', () => {
      try {
        if (!room.p1DeckCards || !room.p2DeckCards) {
          socket.emit('ACTION_REJECTED', {
            action: 'ACTION_START_GAME',
            reason: 'Both players must select a deck before starting',
          })
          return
        }

        // Both decks must use the same format
        const format = room.p1DeckFormat ?? 'nano_m21'
        if ((room.p1DeckFormat ?? 'nano_m21') !== (room.p2DeckFormat ?? 'nano_m21')) {
          socket.emit('ACTION_REJECTED', {
            action: 'ACTION_START_GAME',
            reason: 'Both players must use the same deck format',
          })
          return
        }

        const p1Result = validateDeck(room.p1DeckCards, format)
        if (!p1Result.valid) {
          socket.emit('ACTION_REJECTED', {
            action: 'ACTION_START_GAME',
            reason: `P1 deck invalid: ${p1Result.reason}`,
          })
          return
        }

        const p2Result = validateDeck(room.p2DeckCards, format)
        if (!p2Result.valid) {
          socket.emit('ACTION_REJECTED', {
            action: 'ACTION_START_GAME',
            reason: `P2 deck invalid: ${p2Result.reason}`,
          })
          return
        }

        room.gameState = initializeGameState(room.p1DeckCards, room.p2DeckCards)

        // Skip mulligan — go straight to active game.
        startGame()

        console.log('[gameServer] Game initialized — mulligan skipped, game active')
      } catch (err) {
        console.error('[gameServer] ACTION_START_GAME error:', err)
        io.to('main').emit('SERVER_ERROR', { message: err.message })
      }
    })

    // ── ACTION_KEEP_HAND ─────────────────────────────────────────────────────
    socket.on('ACTION_KEEP_HAND', () => {
      try {
        const slot = getSlotForSocket(socket.id)
        if (!slot || !room.gameState) return

        if (slot === 'p1') {
          mulligan.p1Kept = true
        } else {
          mulligan.p2Kept = true
        }

        console.log(`[gameServer] ${slot} kept hand (${slot === 'p1' ? mulligan.p1HandSize : mulligan.p2HandSize} cards)`)

        if (mulligan.p1Kept && mulligan.p2Kept) {
          startGame()
        }
      } catch (err) {
        console.error('[gameServer] ACTION_KEEP_HAND error:', err)
        io.to('main').emit('SERVER_ERROR', { message: err.message })
      }
    })

    // ── ACTION_MULLIGAN ──────────────────────────────────────────────────────
    socket.on('ACTION_MULLIGAN', () => {
      try {
        const slot = getSlotForSocket(socket.id)
        if (!slot || !room.gameState) return

        const prevHandSize = slot === 'p1' ? mulligan.p1HandSize : mulligan.p2HandSize
        const newHandSize = prevHandSize - 1

        // Rebuild state: return hand to library, shuffle, draw newHandSize
        const state = structuredClone(room.gameState)
        const player = state.players[slot]

        player.library.unshift(...player.hand)
        player.hand = []
        shuffleArray(player.library)

        for (let i = 0; i < newHandSize; i++) {
          if (player.library.length === 0) break
          player.hand.push(player.library.shift())
        }

        room.gameState = state

        if (slot === 'p1') {
          mulligan.p1HandSize = newHandSize
        } else {
          mulligan.p2HandSize = newHandSize
        }

        emitGameStateUpdate()

        // At 4 cards the player must keep (§23.2)
        if (newHandSize <= 4) {
          if (slot === 'p1') {
            mulligan.p1Kept = true
          } else {
            mulligan.p2Kept = true
          }
          console.log(`[gameServer] ${slot} auto-kept at ${newHandSize} cards`)
          if (mulligan.p1Kept && mulligan.p2Kept) {
            startGame()
          }
        } else {
          socket.emit('PROMPT_MULLIGAN', { handSize: newHandSize })
          console.log(`[gameServer] ${slot} mulliganed to ${newHandSize} cards`)
        }
      } catch (err) {
        console.error('[gameServer] ACTION_MULLIGAN error:', err)
        io.to('main').emit('SERVER_ERROR', { message: err.message })
      }
    })

    // ── ACTION_CONCEDE ───────────────────────────────────────────────────────
    socket.on('ACTION_CONCEDE', () => {
      try {
        const slot = getSlotForSocket(socket.id)
        if (!slot) return

        const winner = slot === 'p1' ? 'p2' : 'p1'
        room.state = 'finished'

        if (room.gameState) {
          room.gameState = structuredClone(room.gameState)
          room.gameState.gameOver = { winner, reason: 'concede' }
        }

        io.to('main').emit('GAME_OVER', { winner, reason: 'concede' })
        console.log(`[gameServer] ${slot} conceded — ${winner} wins`)
      } catch (err) {
        console.error('[gameServer] ACTION_CONCEDE error:', err)
        io.to('main').emit('SERVER_ERROR', { message: err.message })
      }
    })

    // ── ACTION_REMATCH ───────────────────────────────────────────────────────
    socket.on('ACTION_REMATCH', () => {
      try {
        if (!room.p1DeckCards || !room.p2DeckCards) {
          socket.emit('ACTION_REJECTED', {
            action: 'ACTION_REMATCH',
            reason: 'Deck selections are missing',
          })
          return
        }

        room.gameState = initializeGameState(room.p1DeckCards, room.p2DeckCards)
        room.state = 'waiting'

        mulligan = {
          p1HandSize: 7,
          p1Kept: false,
          p2HandSize: 7,
          p2Kept: false,
        }

        emitGameStateUpdate()

        if (room.p1Socket) room.p1Socket.emit('PROMPT_MULLIGAN', { handSize: 7 })
        if (room.p2Socket) room.p2Socket.emit('PROMPT_MULLIGAN', { handSize: 7 })

        console.log('[gameServer] Rematch started')
      } catch (err) {
        console.error('[gameServer] ACTION_REMATCH error:', err)
        io.to('main').emit('SERVER_ERROR', { message: err.message })
      }
    })

    // ── ACTION_PASS_PRIORITY ─────────────────────────────────────────────────
    socket.on('ACTION_PASS_PRIORITY', () => {
      try {
        const slot = getSlotForSocket(socket.id)
        if (!slot || room.state !== 'active' || !room.gameState) return

        if (room.waitingFor) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_PASS_PRIORITY', reason: 'Awaiting player choice' })
          return
        }

        if (room.gameState.priority !== slot) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_PASS_PRIORITY', reason: 'It is not your priority' })
          return
        }

        const prevState = room.gameState
        room.gameState = passPriority(room.gameState, slot)
        processAfterAction(prevState)
        console.log(`[gameServer] ${slot} passed priority`)
      } catch (err) {
        console.error('[gameServer] ACTION_PASS_PRIORITY error:', err)
        io.to('main').emit('SERVER_ERROR', { message: err.message })
      }
    })

    // ── ACTION_CAST_SPELL ─────────────────────────────────────────────────────
    socket.on('ACTION_CAST_SPELL', (payload) => {
      try {
        const slot = getSlotForSocket(socket.id)
        if (!slot || room.state !== 'active' || !room.gameState) return

        if (room.waitingFor) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_CAST_SPELL', reason: 'Awaiting player choice' })
          return
        }

        const { cardId, targets = [], xValue = 0 } = payload

        let card
        try {
          card = getCard(cardId)
        } catch {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_CAST_SPELL', reason: `Unknown card: ${cardId}` })
          return
        }

        // Cards with additional costs need a sacrifice prompt before casting.
        if (card.additionalCost) {
          const check = canCast(room.gameState, slot, cardId)
          if (!check.legal) {
            socket.emit('ACTION_REJECTED', { action: 'ACTION_CAST_SPELL', reason: check.reason })
            return
          }

          const costTarget = card.additionalCost.target
          room.waitingFor = { type: 'sacrifice', slot, data: { pendingAction: 'cast', cardId, targets, xValue } }
          socket.emit('PROMPT_CHOOSE_SACRIFICE', {
            message: `Sacrifice a ${costTarget} to cast ${card.name}`,
            filter: { type: costTarget === 'creature' ? 'Creature' : costTarget === 'artifact' ? 'Artifact' : 'permanent', controller: 'controller' },
          })
          return
        }

        // Auto-tap untapped lands to cover any mana shortfall before casting.
        const cardDef = tryGetCard(cardId)
        if (cardDef && !cardDef.cost?.X) {
          room.gameState = autoTapForCast(room.gameState, slot, cardDef.cost ?? {})
        }

        const prevState = room.gameState
        room.gameState = castSpell(room.gameState, slot, cardId, targets, xValue)
        processAfterAction(prevState)
        console.log(`[gameServer] ${slot} cast ${cardId}`)
      } catch (err) {
        console.error('[gameServer] ACTION_CAST_SPELL error:', err)
        socket.emit('ACTION_REJECTED', { action: 'ACTION_CAST_SPELL', reason: err.message })
      }
    })

    // ── ACTION_PLAY_LAND ──────────────────────────────────────────────────────
    socket.on('ACTION_PLAY_LAND', (payload) => {
      try {
        const slot = getSlotForSocket(socket.id)
        if (!slot || room.state !== 'active' || !room.gameState) return

        if (room.waitingFor) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_PLAY_LAND', reason: 'Awaiting player choice' })
          return
        }

        const { cardId } = payload
        const prevState = room.gameState
        room.gameState = playLand(room.gameState, slot, cardId)
        processAfterAction(prevState)
        console.log(`[gameServer] ${slot} played land ${cardId}`)
      } catch (err) {
        console.error('[gameServer] ACTION_PLAY_LAND error:', err)
        socket.emit('ACTION_REJECTED', { action: 'ACTION_PLAY_LAND', reason: err.message })
      }
    })

    // ── ACTION_ACTIVATE_ABILITY ───────────────────────────────────────────────
    socket.on('ACTION_ACTIVATE_ABILITY', (payload) => {
      try {
        const slot = getSlotForSocket(socket.id)
        if (!slot || room.state !== 'active' || !room.gameState) return

        if (room.waitingFor) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_ACTIVATE_ABILITY', reason: 'Awaiting player choice' })
          return
        }

        const { instanceId, abilityIndex, targets = [], xValue = 0 } = payload

        const permanent = room.gameState.battlefield.find(p => p.instanceId === instanceId)
        if (!permanent) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_ACTIVATE_ABILITY', reason: `Permanent ${instanceId} not found` })
          return
        }

        if (permanent.controller !== slot) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_ACTIVATE_ABILITY', reason: 'You do not control this permanent' })
          return
        }

        const card = getCard(permanent.cardId)

        // Mana ability: lands with landTypes or abilities marked isManaAbility.
        const ability = card.abilities?.[abilityIndex]
        const isManaAbility = ability?.isManaAbility ?? (card.type === 'Land' && (card.landTypes?.length > 0))

        const prevState = room.gameState

        if (isManaAbility) {
          room.gameState = produceMana(room.gameState, instanceId, abilityIndex)
          processAfterAction(prevState)
          return
        }

        // Non-mana activated ability.
        if (!ability || ability.type !== 'activated') {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_ACTIVATE_ABILITY', reason: `No activated ability at index ${abilityIndex}` })
          return
        }

        if (room.gameState.priority !== slot) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_ACTIVATE_ABILITY', reason: 'It is not your priority' })
          return
        }

        let next = room.gameState
        const cost = ability.cost ?? {}

        // Pay mana cost.
        if (cost.mana) {
          next = payCost(next, slot, cost.mana)
        }

        // Pay tap cost.
        if (cost.tap) {
          if (permanent.tapped) {
            socket.emit('ACTION_REJECTED', { action: 'ACTION_ACTIVATE_ABILITY', reason: `${permanent.cardId} is already tapped` })
            return
          }
          next = executeEffect(next, { type: 'TAP_PERMANENT', target: { type: 'permanent', instanceId } })
        }

        // Pay sacrifice cost: self vs. other permanent (other needs a prompt).
        if (cost.sacrifice) {
          if (cost.sacrifice === 'self') {
            next = executeEffect(next, { type: 'DESTROY_PERMANENT', target: { type: 'permanent', instanceId } })
            room.gameState = next
          } else {
            room.gameState = next
            room.waitingFor = {
              type: 'sacrifice',
              slot,
              data: { pendingAction: 'activate', sourceInstanceId: instanceId, abilityIndex, targets, xValue },
            }
            socket.emit('PROMPT_CHOOSE_SACRIFICE', {
              message: `Sacrifice a ${cost.sacrifice} to activate this ability`,
              filter: { type: cost.sacrifice === 'creature' ? 'Creature' : cost.sacrifice === 'artifact' ? 'Artifact' : 'permanent', controller: 'controller' },
            })
            emitGameStateUpdate([])
            return
          }
        } else {
          room.gameState = next
        }

        // Push ability onto stack.
        const effects = Array.isArray(ability.effect) ? ability.effect : (ability.effect ? [ability.effect] : [])
        const stackItem = {
          id: crypto.randomUUID(),
          type: 'ability',
          cardId: permanent.cardId,
          sourceInstanceId: instanceId,
          controller: slot,
          targets: targets ?? [],
          xValue: xValue ?? 0,
          effects,
          abilityIndex,
        }

        room.gameState = pushStack(room.gameState, stackItem)
        fire('ABILITY_ACTIVATED', { cardId: permanent.cardId, instanceId, controller: slot, stackItemId: stackItem.id })

        processAfterAction(prevState)
        console.log(`[gameServer] ${slot} activated ability ${abilityIndex} of ${instanceId}`)
      } catch (err) {
        console.error('[gameServer] ACTION_ACTIVATE_ABILITY error:', err)
        socket.emit('ACTION_REJECTED', { action: 'ACTION_ACTIVATE_ABILITY', reason: err.message })
      }
    })

    // ── ACTION_DECLARE_ATTACKERS ──────────────────────────────────────────────
    socket.on('ACTION_DECLARE_ATTACKERS', (payload) => {
      try {
        const slot = getSlotForSocket(socket.id)
        if (!slot || room.state !== 'active' || !room.gameState) return

        if (room.waitingFor) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_DECLARE_ATTACKERS', reason: 'Awaiting player choice' })
          return
        }

        if (room.gameState.step !== 'DECLARE_ATTACKERS') {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_DECLARE_ATTACKERS', reason: 'Not in declare attackers step' })
          return
        }

        if (room.gameState.turn.activePlayer !== slot) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_DECLARE_ATTACKERS', reason: 'You are not the active player' })
          return
        }

        const { attackerInstanceIds = [] } = payload
        const prevState = room.gameState
        room.gameState = declareAttackers(room.gameState, slot, attackerInstanceIds)
        processAfterAction(prevState)
        console.log(`[gameServer] ${slot} declared ${attackerInstanceIds.length} attacker(s)`)
      } catch (err) {
        console.error('[gameServer] ACTION_DECLARE_ATTACKERS error:', err)
        socket.emit('ACTION_REJECTED', { action: 'ACTION_DECLARE_ATTACKERS', reason: err.message })
      }
    })

    // ── ACTION_DECLARE_BLOCKERS ───────────────────────────────────────────────
    socket.on('ACTION_DECLARE_BLOCKERS', (payload) => {
      try {
        const slot = getSlotForSocket(socket.id)
        if (!slot || room.state !== 'active' || !room.gameState) return

        if (room.waitingFor) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_DECLARE_BLOCKERS', reason: 'Awaiting player choice' })
          return
        }

        if (room.gameState.step !== 'DECLARE_BLOCKERS') {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_DECLARE_BLOCKERS', reason: 'Not in declare blockers step' })
          return
        }

        const defendingPlayer = room.gameState.turn.activePlayer === 'p1' ? 'p2' : 'p1'
        if (slot !== defendingPlayer) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_DECLARE_BLOCKERS', reason: 'You are not the defending player' })
          return
        }

        const { blockers = [] } = payload
        const prevState = room.gameState
        room.gameState = declareBlockers(room.gameState, slot, blockers)

        // Check if any attacker has multiple blockers — active player must order them.
        const multiBlockerAttacker = room.gameState.combat.attackers.find(
          a => a.blockerInstanceIds?.length > 1
        )

        if (multiBlockerAttacker) {
          const activePlayer = room.gameState.turn.activePlayer
          const activeSocket = activePlayer === 'p1' ? room.p1Socket : room.p2Socket

          room.waitingFor = {
            type: 'order',
            slot: activePlayer,
            data: { attackerInstanceId: multiBlockerAttacker.instanceId },
          }

          if (activeSocket) {
            activeSocket.emit('PROMPT_CHOOSE_ORDER', {
              instanceIds: multiBlockerAttacker.blockerInstanceIds,
              message: 'Choose the order in which blockers take damage',
            })
          }

          emitGameStateUpdate([])
          return
        }

        processAfterAction(prevState)
        console.log(`[gameServer] ${slot} declared ${blockers.length} blocker(s)`)
      } catch (err) {
        console.error('[gameServer] ACTION_DECLARE_BLOCKERS error:', err)
        socket.emit('ACTION_REJECTED', { action: 'ACTION_DECLARE_BLOCKERS', reason: err.message })
      }
    })

    // ── ACTION_CHOOSE_TARGET ──────────────────────────────────────────────────
    socket.on('ACTION_CHOOSE_TARGET', (payload) => {
      try {
        const slot = getSlotForSocket(socket.id)
        if (!slot || room.state !== 'active' || !room.gameState) return

        if (!room.waitingFor || room.waitingFor.type !== 'target' || room.waitingFor.slot !== slot) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_CHOOSE_TARGET', reason: 'Not awaiting target choice' })
          return
        }

        const { stackItemId, targets } = payload

        const next = structuredClone(room.gameState)
        next.version++
        const stackItem = next.stack.find(s => s.id === stackItemId)
        if (!stackItem) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_CHOOSE_TARGET', reason: `Stack item ${stackItemId} not found` })
          return
        }

        stackItem.targets = targets
        const prevState = room.gameState
        room.gameState = next
        room.waitingFor = null
        processAfterAction(prevState)
        console.log(`[gameServer] ${slot} chose targets for ${stackItemId}`)
      } catch (err) {
        console.error('[gameServer] ACTION_CHOOSE_TARGET error:', err)
        socket.emit('ACTION_REJECTED', { action: 'ACTION_CHOOSE_TARGET', reason: err.message })
      }
    })

    // ── ACTION_CHOOSE_MODAL ───────────────────────────────────────────────────
    socket.on('ACTION_CHOOSE_MODAL', (payload) => {
      try {
        const slot = getSlotForSocket(socket.id)
        if (!slot || room.state !== 'active' || !room.gameState) return

        if (!room.waitingFor || room.waitingFor.type !== 'modal' || room.waitingFor.slot !== slot) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_CHOOSE_MODAL', reason: 'Not awaiting modal choice' })
          return
        }

        const { stackItemId, choiceIndex } = payload

        const next = structuredClone(room.gameState)
        next.version++
        const stackItem = next.stack.find(s => s.id === stackItemId)
        if (!stackItem) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_CHOOSE_MODAL', reason: `Stack item ${stackItemId} not found` })
          return
        }

        // Replace the CHOOSE_MODAL effect with the chosen option's effects.
        const modalIdx = stackItem.effects.findIndex(e => e.type === 'CHOOSE_MODAL')
        if (modalIdx !== -1) {
          const chosen = stackItem.effects[modalIdx].options?.[choiceIndex] ?? []
          stackItem.effects.splice(modalIdx, 1, ...chosen)
        }

        const prevState = room.gameState
        room.gameState = next
        room.waitingFor = null
        processAfterAction(prevState)
        console.log(`[gameServer] ${slot} chose modal option ${choiceIndex} for ${stackItemId}`)
      } catch (err) {
        console.error('[gameServer] ACTION_CHOOSE_MODAL error:', err)
        socket.emit('ACTION_REJECTED', { action: 'ACTION_CHOOSE_MODAL', reason: err.message })
      }
    })

    // ── ACTION_CHOOSE_ORDER ───────────────────────────────────────────────────
    socket.on('ACTION_CHOOSE_ORDER', (payload) => {
      try {
        const slot = getSlotForSocket(socket.id)
        if (!slot || room.state !== 'active' || !room.gameState) return

        if (!room.waitingFor || room.waitingFor.type !== 'order' || room.waitingFor.slot !== slot) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_CHOOSE_ORDER', reason: 'Not awaiting order choice' })
          return
        }

        const { instanceIds } = payload
        const { attackerInstanceId } = room.waitingFor.data

        const prevState = room.gameState
        const next = structuredClone(room.gameState)
        next.version++
        const attackerRecord = next.combat.attackers.find(a => a.instanceId === attackerInstanceId)
        if (attackerRecord) {
          attackerRecord.damageOrder = instanceIds
        }

        room.gameState = next
        room.waitingFor = null
        processAfterAction(prevState)
        console.log(`[gameServer] ${slot} set damage order for ${attackerInstanceId}`)
      } catch (err) {
        console.error('[gameServer] ACTION_CHOOSE_ORDER error:', err)
        socket.emit('ACTION_REJECTED', { action: 'ACTION_CHOOSE_ORDER', reason: err.message })
      }
    })

    // ── ACTION_CHOOSE_SACRIFICE ───────────────────────────────────────────────
    socket.on('ACTION_CHOOSE_SACRIFICE', (payload) => {
      try {
        const slot = getSlotForSocket(socket.id)
        if (!slot || room.state !== 'active' || !room.gameState) return

        if (!room.waitingFor || room.waitingFor.type !== 'sacrifice' || room.waitingFor.slot !== slot) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_CHOOSE_SACRIFICE', reason: 'Not awaiting sacrifice choice' })
          return
        }

        const { instanceId: sacrificeId } = payload
        const { pendingAction, cardId, targets, xValue, sourceInstanceId, abilityIndex } = room.waitingFor.data

        const sacrificed = room.gameState.battlefield.find(p => p.instanceId === sacrificeId)
        if (!sacrificed || sacrificed.controller !== slot) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_CHOOSE_SACRIFICE', reason: 'Invalid sacrifice target' })
          return
        }

        // Apply the sacrifice.
        let next = executeEffect(room.gameState, {
          type: 'DESTROY_PERMANENT',
          target: { type: 'permanent', instanceId: sacrificeId },
        })

        room.waitingFor = null

        if (pendingAction === 'cast') {
          next = completeCastAfterAdditionalCost(next, slot, cardId, targets, xValue)
        } else if (pendingAction === 'activate') {
          const srcPerm = next.battlefield.find(p => p.instanceId === sourceInstanceId)
          if (srcPerm) {
            const srcCard = getCard(srcPerm.cardId)
            const ability = srcCard.abilities?.[abilityIndex]
            if (ability) {
              const effects = Array.isArray(ability.effect) ? ability.effect : (ability.effect ? [ability.effect] : [])
              const stackItem = {
                id: crypto.randomUUID(),
                type: 'ability',
                cardId: srcCard.id,
                sourceInstanceId,
                controller: slot,
                targets: targets ?? [],
                xValue: xValue ?? 0,
                effects,
                abilityIndex,
              }
              next = pushStack(next, stackItem)
              fire('ABILITY_ACTIVATED', { cardId: srcCard.id, instanceId: sourceInstanceId, controller: slot, stackItemId: stackItem.id })
            }
          }
        }

        const prevState = room.gameState
        room.gameState = next
        processAfterAction(prevState)
        console.log(`[gameServer] ${slot} sacrificed ${sacrificeId} for ${pendingAction}`)
      } catch (err) {
        console.error('[gameServer] ACTION_CHOOSE_SACRIFICE error:', err)
        io.to('main').emit('SERVER_ERROR', { message: err.message })
      }
    })

    // ── ACTION_SEARCH_CHOICE ──────────────────────────────────────────────────
    socket.on('ACTION_SEARCH_CHOICE', (payload) => {
      try {
        const slot = getSlotForSocket(socket.id)
        if (!slot || room.state !== 'active' || !room.gameState) return

        if (!room.waitingFor || room.waitingFor.type !== 'search' || room.waitingFor.slot !== slot) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_SEARCH_CHOICE', reason: 'Not awaiting search choice' })
          return
        }

        const { cardId: chosenCardId } = payload
        const { putInto } = room.waitingFor.data

        const next = structuredClone(room.gameState)
        next.version++
        const cardIdx = next.players[slot].library.indexOf(chosenCardId)
        if (cardIdx === -1) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_SEARCH_CHOICE', reason: `${chosenCardId} not found in library` })
          return
        }

        next.players[slot].library.splice(cardIdx, 1)

        if (putInto === 'hand') {
          next.players[slot].hand.push(chosenCardId)
        } else if (putInto === 'graveyard') {
          next.players[slot].graveyard.unshift(chosenCardId)
        } else if (putInto === 'battlefield') {
          // Requires an ETB effect — handled by returning to battlefield via effect
          next.players[slot].hand.push(chosenCardId)  // simplified: put to hand
        }

        shuffleArray(next.players[slot].library)

        const prevState = room.gameState
        room.gameState = next
        room.waitingFor = null
        processAfterAction(prevState)
        console.log(`[gameServer] ${slot} searched and found ${chosenCardId}`)
      } catch (err) {
        console.error('[gameServer] ACTION_SEARCH_CHOICE error:', err)
        socket.emit('ACTION_REJECTED', { action: 'ACTION_SEARCH_CHOICE', reason: err.message })
      }
    })

    // ── ACTION_SLUMBER_CHOICE ─────────────────────────────────────────────────
    socket.on('ACTION_SLUMBER_CHOICE', (payload) => {
      try {
        const slot = getSlotForSocket(socket.id)
        if (!slot || room.state !== 'active' || !room.gameState) return

        const { instanceId, choice } = payload

        const permanent = room.gameState.battlefield.find(p => p.instanceId === instanceId)
        if (!permanent || permanent.controller !== slot) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_SLUMBER_CHOICE', reason: 'Invalid permanent' })
          return
        }

        const prevState = room.gameState
        room.gameState = resolveSlumberChoice(room.gameState, instanceId, choice)
        room.waitingFor = null
        processAfterAction(prevState)
        console.log(`[gameServer] ${slot} slumber choice: ${choice} for ${instanceId}`)
      } catch (err) {
        console.error('[gameServer] ACTION_SLUMBER_CHOICE error:', err)
        socket.emit('ACTION_REJECTED', { action: 'ACTION_SLUMBER_CHOICE', reason: err.message })
      }
    })

    // ── ACTION_BITE_CHOICE ────────────────────────────────────────────────────
    socket.on('ACTION_BITE_CHOICE', (payload) => {
      try {
        const slot = getSlotForSocket(socket.id)
        if (!slot || room.state !== 'active' || !room.gameState) return

        const { instanceId, choice } = payload

        const permanent = room.gameState.battlefield.find(p => p.instanceId === instanceId)
        if (!permanent || permanent.controller !== slot) {
          socket.emit('ACTION_REJECTED', { action: 'ACTION_BITE_CHOICE', reason: 'Invalid permanent' })
          return
        }

        const prevState = room.gameState
        room.gameState = resolveBiteChoice(room.gameState, instanceId, choice)
        room.waitingFor = null
        processAfterAction(prevState)
        console.log(`[gameServer] ${slot} bite choice: ${choice} for ${instanceId}`)
      } catch (err) {
        console.error('[gameServer] ACTION_BITE_CHOICE error:', err)
        socket.emit('ACTION_REJECTED', { action: 'ACTION_BITE_CHOICE', reason: err.message })
      }
    })

    // ── Disconnect ───────────────────────────────────────────────────────────
    socket.on('disconnect', () => {
      // Read slot BEFORE clearing socket reference
      const slot = getSlotForSocket(socket.id)
      console.log(`[gameServer] ${slot ?? 'unknown'} disconnected (${socket.id})`)

      if (!slot) return

      if (slot === 'p1') {
        room.p1Socket = null
      } else {
        room.p2Socket = null
      }

      const gameInProgress = (room.state === 'active' || room.state === 'waiting') && room.gameState !== null
      if (gameInProgress) {
        // Notify the still-connected player
        const otherSocket = slot === 'p1' ? room.p2Socket : room.p1Socket
        if (otherSocket) {
          otherSocket.emit('ROOM_STATE', buildRoomStateMsg())
        }

        // Start 60-second forfeit timer
        const timer = setTimeout(() => {
          if (slot === 'p1') p1DisconnectTimer = null
          else p2DisconnectTimer = null

          const winner = slot === 'p1' ? 'p2' : 'p1'
          room.state = 'finished'

          if (room.gameState) {
            room.gameState = structuredClone(room.gameState)
            room.gameState.gameOver = { winner, reason: 'opponent_disconnected' }
          }

          const otherSock = slot === 'p1' ? room.p2Socket : room.p1Socket
          if (otherSock) {
            otherSock.emit('GAME_OVER', { winner, reason: 'opponent_disconnected' })
          }

          console.log(`[gameServer] ${slot} failed to reconnect — ${winner} wins by forfeit`)
        }, 60000)

        if (slot === 'p1') {
          p1DisconnectTimer = timer
        } else {
          p2DisconnectTimer = timer
        }
      } else {
        // Not in an active game — release the slot and deck selection
        if (slot === 'p1') {
          room.p1DeckCards = null
          room.p1DeckId = null
          room.p1DeckFormat = null
        } else {
          room.p2DeckCards = null
          room.p2DeckId = null
          room.p2DeckFormat = null
        }

        room.state = (room.p1Socket !== null || room.p2Socket !== null) ? 'waiting' : 'idle'
        emitRoomState(io)
      }
    })
  })
}
