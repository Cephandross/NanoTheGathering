import { makeGameState as makeRealGameState, makeInstanceId } from './gameState.js'

// Deep merge: plain objects are merged recursively.
// Arrays and primitives from source replace target wholesale.
function deepMerge(target, source) {
  const result = structuredClone(target)
  for (const key of Object.keys(source)) {
    const srcVal = source[key]
    const tgtVal = result[key]
    const srcIsPlainObject = srcVal !== null && typeof srcVal === 'object' && !Array.isArray(srcVal)
    const tgtIsPlainObject = tgtVal !== null && typeof tgtVal === 'object' && !Array.isArray(tgtVal)

    if (srcIsPlainObject && tgtIsPlainObject) {
      result[key] = deepMerge(tgtVal, srcVal)
    } else {
      result[key] = structuredClone(srcVal)
    }
  }
  return result
}

const DUMMY_LIBRARY = Array.from({ length: 60 }, (_, i) => `dummy_card_${i}`)

export function makeGameState(overrides = {}) {
  const base = makeRealGameState([...DUMMY_LIBRARY], [...DUMMY_LIBRARY])
  return deepMerge(base, overrides)
}

export function makePermanent(cardId, overrides = {}) {
  const base = {
    instanceId: makeInstanceId(),
    cardId,
    controller: 'p1',
    owner: 'p1',
    tapped: false,
    faceDown: false,
    summoningSick: true,
    damage: 0,
    counters: {
      plusOnePlusOne: 0,
      minusOneMinusOne: 0,
      loyalty: 0,
      charge: 0,
      relentless: 0,
      year: 0,
      other: {},
    },
    attachments: [],
    modifiers: [],
    abilities: [],
    flags: {
      slumbered: false,
      bit: false,
      mustAttack: false,
      cantAttack: false,
      cantBlock: false,
      mustBeBlocked: false,
      phased: false,
      isToken: false,
    },
  }
  return deepMerge(base, overrides)
}

export function makePlayer(slot, overrides = {}) {
  const base = {
    slot,
    life: 20,
    hand: [],
    library: [...DUMMY_LIBRARY],
    graveyard: [],
    exile: [],
    manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
    landsPlayedThisTurn: 0,
    maxLandsPerTurn: 1,
    hasDrawnThisTurn: false,
    hasPlayedLandThisTurn: false,
    poisonCounters: 0,
  }
  return deepMerge(base, overrides)
}
