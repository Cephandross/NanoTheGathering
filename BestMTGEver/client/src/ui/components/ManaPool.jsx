import React from 'react'
import './ManaPool.css'

const COLORS = ['W', 'U', 'B', 'R', 'G', 'C']

// Props:
//   manaPool — ManaPool object { W, U, B, R, G, C }
export default function ManaPool({ manaPool }) {
  return (
    <div className="mana-pool">
      {COLORS.map(color => {
        const amount = (manaPool ?? {})[color] ?? 0
        const filled = amount > 0
        return (
          <div
            key={color}
            className={`mana-pip mana-pip--${color}${filled ? ' mana-pip--filled' : ''}`}
            title={`${color}: ${amount}`}
          >
            <span className="mana-pip-label">{amount > 1 ? amount : color}</span>
          </div>
        )
      })}
    </div>
  )
}
