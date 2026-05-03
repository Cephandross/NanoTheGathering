import { executeEffect } from './effects.js'
import { emptyManaPool } from './mana.js'
import { fire } from './events.js'

// Full turn step sequence in order. Each entry is { phase, step }.
// Calling advancePhase moves from the current entry to the next.
// After CLEANUP (last entry), the turn advances to the next player.
const TURN_SEQUENCE = [
  { phase: 'BEGINNING', step: 'UNTAP' },
  { phase: 'BEGINNING', step: 'UPKEEP' },
  { phase: 'BEGINNING', step: 'DRAW' },
  { phase: 'MAIN_1',    step: 'NONE' },
  { phase: 'COMBAT',    step: 'BEGINNING_OF_COMBAT' },
  { phase: 'COMBAT',    step: 'DECLARE_ATTACKERS' },
  { phase: 'COMBAT',    step: 'DECLARE_BLOCKERS' },
  { phase: 'COMBAT',    step: 'FIRST_STRIKE_DAMAGE' },
  { phase: 'COMBAT',    step: 'COMBAT_DAMAGE' },
  { phase: 'COMBAT',    step: 'END_OF_COMBAT' },
  { phase: 'MAIN_2',    step: 'NONE' },
  { phase: 'ENDING',    step: 'END_STEP' },
  { phase: 'ENDING',    step: 'CLEANUP' },
]

function findCurrentIndex(state) {
  return TURN_SEQUENCE.findIndex(
    s => s.phase === state.phase && s.step === state.step
  )
}

// Apply automatic actions that happen when ENTERING a given step.
// Mutates `next` (which is already a fresh clone).
function applyEntryActions(next, phase, step) {
  const activePlayer = next.turn.activePlayer

  if (step === 'UNTAP') {
    // Reset per-turn tracking.
    next.turnState = {
      spellsCastByPlayer: { p1: 0, p2: 0 },
      creaturesDeadThisTurn: 0,
      creaturesThatDiedThisTurn: [],
      damageTakenByPermanent: {},
      cardsDrawnThisTurn: { p1: 0, p2: 0 },
      attacksThisTurn: 0,
    }

    // Reset land play tracking for active player.
    next.players[activePlayer].landsPlayedThisTurn = 0
    next.players[activePlayer].hasPlayedLandThisTurn = false
    next.players[activePlayer].hasDrawnThisTurn = false

    // Reset combat state.
    next.combat = {
      declared: false,
      attackers: [],
      blockers: [],
      damageDealtThisCombat: [],
    }

    // Untap all permanents controlled by active player.
    // Also clear summoning sickness — permanents are no longer sick after
    // the controller's turn begins.
    for (let i = 0; i < next.battlefield.length; i++) {
      if (next.battlefield[i].controller !== activePlayer) continue
      if (next.battlefield[i].tapped) {
        next.battlefield[i].tapped = false
        fire('PERMANENT_UNTAPPED', { instanceId: next.battlefield[i].instanceId })
      }
      next.battlefield[i].summoningSick = false
    }

    console.log(`[phases] UNTAP: ${activePlayer}'s permanents untapped and summoning sickness cleared`)
  }

  if (step === 'DRAW') {
    // First player skips draw on turn 1.
    const skipDraw = next.turn.number === 1
    if (skipDraw) {
      console.log(`[phases] DRAW: skipped on turn 1`)
    } else {
      // executeEffect returns a new clone; replace next with its result.
      // We can't just assign because applyEntryActions mutates in-place.
      // Use a trick: copy the result's fields back onto next.
      const afterDraw = executeEffect(next, {
        type: 'DRAW_CARDS',
        player: activePlayer,
        amount: 1,
      })
      Object.assign(next, afterDraw)
      console.log(`[phases] DRAW: ${activePlayer} draws`)
    }
  }

  if (step === 'CLEANUP') {
    const MAX_HAND_SIZE = 7
    const hand = next.players[activePlayer].hand

    // Active player discards to maximum hand size.
    // In a full implementation the player chooses — here we auto-discard from
    // end of hand (engine will prompt via socket in server code).
    while (next.players[activePlayer].hand.length > MAX_HAND_SIZE) {
      const cardId = next.players[activePlayer].hand.pop()
      next.players[activePlayer].graveyard.unshift(cardId)
      fire('CARD_DISCARDED', { player: activePlayer, cardId })
      console.log(`[phases] CLEANUP: ${activePlayer} discards ${cardId} (auto)`)
    }

    // Remove all damage from permanents.
    for (let i = 0; i < next.battlefield.length; i++) {
      next.battlefield[i].damage = 0
    }

    // Remove "until end of turn" and "until end of combat" modifiers.
    for (let i = 0; i < next.battlefield.length; i++) {
      next.battlefield[i].modifiers = next.battlefield[i].modifiers.filter(
        m => m.expires !== 'end_of_turn' && m.expires !== 'end_of_combat'
      )
    }

    console.log(`[phases] CLEANUP: damage removed, end-of-turn effects expired`)
  }
}

