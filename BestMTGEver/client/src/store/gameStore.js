import { create } from 'zustand'
import socket from '../socket.js'

// Delay helper used by the animation queue runner.
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

// Adds/removes a CSS class on the element with the matching data-instance-id,
// or a player-specific element (data-player). Fires a DOM event so animation
// CSS can kick in.
function triggerAnimation(hint) {
  let el = null

  if (hint.instanceId) {
    el = document.querySelector(`[data-instance-id="${hint.instanceId}"]`)
  } else if (hint.player) {
    el = document.querySelector(`[data-player="${hint.player}"]`)
  }

  if (!el) return

  // Map AnimationType → CSS class name
  const classMap = {
    CARD_DRAW:        'anim-card-draw',
    CARD_CAST:        'anim-card-cast',
    CARD_TAP:         'anim-card-tap',
    CARD_UNTAP:       'anim-card-untap',
    PERMANENT_ENTERS: 'anim-permanent-enters',
    PERMANENT_DIES:   'anim-permanent-dies',
    PERMANENT_EXILES: 'anim-permanent-exiles',
    DAMAGE_FLOAT:     'anim-damage-float',
    LIFE_CHANGE:      'anim-life-change',
    STACK_PUSH:       'anim-stack-push',
    STACK_RESOLVE:    'anim-stack-resolve',
    COUNTER_ADD:      'anim-counter-add',
  }

  const cls = classMap[hint.type]
  if (!cls) return

  el.classList.add(cls)
  setTimeout(() => el.classList.remove(cls), hint.duration)

  // Also dispatch a custom event for components that need to react to it.
  el.dispatchEvent(new CustomEvent('ntg:animate', { detail: hint, bubbles: true }))
}

// Runs the animation queue, then snaps displayState to pendingState.
// Uses set/get from the Zustand store closure.
async function runAnimationQueue(set, get) {
  set({ isAnimating: true })

  const queue = get().animationQueue
  for (const hint of queue) {
    // If a new state arrived mid-animation, stop and snap immediately.
    if (get().animationQueue !== queue) break
    triggerAnimation(hint)
    await delay(hint.duration)
  }

  // Snap to the final state.
  const pending = get().pendingState
  if (pending !== null) {
    set({
      displayState: pending,
      pendingState: null,
      animationQueue: [],
      isAnimating: false,
    })
  } else {
    set({ isAnimating: false })
  }
}

const useGameStore = create((set, get) => ({
  // What is currently rendered on screen.
  displayState: null,
  // Received from server but not yet applied (waiting for animations).
  pendingState: null,
  animationQueue: [],
  isAnimating: false,

  // Connection and room metadata.
  playerSlot: null,
  roomState: 'idle',
  roomDetails: {
    p1Connected: false,
    p2Connected: false,
    p1DeckSelected: false,
    p2DeckSelected: false,
  },
  pendingPrompt: null,
  connectionStatus: 'disconnected',

  // Called when GAME_STATE_UPDATE arrives.
  onStateUpdate: (msg) => {
    const isAnimating = get().isAnimating
    // Overwrite pending state — newer state supersedes any pending one.
    set({ pendingState: msg.state, animationQueue: msg.animations ?? [] })
    if (!isAnimating) {
      runAnimationQueue(set, get)
    }
  },

  onPrompt: (prompt) => set({ pendingPrompt: prompt }),

  onGameOver: () => set({ roomState: 'finished' }),

  clearPrompt: () => set({ pendingPrompt: null }),

  // Emit a game action to the server.
  sendAction: (type, payload = {}) => {
    socket.emit(type, payload)
  },
}))

// Wire socket events to store handlers.
// Called once at startup from main.jsx.
export function connectStore() {
  socket.on('connect', () => {
    useGameStore.setState({ connectionStatus: 'connected' })
  })

  socket.on('disconnect', () => {
    useGameStore.setState({ connectionStatus: 'disconnected' })
  })

  socket.on('connect_error', () => {
    useGameStore.setState({ connectionStatus: 'disconnected' })
  })

  socket.on('PLAYER_ASSIGNED', (payload) => {
    useGameStore.setState({ playerSlot: payload.playerSlot })
  })

  socket.on('ROOM_STATE', (payload) => {
    useGameStore.setState({
      roomState: payload.roomState,
      roomDetails: {
        p1Connected:    payload.p1Connected    ?? false,
        p2Connected:    payload.p2Connected    ?? false,
        p1DeckSelected: payload.p1DeckSelected ?? false,
        p2DeckSelected: payload.p2DeckSelected ?? false,
      },
    })
  })

  socket.on('GAME_STATE_UPDATE', (msg) => {
    useGameStore.getState().onStateUpdate(msg)
  })

  socket.on('GAME_OVER', (result) => {
    useGameStore.getState().onGameOver(result)
  })

  // Prompts — store them so GamePage can render them.
  const promptEvents = [
    'PROMPT_MULLIGAN',
    'PROMPT_CHOOSE_TARGET',
    'PROMPT_CHOOSE_MODAL',
    'PROMPT_CHOOSE_SACRIFICE',
    'PROMPT_SEARCH_LIBRARY',
    'PROMPT_SLUMBER_CHOICE',
    'PROMPT_BITE_CHOICE',
    'PROMPT_CHOOSE_ORDER',
  ]
  for (const eventName of promptEvents) {
    socket.on(eventName, (payload) => {
      useGameStore.getState().onPrompt({ type: eventName, ...payload })
    })
  }

  socket.on('ACTION_REJECTED', (payload) => {
    console.warn('[gameStore] action rejected:', payload.reason)
    // Toast listens for this via a store subscription — store it as a prompt.
    useGameStore.setState({ pendingPrompt: { type: 'ACTION_REJECTED', ...payload } })
  })

  socket.on('SERVER_ERROR', (payload) => {
    console.error('[gameStore] server error:', payload.message)
  })

  // Initiate the socket connection.
  useGameStore.setState({ connectionStatus: 'connecting' })
  socket.connect()
}

export default useGameStore
