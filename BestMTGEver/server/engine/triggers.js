import crypto from 'crypto'
import { on } from './events.js'
import { pushStack } from './stack.js'
import { getCard } from './cardLoader.js'

function tryGetCard(cardId) {
  try { return getCard(cardId) } catch { return null }
}

// Module-level pending queue. Event handlers push here; drainTriggerQueue consumes.
// This is intentionally mutable — it bridges the immutable state model and the
// event bus (which cannot pass state into handlers).
const pendingQueue = []

// Internal trigger registry: EventType → [{ cardId, abilityIndex, condition, effects }]
const registry = new Map()

// registerHandler(eventType, handler)
// Adds a trigger condition function to the event bus for a given event type.
// handler: (event) → void  (pushes to pendingQueue when condition met)
function registerHandler(eventType, handler) {
  on(eventType, handler)
}

// registerCardTriggers(cardId, abilities)
// Called for each card with triggered abilities. Registers event bus handlers
// that push PendingTriggers to pendingQueue when conditions are met.
// Abilities that reference game state (like "if you control a Dog") cannot be
// fully evaluated here — drainTriggerQueue validates them at drain time.
export function registerCardTriggers(cardId, abilities) {
  if (!abilities || abilities.length === 0) return

  for (let i = 0; i < abilities.length; i++) {
    const ability = abilities[i]
    if (!ability || ability.type !== 'triggered') continue

    const abilityIndex = i
    const triggerEvent = ability.trigger
    if (!triggerEvent) continue

    registerHandler(triggerEvent, (event) => {
      pendingQueue.push({
        cardId,
        abilityIndex,
        sourceEvent: event,
        effects: ability.effects ?? [],
      })
      console.log(`[triggers] queued: ${cardId} ability[${abilityIndex}] (on ${triggerEvent})`)
    })
  }
}

// Built-in prowess trigger: fires on SPELL_CAST for noncreature spells.
// Queues a MODIFY_STATS effect on each prowess creature the caster controls.
registerHandler('SPELL_CAST', (event) => {
  // We only have the event payload here — state validation happens in drainTriggerQueue.
  // Mark this as a prowess check event so drainTriggerQueue can handle it.
  pendingQueue.push({
    cardId: '__prowess__',
    abilityIndex: -1,
    sourceEvent: event,
    effects: [],  // effects computed at drain time from battlefield
    isProwess: true,
    caster: event.payload?.controller,
  })
})

// drainTriggerQueue(state) → GameState
// Called when a player would receive priority (after SBAs, before priority grant).
// Takes all items in pendingQueue, validates them against the current state,
// orders them APNAP, creates StackItems, and pushes to state.stack[].
// Returns the new state with triggers on the stack.
export function drainTriggerQueue(state) {
  if (pendingQueue.length === 0) return state

  const drained = [...pendingQueue]
  pendingQueue.length = 0

  const activePlayer = state.turn.activePlayer
  const nonActivePlayer = activePlayer === 'p1' ? 'p2' : 'p1'

  // Build validated StackItems for each pending trigger.
  const items = []

  for (const pending of drained) {
    if (pending.isProwess) {
      // Prowess: fire on noncreature spells cast by the caster.
      const caster = pending.caster
      if (!caster) continue

      // Check if the cast spell is a noncreature spell.
      const castCardId = pending.sourceEvent?.payload?.cardId
      if (castCardId) {
        const castCard = tryGetCard(castCardId)
        if (!castCard || castCard.type === 'Creature') continue  // skip creature spells
      }

      // Find all prowess creatures controlled by the caster.
      const prowessCreatures = state.battlefield.filter(p => {
        if (p.controller !== caster) return false
        return p.abilities.includes('prowess')
      })

      for (const perm of prowessCreatures) {
        const item = {
          id: crypto.randomUUID(),
          type: 'ability',
          cardId: perm.cardId,
          sourceInstanceId: perm.instanceId,
          controller: caster,
          targets: [],
          xValue: 0,
          effects: [{
            type: 'MODIFY_STATS',
            target: { type: 'permanent', instanceId: perm.instanceId },
            powerMod: 1,
            toughnessMod: 1,
            expires: 'end_of_turn',
          }],
        }
        items.push({ item, controller: caster })
        console.log(`[triggers] prowess: ${perm.cardId} (${perm.instanceId}) gets +1/+1`)
      }
      continue
    }

    // Regular card trigger: validate that source permanent is on the battlefield.
    const { cardId, abilityIndex, sourceEvent, effects } = pending

    // Find instances of this card on the battlefield that could be the trigger source.
    const sourcePermanents = state.battlefield.filter(p => p.cardId === cardId)

    if (sourcePermanents.length === 0) {
      console.log(`[triggers] skipped: ${cardId} ability[${abilityIndex}] — not on battlefield`)
      continue
    }

    // Each copy of the card on the battlefield triggers independently.
    for (const sourcePerm of sourcePermanents) {
      const item = {
        id: crypto.randomUUID(),
        type: 'ability',
        cardId,
        sourceInstanceId: sourcePerm.instanceId,
        controller: sourcePerm.controller,
        targets: [],
        xValue: 0,
        effects: effects ?? [],
        sourceEvent,
      }
      items.push({ item, controller: sourcePerm.controller })
      console.log(`[triggers] validated: ${cardId} ability[${abilityIndex}] (${sourcePerm.instanceId})`)
    }
  }

  if (items.length === 0) return state

  // APNAP ordering: active player's triggers first, non-active second.
  // Within each group, order is as they appear in items (already in event order).
  const activeItems = items.filter(i => i.controller === activePlayer).map(i => i.item)
  const nonActiveItems = items.filter(i => i.controller === nonActivePlayer).map(i => i.item)
  const ordered = [...activeItems, ...nonActiveItems]

  // Push all StackItems onto the stack (LIFO — last pushed resolves first).
  let next = state
  for (const item of ordered) {
    next = pushStack(next, item)
    console.log(`[triggers] pushed to stack: ${item.cardId} (${item.id})`)
  }

  return next
}

// clearPendingQueue() — used in tests to reset state between runs.
export function clearPendingQueue() {
  pendingQueue.length = 0
}

// getPendingCount() — used in tests to inspect the queue before draining.
export function getPendingCount() {
  return pendingQueue.length
}