// advancePhase(state) → GameState
// Moves to the next phase/step per the sequence in §10.
// Empties mana pools as we leave the current step.
// Applies automatic actions when entering the new step.
// Sets priority to the active player after transitioning.
export function advancePhase(state) {
  const currentIdx = findCurrentIndex(state)
  if (currentIdx === -1) {
    throw new Error(
      `[phases] advancePhase: unrecognized phase/step: ${state.phase}/${state.step}`
    )
  }

  // Empty mana pools as we leave the current step.
  let next = emptyManaPool(state, 'p1')
  next = emptyManaPool(next, 'p2')

  // Clone once for all remaining mutations.
  next = structuredClone(next)

  const isLastStep = currentIdx === TURN_SEQUENCE.length - 1

  if (isLastStep) {
    // CLEANUP → advance turn: switch active player, increment turn number.
    const prevPlayer = next.turn.activePlayer
    const nextPlayer = prevPlayer === 'p1' ? 'p2' : 'p1'

    fire('TURN_ENDED', { player: prevPlayer })

    next.turn = {
      number: next.turn.number + 1,
      activePlayer: nextPlayer,
    }
    next.phase = 'BEGINNING'
    next.step = 'UNTAP'
    next.priority = nextPlayer

    fire('TURN_STARTED', { player: nextPlayer, turnNumber: next.turn.number })
    fire('PHASE_STARTED', { phase: 'BEGINNING', player: nextPlayer })
    fire('STEP_STARTED', { step: 'UNTAP', phase: 'BEGINNING', player: nextPlayer })
  } else {
    const nextEntry = TURN_SEQUENCE[currentIdx + 1]
    const phaseCrossing = nextEntry.phase !== state.phase

    if (phaseCrossing) {
      fire('PHASE_STARTED', { phase: nextEntry.phase, player: next.turn.activePlayer })
    }

    next.phase = nextEntry.phase
    next.step = nextEntry.step
    next.priority = next.turn.activePlayer

    fire('STEP_STARTED', { step: nextEntry.step, phase: nextEntry.phase, player: next.turn.activePlayer })
  }

  // Apply automatic actions that happen on entry to the new step.
  applyEntryActions(next, next.phase, next.step)

  console.log(
    `[phases] → ${next.phase}/${next.step} ` +
    `(turn ${next.turn.number}, active: ${next.turn.activePlayer})`
  )

  return next
}

// Selectors

export function getCurrentPhase(state) {
  return state.phase
}

export function getCurrentStep(state) {
  return state.step
}

export function isMainPhase(state) {
  return state.phase === 'MAIN_1' || state.phase === 'MAIN_2'
}

export function isCombatPhase(state) {
  return state.phase === 'COMBAT'
}
