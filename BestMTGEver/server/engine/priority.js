import { fire } from './events.js'
import { resolveTop } from './stack.js'
import { advancePhase } from './phases.js'

// grantPriority(state, slot) → GameState
// Sets priority to the given player and resets both-passed tracking.
export function grantPriority(state, slot) {
  const next = structuredClone(state)
  next.version++
  next.priority = slot
  next.priorityPasses = { p1: false, p2: false }
  console.log(`[priority] priority granted to ${slot}`)
  return next
}

// hasPriority(state, slot) → boolean
export function hasPriority(state, slot) {
  return state.priority === slot
}

// passPriority(state, slot) → GameState
// Records this player's pass. If both players have now passed in succession:
//   - stack non-empty → resolveTop
//   - stack empty → advancePhase
// If only one has passed, switches priority to the other player.
export function passPriority(state, slot) {
  if (state.priority !== slot) {
    throw new Error(`[priority] passPriority: ${slot} does not have priority (is ${state.priority})`)
  }

  const opponent = slot === 'p1' ? 'p2' : 'p1'

  // Track that this player has passed.
  const next = structuredClone(state)
  next.version++

  if (!next.priorityPasses) {
    next.priorityPasses = { p1: false, p2: false }
  }

  next.priorityPasses[slot] = true

  fire('PRIORITY_PASSED', { from: slot, to: opponent })
  console.log(`[priority] ${slot} passed priority`)

  // Check if the other player has also passed.
  if (next.priorityPasses[opponent]) {
    // Both passed in succession.
    fire('BOTH_PASSED', {})
    console.log(`[priority] both players passed`)

    if (next.stack.length > 0) {
      console.log(`[priority] resolving top of stack`)
      return resolveTop(next)
    } else {
      console.log(`[priority] stack empty — advancing phase`)
      return advancePhase(next)
    }
  }

  // Only this player has passed — switch priority to opponent.
  next.priority = opponent
  return next
}
