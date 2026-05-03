import './animations.css'

// Creates a temporary DOM element positioned over targetEl, plays the
// named animation class on it, and removes it when done.
//
// text      — the label string to display (e.g. "-3", "+2")
// targetEl  — the DOM element to position over
// cssClass  — one or more CSS classes to apply (space-separated)
export function createFloatingLabel(text, targetEl, cssClass) {
  const label = document.createElement('div')
  label.className = `floating-label ${cssClass}`
  label.textContent = text

  const rect = targetEl.getBoundingClientRect()
  label.style.left = `${rect.left + rect.width / 2 - 20}px`
  label.style.top  = `${rect.top}px`

  document.body.appendChild(label)

  const duration = cssClass.includes('damage') ? 600 : 500
  setTimeout(() => {
    if (label.parentNode) {
      label.parentNode.removeChild(label)
    }
  }, duration)
}

// Listen for ntg:animate events that bubble up from card/player elements.
// gameStore.triggerAnimation() dispatches these. For DAMAGE_FLOAT and
// LIFE_CHANGE we create a floating DOM label instead of relying on a CSS
// class applied to the target element.
document.addEventListener('ntg:animate', (e) => {
  const hint = e.detail

  if (hint.type === 'DAMAGE_FLOAT') {
    createFloatingLabel(`-${hint.amount}`, e.target, 'damage-label')
    return
  }

  if (hint.type === 'LIFE_CHANGE') {
    const amount = hint.amount ?? 0
    const sign = amount > 0 ? '+' : ''
    const cls = amount < 0 ? 'life-label life-label--loss' : 'life-label'
    createFloatingLabel(`${sign}${amount}`, e.target, cls)
  }
})
