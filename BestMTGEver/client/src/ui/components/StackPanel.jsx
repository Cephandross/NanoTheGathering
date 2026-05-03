import React from 'react'
import './StackPanel.css'

export default function StackPanel({ stack, cards, priority, playerSlot, pendingPrompt, onPassPriority }) {
  const hasPriority = priority === playerSlot

  return (
    <div className="stack-panel">
      <div className="stack-panel-title">Stack</div>
      <div className="stack-items">
        {stack.length === 0 && (
          <div className="stack-empty">Empty</div>
        )}
        {stack.map((item, idx) => {
          const card = cards[item.cardId]
          const isTop = idx === 0
          const hasPrompt = pendingPrompt?.stackItemId === item.id
          return (
            <div
              key={item.id}
              className={`stack-item${isTop ? ' stack-item--top' : ''}${hasPrompt ? ' stack-item--prompt' : ''}`}
              data-instance-id={item.id}
            >
              <div className="stack-item-name">{card?.name ?? item.cardId}</div>
              {card?.type && <div className="stack-item-type">{card.type}</div>}
              <div className="stack-item-meta">{item.controller}</div>
            </div>
          )
        })}
      </div>
      <button
        className="btn stack-pass-btn"
        onClick={onPassPriority}
        disabled={!hasPriority}
      >
        Pass Priority
      </button>
    </div>
  )
}
