// Singleton pub/sub event bus.
// Events fired via fire() are queued, not dispatched immediately.
// drainQueue() dispatches all queued events to registered handlers
// and returns the list of events that fired.

const handlers = new Map()  // eventType → Set<handler>
const queue = []            // { type, payload }[] — pending, not yet dispatched

export function fire(eventType, payload) {
  queue.push({ type: eventType, payload })
  console.log(`[events] queued: ${eventType}`, payload ?? '')
}

export function on(eventType, handler) {
  if (!handlers.has(eventType)) {
    handlers.set(eventType, new Set())
  }
  handlers.get(eventType).add(handler)
}

export function off(eventType, handler) {
  const set = handlers.get(eventType)
  if (set) {
    set.delete(handler)
  }
}

export function drainQueue() {
  const fired = [...queue]
  queue.length = 0
  for (const event of fired) {
    const eventHandlers = handlers.get(event.type)
    if (eventHandlers) {
      for (const handler of eventHandlers) {
        handler(event)
      }
    }
  }
  return fired
}
