import React from 'react'

// Maps a color array to the frame CSS variable.
function getFrameColor(colors) {
  if (!colors || colors.length === 0) return 'var(--frame-A)'
  if (colors.length > 1) return 'var(--frame-M)'
  const map = {
    W: 'var(--frame-W)',
    U: 'var(--frame-U)',
    B: 'var(--frame-B)',
    R: 'var(--frame-R)',
    G: 'var(--frame-G)',
  }
  return map[colors[0]] ?? 'var(--frame-A)'
}

// Renders a styled card face for tokens that have no image.
// Used when card.imageUri is null.
// Props: { card }  — a Card or Token object from the data layer.
export default function TokenFace({ card }) {
  const frameColor = getFrameColor(card.color)

  const typeLine = [
    card.supertypes?.join(' '),
    card.type,
    card.subtypes?.length ? `— ${card.subtypes.join(' ')}` : '',
  ].filter(Boolean).join(' ')

  const hasPT = card.power !== undefined && card.power !== null &&
                card.toughness !== undefined && card.toughness !== null

  // Build a simple rules text from abilities if oracleText is not present.
  const rulesText = card.oracleText ?? ''

  return (
    <div className="token-face">
      <div className="token-face-color-bar" style={{ background: frameColor }} />
      <div className="token-face-name">{card.name}</div>
      <div className="token-face-type">{typeLine}</div>
      {rulesText && (
        <div className="token-face-rules">{rulesText}</div>
      )}
      {hasPT && (
        <div className="token-face-pt">{card.power}/{card.toughness}</div>
      )}
    </div>
  )
}
