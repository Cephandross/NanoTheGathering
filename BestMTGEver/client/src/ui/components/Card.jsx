import React, { useState } from 'react'
import TokenFace from './TokenFace.jsx'
import './Card.css'

// Computes effective power/toughness from counters and modifiers.
// Returns { power, toughness } as numbers.
function getEffectivePT(card, permanent) {
  const basePower = typeof card.power === 'number' ? card.power : null
  const baseToughness = typeof card.toughness === 'number' ? card.toughness : null

  if (basePower === null || baseToughness === null) return null

  const plus = permanent.counters?.plusOnePlusOne ?? 0
  const minus = permanent.counters?.minusOneMinusOne ?? 0
  const net = plus - minus

  let power = basePower + net
  let toughness = baseToughness + net

  for (const mod of permanent.modifiers ?? []) {
    if (mod.type === 'power' || mod.type === 'both') {
      power += mod.value ?? 0
    }
    if (mod.type === 'toughness' || mod.type === 'both') {
      toughness += mod.value ?? 0
    }
  }

  return { power, toughness }
}

// Returns true if the effective P/T differs from the card's printed P/T.
function isPTModified(card, permanent) {
  const eff = getEffectivePT(card, permanent)
  if (!eff) return false
  return eff.power !== card.power || eff.toughness !== card.toughness
}

// Collect all counter types that are non-zero.
function getNonZeroCounters(permanent) {
  const result = []
  const c = permanent.counters ?? {}

  if (c.plusOnePlusOne > 0)   result.push({ type: '+1/+1',     value: c.plusOnePlusOne })
  if (c.minusOneMinusOne > 0) result.push({ type: '-1/-1',     value: c.minusOneMinusOne })
  if (c.loyalty > 0)          result.push({ type: 'loyalty',   value: c.loyalty })
  if (c.charge > 0)           result.push({ type: 'charge',    value: c.charge })
  if (c.relentless > 0)       result.push({ type: 'relentless',value: c.relentless })
  if (c.year > 0)             result.push({ type: 'year',      value: c.year })

  for (const [key, val] of Object.entries(c.other ?? {})) {
    if (val > 0) result.push({ type: key, value: val })
  }

  return result
}

// Collect keyword badges from modifiers (only temporary keyword grants).
function getKeywordBadges(permanent) {
  return (permanent.modifiers ?? []).filter(
    m => m.type === 'keyword_grant' &&
         (m.expires === 'end_of_turn' || m.expires === 'end_of_combat')
  )
}

// Emit a zoom event so GamePage can handle it (decoupled via DOM event).
function emitZoom(card, permanent) {
  document.dispatchEvent(new CustomEvent('ntg:zoom', { detail: { card, permanent } }))
}

// Props:
//   permanent — Permanent object from game state (may be null for hand cards)
//   card      — Card definition object
//   onClick   — click handler
//   size      — "battlefield" | "hand" | "gallery"
export default function Card({ permanent, card, onClick, size = 'battlefield' }) {
  const [imgError, setImgError] = useState(false)

  if (!card) return null

  const tapped = permanent?.tapped ?? false
  const slumbered = permanent?.flags?.slumbered ?? false
  const hasTriggerOnStack = permanent?.flags?._hasTriggerOnStack ?? false
  const isToken = permanent?.flags?.isToken ?? false

  const counters = permanent ? getNonZeroCounters(permanent) : []
  const kwBadges = permanent ? getKeywordBadges(permanent) : []

  const showPTOverlay = permanent ? isPTModified(card, permanent) : false
  const effPT = showPTOverlay ? getEffectivePT(card, permanent) : null

  // Max 3 badges — collapse the rest.
  const visibleBadges = kwBadges.slice(0, 3)
  const overflowCount = kwBadges.length - visibleBadges.length

  const wrapperClass = [
    'card-wrapper',
    `card--${size}`,
    tapped ? 'tapped' : '',
    slumbered ? 'slumbered' : '',
    hasTriggerOnStack ? 'has-trigger-on-stack' : '',
    isToken ? 'token' : '',
  ].filter(Boolean).join(' ')

  function handleRightClick(e) {
    e.preventDefault()
    emitZoom(card, permanent)
  }

  const useTokenFace = !card.imageUri || imgError

  return (
    <div
      className={wrapperClass}
      data-instance-id={permanent?.instanceId}
      onClick={onClick}
      onContextMenu={handleRightClick}
    >
      {useTokenFace
        ? <TokenFace card={card} />
        : (
          <img
            src={card.imageUri}
            className="card-image"
            alt={card.name}
            draggable={false}
            onError={() => setImgError(true)}
          />
        )
      }

      <div className="card-overlays">
        {/* Counter badges */}
        {counters.map((counter, i) => (
          <div
            key={counter.type}
            className="counter-badge"
            data-counter-type={counter.type}
            style={i > 0 ? { top: `${-7 + i * 25}px` } : undefined}
          >
            {counter.type === '+1/+1' ? `+${counter.value}` : counter.value}
          </div>
        ))}

        {/* P/T overlay — only when modified */}
        {showPTOverlay && effPT && (
          <div className="pt-overlay">
            {effPT.power} / {effPT.toughness}
          </div>
        )}

        {/* Keyword badges */}
        {(visibleBadges.length > 0 || overflowCount > 0) && (
          <div className="kw-badges">
            {visibleBadges.map(mod => {
              const cls = mod.keyword === 'indestructible'
                ? 'kwbadge kwbadge--indestructible'
                : mod.keyword === 'slumber-active' || slumbered
                  ? 'kwbadge kwbadge--slumber'
                  : 'kwbadge'
              return (
                <span key={mod.keyword + mod.sourceId} className={cls}>
                  {mod.keyword}
                </span>
              )
            })}
            {overflowCount > 0 && (
              <span className="kwbadge kwbadge--overflow">+{overflowCount} more</span>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
