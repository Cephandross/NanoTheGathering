import React from 'react'
import Card from './Card.jsx'
import './Battlefield.css'

// Groups land permanents by cardId for stacked display (§22.5).
// Returns an array of groups: [{ cardId, instances: [permanent, ...] }]
function groupLands(permanents) {
  const groups = new Map()

  for (const perm of permanents) {
    const existing = groups.get(perm.cardId)
    if (existing) {
      existing.push(perm)
    } else {
      groups.set(perm.cardId, [perm])
    }
  }

  return Array.from(groups.entries()).map(([cardId, instances]) => ({
    cardId,
    instances,
  }))
}

// Renders a single land stack (1–3 visible cards + count badge if more).
function LandStack({ group, cards, onCardClick }) {
  const { instances } = group
  const card = cards[group.cardId]

  if (!card) return null

  // Show up to 3 instances visually; show a count badge if there are more.
  const visible = instances.slice(0, 3)
  const count = instances.length

  // Stack is "tapped" if the front card is tapped — visual simplification.
  const anyTapped = instances.some(p => p.tapped)

  return (
    <div className={`land-stack ${anyTapped ? 'stack-tapped' : ''}`}>
      {visible.map(perm => (
        <Card
          key={perm.instanceId}
          permanent={perm}
          card={card}
          size="battlefield"
          onClick={() => onCardClick && onCardClick(perm)}
        />
      ))}
      {count > 1 && (
        <div className="land-stack-count">×{count}</div>
      )}
    </div>
  )
}

// Props:
//   permanents — array of Permanent objects controlled by this player
//   cards      — map of cardId → Card definition
//   isActive   — true when this player currently has priority
//   onCardClick — (permanent) => void
export default function Battlefield({ permanents = [], cards = {}, isActive = false, onCardClick }) {
  // Separate lands from non-lands.
  const nonLands = permanents.filter(p => {
    const card = cards[p.cardId]
    return card && card.type !== 'Land'
  })

  const lands = permanents.filter(p => {
    const card = cards[p.cardId]
    return card && card.type === 'Land'
  })

  const landGroups = groupLands(lands)

  return (
    <div className={`battlefield ${isActive ? 'priority-active' : ''}`}>
      {/* Non-land permanents row */}
      <div className="battlefield-row">
        {nonLands.length === 0 && (
          <span className="battlefield-label">No permanents</span>
        )}
        {nonLands.map(perm => {
          const card = cards[perm.cardId]
          if (!card) return null
          return (
            <Card
              key={perm.instanceId}
              permanent={perm}
              card={card}
              size="battlefield"
              onClick={() => onCardClick && onCardClick(perm)}
            />
          )
        })}
      </div>

      {/* Lands row */}
      <div className="battlefield-row battlefield-row--lands">
        {landGroups.length === 0 && (
          <span className="battlefield-label">No lands</span>
        )}
        {landGroups.map(group => (
          <LandStack
            key={group.cardId}
            group={group}
            cards={cards}
            onCardClick={onCardClick}
          />
        ))}
      </div>
    </div>
  )
}
