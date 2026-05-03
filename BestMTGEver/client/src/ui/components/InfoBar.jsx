import React from 'react'
import './InfoBar.css'

const MANA_COLORS = ['W', 'U', 'B', 'R', 'G', 'C']

// Renders mana pip circles for a player's current mana pool.
function ManaPoolDisplay({ manaPool }) {
  if (!manaPool) return null

  const pips = []
  for (const color of MANA_COLORS) {
    const amount = manaPool[color] ?? 0
    if (amount === 0) {
      // Show one empty placeholder pip per color
      pips.push(
        <div key={color} className="mana-pip mana-pip--empty" title={color}>
          {color}
        </div>
      )
    } else {
      // Show filled pip with amount if > 1
      pips.push(
        <div key={color} className={`mana-pip mana-pip--${color}`} title={`${amount} ${color}`}>
          {amount > 1 ? amount : color}
        </div>
      )
    }
  }

  return <div className="info-bar-mana">{pips}</div>
}

// Props:
//   player      — "p1" | "p2"
//   playerState — PlayerState object from displayState
//   isBottom    — true for the bottom (own) info bar
//   priority    — current priority holder ("p1" | "p2")
//   phase       — current phase string
//   step        — current step string
//   onPassPriority — () => void
//   onConcede      — () => void
export default function InfoBar({
  player,
  playerState,
  isBottom = false,
  priority,
  phase,
  step,
  onPassPriority,
  onConcede,
}) {
  if (!playerState) return null

  const hasPriority = priority === player
  const life = playerState.life ?? 20
  const manaPool = playerState.manaPool
  const libraryCount = typeof playerState.library === 'object' && !Array.isArray(playerState.library)
    ? playerState.library.count ?? 0
    : playerState.library?.length ?? 0
  const graveyardCount = playerState.graveyard?.length ?? 0
  const exileCount = playerState.exile?.length ?? 0

  const phaseLabel = phase && step && step !== 'NONE'
    ? `${phase} — ${step.replace(/_/g, ' ')}`
    : phase ?? ''

  return (
    <div
      className={`info-bar ${isBottom ? 'info-bar--bottom' : ''}`}
      data-player={player}
    >
      {/* Slot label */}
      <div className="info-bar-slot">{player.toUpperCase()}</div>

      {/* Life total */}
      <div className={`info-bar-life ${life <= 5 ? 'life-low' : ''}`}>
        {life}
      </div>

      {/* Mana pool */}
      <ManaPoolDisplay manaPool={manaPool} />

      {/* Zone counts */}
      <div className="info-bar-zones">
        <div className="zone-count">
          <span className="zone-count-label">Library</span>
          <span className="zone-count-value">{libraryCount}</span>
        </div>
        <div className="zone-count">
          <span className="zone-count-label">Grave</span>
          <span className="zone-count-value">{graveyardCount}</span>
        </div>
        <div className="zone-count">
          <span className="zone-count-label">Exile</span>
          <span className="zone-count-value">{exileCount}</span>
        </div>
      </div>

      {/* Bottom bar extras — phase label, pass priority, concede */}
      {isBottom && (
        <>
          <div className="info-bar-phase">{phaseLabel}</div>
          <div className="info-bar-actions">
            <button
              className="btn"
              onClick={onPassPriority}
              disabled={!hasPriority}
            >
              Pass Priority
            </button>
            {onConcede && (
              <button className="btn" onClick={onConcede}>
                Concede
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
