import crypto from 'crypto'
import { getCard as cardLoaderGetCard } from './cardLoader.js'

export function makeInstanceId() {
  return crypto.randomUUID()
}

function makeInitialManaPool() {
  return { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }
}

function makeInitialPlayerState(slot, deckCards) {
  return {
    slot,
    life: 20,
    hand: [],
    library: [...deckCards],
    graveyard: [],
    exile: [],
    manaPool: makeInitialManaPool(),
    landsPlayedThisTurn: 0,
    maxLandsPerTurn: 1,
    hasDrawnThisTurn: false,
    hasPlayedLandThisTurn: false,
    poisonCounters: 0,
  }
}

function makeInitialCombatState() {
  return {
    declared: false,
    attackers: [],
    blockers: [],
    damageDealtThisCombat: [],
  }
}

function makeInitialTurnState() {
  return {
    spellsCastByPlayer: { p1: 0, p2: 0 },
    creaturesDeadThisTurn: 0,
    creaturesThatDiedThisTurn: [],
    damageTakenByPermanent: {},
    cardsDrawnThisTurn: { p1: 0, p2: 0 },
    attacksThisTurn: 0,
  }
}

export function makeGameState(p1DeckCards, p2DeckCards) {
  return {
    gameId: crypto.randomUUID(),
    version: 0,
    turn: {
      number: 1,
      activePlayer: 'p1',
    },
    phase: 'BEGINNING',
    step: 'UNTAP',
    priority: 'p1',
    stack: [],
    triggers: [],
    players: {
      p1: makeInitialPlayerState('p1', p1DeckCards),
      p2: makeInitialPlayerState('p2', p2DeckCards),
    },
    battlefield: [],
    combat: makeInitialCombatState(),
    turnState: makeInitialTurnState(),
    log: [],
    gameOver: {
      winner: null,
      reason: null,
    },
  }
}

// Selectors

export function getActivePlayer(state) {
  return state.turn.activePlayer
}

export function getOpponent(state, slot) {
  return slot === 'p1' ? 'p2' : 'p1'
}

export function getPermanent(state, instanceId) {
  const permanent = state.battlefield.find(p => p.instanceId === instanceId)
  return permanent
}

export function getCard(cardId) {
  return cardLoaderGetCard(cardId)
}

export function isPlayerTurn(state, slot) {
  return state.turn.activePlayer === slot
}
