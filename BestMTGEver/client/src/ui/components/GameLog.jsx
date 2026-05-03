import React from 'react'
import './GameLog.css'

// Props:
//   log — string[] from displayState.log (append-only, oldest first)
export default function GameLog({ log }) {
  // Show last 20 entries, newest at top
  const entries = (log ?? []).slice(-20).reverse()

  return (
    <div className="game-log">
      <div className="game-log-title">Log</div>
      <div className="game-log-entries">
        {entries.length === 0 && (
          <div className="game-log-empty">No events yet</div>
        )}
        {entries.map((entry, i) => (
          <div key={i} className="game-log-entry">{entry}</div>
        ))}
      </div>
    </div>
  )
}
