import { executeEffect } from './effects.js'
import { fire } from './events.js'
import { getCard as loadCard } from './cardLoader.js'

const PERMANENT_TYPES = new Set(['Creature', 'Enchantment', 'Artifact', 'Planeswalker'])

function isPermanentType(cardId) {
  try {
    const card = loadCard(cardId)
    return PERMANENT_TYPES.has(card.type)
  } catch {
    return false
  }
}

// Check whether a single target is still legal at resolution time.
// Permanent targets must still be on the battlefield.
// Player targets are always legal.
function isTargetLegal(state, target) {
  if (!target) return true
  if (target.type === 'player') return true
  if (target.type === 'permanent') {
    return state.battlefield.some(p => p.instanceId === target.instanceId)
  }
  return true
}

// pushStack(state, stackItem) → GameState
// Inserts the item at index 0 (LIFO — last in, first resolved).
export function pushStack(state, stackItem) {
  const next = structuredClone(state)
  next.version++
  next.stack.unshift(stackItem)
  console.log(`[stack] pushed: ${stackItem.type} ${stackItem.cardId ?? stackItem.abilityId ?? ''} (${stackItem.id})`)
  return next
}

// popStack(state) → { state: GameState, item: StackItem }
// Removes and returns the top of the stack (index 0).
export function popStack(state) {
  if (state.stack.length === 0) {
    throw new Error('[stack] popStack: stack is empty')
  }
  const next = structuredClone(state)
  next.version++
  const item = next.stack.shift()
  console.log(`[stack] popped: ${item.type} ${item.cardId ?? item.abilityId ?? ''} (${item.id})`)
  if (next.stack.length === 0) {
    fire('STACK_EMPTY', {})
  }
  return { state: next, item }
}

// resolveTop(state) → GameState
// Pops the top item, applies fizzle rule, then executes all effects in order.
// Fires STACK_ITEM_RESOLVED.
export function resolveTop(state) {
  const { state: afterPop, item } = popStack(state)
  let next = afterPop

  const targets = item.targets ?? []
  const allTargeted = targets.length > 0

  // Fizzle check: if every target is now illegal, spell goes to graveyard with no effect.
  if (allTargeted) {
    const allIllegal = targets.every(t => !isTargetLegal(next, t))
    if (allIllegal) {
      console.log(`[stack] resolveTop: ${item.id} fizzled — all targets illegal`)
      if (item.type === 'spell') {
        next = structuredClone(next)
        next.players[item.controller].graveyard.unshift(item.cardId)
      }
      fire('STACK_ITEM_RESOLVED', { stackItemId: item.id })
      return next
    }

    // Filter out illegal targets — legal ones still get affected.
    item.targets = targets.filter(t => isTargetLegal(next, t))
  }

  // Execute all effects in the item, in order.
  const context = {
    controller: item.controller,
    xValue: item.xValue,
    sourceInstanceId: item.sourceInstanceId,
    targets: item.targets,
  }

  for (const effect of (item.effects ?? [])) {
    next = executeEffect(next, effect, context)
  }

  // Move the card to the graveyard after resolution (instants/sorceries only).
  // Permanent-type spells (creatures, enchantments, artifacts) enter the
  // battlefield via a RETURN_TO_BATTLEFIELD effect in their effects list.
  if (item.type === 'spell' && !isPermanentType(item.cardId)) {
    next = structuredClone(next)
    next.version++
    next.players[item.controller].graveyard.unshift(item.cardId)
    console.log(`[stack] resolveTop: ${item.cardId} → graveyard after resolution`)
  }

  fire('STACK_ITEM_RESOLVED', { stackItemId: item.id })
  console.log(`[stack] resolved: ${item.id}`)
  return next
}

// counterTop(state) → GameState
// Pops the top item, moves it to the graveyard (spell) or removes it (ability),
// fires STACK_ITEM_COUNTERED. Effects do not execute.
export function counterTop(state) {
  const { state: afterPop, item } = popStack(state)
  let next = afterPop

  if (item.type === 'spell') {
    next = structuredClone(next)
    next.version++
    next.players[item.controller].graveyard.unshift(item.cardId)
    console.log(`[stack] counterTop: ${item.cardId} → graveyard (countered)`)
  } else {
    console.log(`[stack] counterTop: ability ${item.id} removed (countered)`)
  }

  fire('STACK_ITEM_COUNTERED', { stackItemId: item.id })
  return next
}
