// buildAnimationHints(firedEvents, prevState, nextState) → AnimationHint[]
// Pure function. Maps GameEvent types to AnimationHint objects per §27.4.
// Called by gameServer.js after every engine action to drive client animations.
export function buildAnimationHints(firedEvents, prevState, nextState) {
  const hints = []

  for (const event of firedEvents) {
    const { type, payload } = event

    switch (type) {
      case 'CARD_DRAWN':
        hints.push({
          type: 'CARD_DRAW',
          duration: 350,
          player: payload.player,
          cardId: payload.cardId,
        })
        break

      case 'SPELL_CAST':
        hints.push({
          type: 'CARD_CAST',
          duration: 400,
          cardId: payload.cardId,
          player: payload.controller,
        })
        hints.push({
          type: 'STACK_PUSH',
          duration: 250,
          cardId: payload.cardId,
        })
        break

      case 'ABILITY_ACTIVATED':
      case 'ABILITY_TRIGGERED':
        hints.push({
          type: 'STACK_PUSH',
          duration: 250,
          cardId: payload.cardId,
          instanceId: payload.instanceId,
        })
        break

      case 'STACK_ITEM_RESOLVED':
        hints.push({
          type: 'STACK_RESOLVE',
          duration: 300,
        })
        break

      case 'PERMANENT_TAPPED':
        hints.push({
          type: 'CARD_TAP',
          duration: 200,
          instanceId: payload.instanceId,
        })
        break

      case 'PERMANENT_UNTAPPED':
        hints.push({
          type: 'CARD_UNTAP',
          duration: 200,
          instanceId: payload.instanceId,
        })
        break

      case 'PERMANENT_ENTERED':
        hints.push({
          type: 'PERMANENT_ENTERS',
          duration: 400,
          instanceId: payload.instanceId,
          cardId: payload.cardId,
        })
        break

      case 'CREATURE_DIED':
      case 'PERMANENT_DESTROYED':
      case 'PERMANENT_SACRIFICED':
        hints.push({
          type: 'PERMANENT_DIES',
          duration: 500,
          instanceId: payload.instanceId,
        })
        break

      case 'CARD_EXILED':
        if (payload.instanceId) {
          hints.push({
            type: 'PERMANENT_EXILES',
            duration: 400,
            instanceId: payload.instanceId,
          })
        }
        break

      case 'COMBAT_DAMAGE_DEALT':
        hints.push({
          type: 'DAMAGE_FLOAT',
          duration: 600,
          amount: payload.amount,
          instanceId: payload.targetInstanceId ?? null,
          player: payload.targetPlayer ?? null,
        })
        break

      case 'LIFE_GAINED':
        hints.push({
          type: 'LIFE_CHANGE',
          duration: 500,
          player: payload.player,
          amount: payload.amount,
        })
        break

      case 'LIFE_LOST':
        hints.push({
          type: 'LIFE_CHANGE',
          duration: 500,
          player: payload.player,
          amount: -payload.amount,
        })
        break

      case 'COUNTER_ADDED':
        hints.push({
          type: 'COUNTER_ADD',
          duration: 300,
          instanceId: payload.instanceId,
        })
        break

      default:
        break
    }
  }

  return hints
}
