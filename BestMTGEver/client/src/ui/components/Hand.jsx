import React from 'react'
import Card from './Card.jsx'
import './Hand.css'

// Props:
//   cards      — for own hand: array of card definition objects (full data)
//               for opponent: { count: N } (hidden information)
//   isOpponent — true = render card backs only
//   onCardClick — (cardId, card) => void  (own hand only)
export default function Hand({ cards, isOpponent = false, onCardClick }) {
  if (isOpponent) {
    // Opponent hand — show card backs.
    const count = typeof cards === 'object' && !Array.isArray(cards)
      ? (cards.count ?? 0)
      : (cards?.length ?? 0)

    return (
      <div className="hand">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="card-back">
            <div className="card-back-inner">
              <div className="card-back-logo">NTG</div>
            </div>
          </div>
        ))}
      </div>
    )
  }

  // Own hand — show full cards.
  const cardArray = Array.isArray(cards) ? cards : []

  return (
    <div className="hand">
      {cardArray.map((card, i) => (
        <Card
          key={card.id + '-' + i}
          permanent={null}
          card={card}
          size="hand"
          onClick={() => onCardClick && onCardClick(card.id, card)}
        />
      ))}
    </div>
  )
}
