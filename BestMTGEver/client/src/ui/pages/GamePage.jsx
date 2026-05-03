import React, { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import useGameStore from '../../store/gameStore.js'
import useDeckStore from '../../store/deckStore.js'
import Battlefield from '../components/Battlefield.jsx'
import Hand from '../components/Hand.jsx'
import InfoBar from '../components/InfoBar.jsx'
import TokenFace from '../components/TokenFace.jsx'
import StackPanel from '../components/StackPanel.jsx'
import PhaseBar from '../components/PhaseBar.jsx'
import GameLog from '../components/GameLog.jsx'
import './GamePage.css'

// ─── Zoom Modal ───────────────────────────────────────────────────────────────

function ZoomModal({ zoomData, onClose }) {
  if (!zoomData) return null
  const { card, permanent } = zoomData

  const typeLine = [
    card.supertypes?.join(' '),
    card.type,
    card.subtypes?.length ? `— ${card.subtypes.join(' ')}` : '',
  ].filter(Boolean).join(' ')

  const hasPT = card.power !== undefined && card.power !== null

  // Effective P/T from counters.
  let effectivePower = card.power
  let effectiveToughness = card.toughness
  if (permanent) {
    const net = (permanent.counters?.plusOnePlusOne ?? 0) - (permanent.counters?.minusOneMinusOne ?? 0)
    if (typeof card.power === 'number') effectivePower = card.power + net
    if (typeof card.toughness === 'number') effectiveToughness = card.toughness + net
  }

  const counters = permanent ? Object.entries(permanent.counters ?? {})
    .filter(([k, v]) => typeof v === 'number' && v > 0 && k !== 'other')
    .map(([k, v]) => `${k}: ${v}`) : []

  return (
    <div className="zoom-modal-backdrop" onClick={onClose} onContextMenu={e => { e.preventDefault(); onClose() }}>
      <div className="zoom-modal" onClick={e => e.stopPropagation()}>
        {card.imageUri
          ? <img src={card.imageUri} className="zoom-card-image" alt={card.name} draggable={false} />
          : <div style={{ width: 280 }}><TokenFace card={card} /></div>
        }
        <div className="zoom-card-details">
          <div className="zoom-card-name">{card.name}</div>
          <div className="zoom-card-type">{typeLine}</div>
          {hasPT && (
            <div className="zoom-card-pt">
              {effectivePower} / {effectiveToughness}
              {(effectivePower !== card.power || effectiveToughness !== card.toughness) && (
                <span style={{ color: 'var(--color-text-secondary)', fontSize: '11px' }}>
                  {' '}(printed {card.power}/{card.toughness})
                </span>
              )}
            </div>
          )}
          {counters.length > 0 && (
            <div className="zoom-card-counters">{counters.join(', ')}</div>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Expand deck entries → flat cardId array for the server ──────────────────

function expandDeckCards(entries) {
  const cards = []
  for (const { cardId, count } of entries) {
    for (let i = 0; i < count; i++) cards.push(cardId)
  }
  return cards
}

// ─── Idle / Waiting State ─────────────────────────────────────────────────────

function GameIdle({ roomDetails, playerSlot, sendAction }) {
  const decks = useDeckStore(s => s.decks)
  const [selectedDeckId, setSelectedDeckId] = useState('')

  const bothConnected  = roomDetails.p1Connected && roomDetails.p2Connected
  const ownDeckReady   = playerSlot === 'p1' ? roomDetails.p1DeckSelected : roomDetails.p2DeckSelected
  const oppDeckReady   = playerSlot === 'p1' ? roomDetails.p2DeckSelected : roomDetails.p1DeckSelected
  const canStart       = bothConnected && roomDetails.p1DeckSelected && roomDetails.p2DeckSelected

  function handleDeckChange(e) {
    const deckId = e.target.value
    setSelectedDeckId(deckId)
    if (!deckId) return
    const deck = decks.find(d => d.id === deckId)
    if (!deck) return
    sendAction('ACTION_SELECT_DECK', {
      deckId:    deck.id,
      deckCards: expandDeckCards(deck.cards),
      format:    deck.format,
    })
  }

  function handleStart() {
    sendAction('ACTION_START_GAME', {})
  }

  return (
    <div className="game-idle">
      <div className="game-idle-panel">
        <div className="game-idle-title">NanoTheGathering</div>

        <div className="game-idle-ip">
          Share: <strong>{window.location.host}</strong>
        </div>

        {/* Connection status */}
        <div className="game-idle-players">
          <div className={`idle-player-row ${roomDetails.p1Connected ? 'idle-player--connected' : ''}`}>
            <span className="idle-player-dot" />
            <span>Player 1{playerSlot === 'p1' ? ' (you)' : ''}</span>
            {roomDetails.p1DeckSelected && <span className="idle-deck-check">deck ✓</span>}
          </div>
          <div className={`idle-player-row ${roomDetails.p2Connected ? 'idle-player--connected' : ''}`}>
            <span className="idle-player-dot" />
            <span>Player 2{playerSlot === 'p2' ? ' (you)' : ''}</span>
            {roomDetails.p2DeckSelected && <span className="idle-deck-check">deck ✓</span>}
          </div>
        </div>

        {/* Deck selector — only shown once a slot is known */}
        {playerSlot && (
          <div className="game-idle-deck-row">
            <select
              className="idle-deck-select"
              value={selectedDeckId}
              onChange={handleDeckChange}
            >
              <option value="">— Select your deck —</option>
              {decks.map(d => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.cards.reduce((s, e) => s + e.count, 0)} cards)
                </option>
              ))}
            </select>
            {decks.length === 0 && (
              <div className="idle-no-decks">No decks saved. Build one in Decks first.</div>
            )}
          </div>
        )}

        <button
          className="btn btn--primary"
          disabled={!canStart}
          onClick={handleStart}
        >
          {!bothConnected
            ? 'Waiting for opponent…'
            : !ownDeckReady
            ? 'Select a deck above'
            : !oppDeckReady
            ? 'Waiting for opponent deck…'
            : 'Start Game'
          }
        </button>
      </div>
    </div>
  )
}

// ─── Finished Overlay ─────────────────────────────────────────────────────────

function FinishedOverlay({ displayState, playerSlot, onRematch, onExit }) {
  const winner = displayState?.gameOver?.winner
  const reason = displayState?.gameOver?.reason ?? ''

  const winnerLabel = winner === playerSlot
    ? 'You win!'
    : winner === 'draw'
    ? 'Draw'
    : 'Opponent wins'

  return (
    <div className="game-finished-overlay">
      <div className="game-finished-panel">
        <div className="game-finished-title">{winnerLabel}</div>
        {reason && <div className="game-finished-reason">{reason.replace(/_/g, ' ')}</div>}
        <div className="game-finished-actions">
          <button className="btn btn--primary" onClick={onRematch}>Rematch</button>
          <button className="btn" onClick={onExit}>Exit</button>
        </div>
      </div>
    </div>
  )
}

// ─── Active Game Board ────────────────────────────────────────────────────────

function ActiveBoard({ displayState, playerSlot, cards, sendAction, pendingPrompt }) {
  const opponentSlot = playerSlot === 'p1' ? 'p2' : 'p1'

  const playerState   = displayState.players[playerSlot]
  const opponentState = displayState.players[opponentSlot]

  const priority = displayState.priority
  const phase = displayState.phase
  const step  = displayState.step

  // Build card objects for own hand from the card map.
  const ownHand = (playerState.hand ?? []).map(cardId => cards[cardId]).filter(Boolean)

  // Permanents split by controller.
  const ownPerms = displayState.battlefield.filter(p => p.controller === playerSlot)
  const oppPerms = displayState.battlefield.filter(p => p.controller === opponentSlot)

  function passP() {
    sendAction('ACTION_PASS_PRIORITY', {})
  }

  function concede() {
    if (confirm('Concede the game?')) {
      sendAction('ACTION_CONCEDE', {})
    }
  }

  return (
    <div className="game-board">
      {/* Main board column */}
      <div className="board-main">
        {/* Opponent info bar */}
        <InfoBar
          player={opponentSlot}
          playerState={opponentState}
          isBottom={false}
          priority={priority}
          phase={phase}
          step={step}
        />

        {/* Opponent hand */}
        <Hand
          cards={opponentState.hand}
          isOpponent={true}
        />

        {/* Opponent battlefield */}
        <Battlefield
          permanents={oppPerms}
          cards={cards}
          isActive={priority === opponentSlot}
        />

        {/* Center strip */}
        <div className="board-center-strip">COMBAT ZONE</div>

        {/* Own battlefield */}
        <Battlefield
          permanents={ownPerms}
          cards={cards}
          isActive={priority === playerSlot}
          onCardClick={(perm) => {
            const card = cards[perm.cardId]
            if (!card) return
            sendAction('ACTION_ACTIVATE_ABILITY', { instanceId: perm.instanceId, abilityIndex: 0 })
          }}
        />

        {/* Own hand */}
        <Hand
          cards={ownHand}
          isOpponent={false}
          onCardClick={(cardId) => {
            // Clicking a hand card sends a cast or play-land action.
            // Server validates legality — client just sends the intent.
            const card = cards[cardId]
            if (!card) return
            if (card.type === 'Land') {
              sendAction('ACTION_PLAY_LAND', { cardId })
            } else {
              sendAction('ACTION_CAST_SPELL', { cardId })
            }
          }}
        />

        {/* Own info bar */}
        <InfoBar
          player={playerSlot}
          playerState={playerState}
          isBottom={true}
          priority={priority}
          phase={phase}
          step={step}
          onPassPriority={passP}
          onConcede={concede}
        />
      </div>

      {/* Sidebar */}
      <div className="board-sidebar">
        <PhaseBar
          phase={displayState.phase}
          step={displayState.step}
          priority={priority}
          playerSlot={playerSlot}
          activePlayer={displayState.turn?.activePlayer}
        />
        <StackPanel
          stack={displayState.stack}
          cards={cards}
          priority={priority}
          playerSlot={playerSlot}
          pendingPrompt={pendingPrompt}
          onPassPriority={passP}
        />
        <GameLog log={displayState.log} />
      </div>
    </div>
  )
}

// ─── GamePage ─────────────────────────────────────────────────────────────────

export default function GamePage() {
  const navigate = useNavigate()

  const displayState    = useGameStore(s => s.displayState)
  const roomState       = useGameStore(s => s.roomState)
  const roomDetails     = useGameStore(s => s.roomDetails)
  const playerSlot      = useGameStore(s => s.playerSlot)
  const sendAction      = useGameStore(s => s.sendAction)
  const pendingPrompt   = useGameStore(s => s.pendingPrompt)

  // Card data fetched from the server's /api/cards endpoint.
  const [cards, setCards] = useState({})

  // Zoom modal state — set by the ntg:zoom DOM event.
  const [zoomData, setZoomData] = useState(null)

  // Fetch card definitions once on mount.
  useEffect(() => {
    fetch('/api/cards')
      .then(r => r.json())
      .then(list => {
        const map = {}
        for (const card of list) map[card.id] = card
        setCards(map)
      })
      .catch(err => console.warn('[GamePage] failed to fetch cards:', err))
  }, [])

  // Listen for zoom events dispatched by Card components.
  useEffect(() => {
    function handleZoom(e) {
      setZoomData(e.detail)
    }
    document.addEventListener('ntg:zoom', handleZoom)
    return () => document.removeEventListener('ntg:zoom', handleZoom)
  }, [])

  function handleRematch() {
    sendAction('ACTION_REMATCH', {})
  }

  function handleExit() {
    navigate('/')
  }

  return (
    <div className="game-page">
      {/* Zoom modal — always present, shown when zoomData is set */}
      {zoomData && (
        <ZoomModal
          zoomData={zoomData}
          onClose={() => setZoomData(null)}
        />
      )}

      {/* Finished overlay — rendered on top of the frozen board */}
      {roomState === 'finished' && displayState && (
        <FinishedOverlay
          displayState={displayState}
          playerSlot={playerSlot}
          onRematch={handleRematch}
          onExit={handleExit}
        />
      )}

      {/* Main content: idle panel or active board */}
      {displayState ? (
        <ActiveBoard
          displayState={displayState}
          playerSlot={playerSlot}
          cards={cards}
          sendAction={sendAction}
          pendingPrompt={pendingPrompt}
        />
      ) : (
        <GameIdle
          roomDetails={roomDetails}
          playerSlot={playerSlot}
          sendAction={sendAction}
        />
      )}
    </div>
  )
}
