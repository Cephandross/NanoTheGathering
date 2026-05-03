import { io } from 'socket.io-client'

// Single Socket.io client instance for the entire application.
// Connect to the same origin the app is served from.
// autoConnect: false — caller must call socket.connect() explicitly.
const socket = io(window.location.origin, {
  autoConnect: false,
  reconnection: false,      // no auto-reconnect; players must reload the page to rejoin
  transports: ['polling'],  // WebSocket upgrade unreliable on hotspot; polling is stable
})

export default socket
