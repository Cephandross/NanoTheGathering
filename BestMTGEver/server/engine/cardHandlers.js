import { executeEffect } from './effects.js'
import { fire, on } from './events.js'
import { getCard } from './cardLoader.js'

function tryGetCard(cardId) {
  try { return getCard(cardId) } catch { return null }
}

// handlers: Record<cardId, CardHandler>
// Each CardHandler implements only the hooks it needs.
// Hooks: onResolve, onTrigger, onETB, onLeavesBattlefield, customCombatHook
export const handlers = {

  // ── nano_the_good_years ─────────────────────────────────────────────────────
  // Year counters are added declaratively. When year count reaches 7, sacrifice
  // this and create the In Memory token.
  'nano_the_good_years': {
    onTrigger(state, trigger, event) {
      const perm = state.battlefield.find(p => p.instanceId === trigger.sourceInstanceId)
      if (!perm) return state
      if (perm.counters.year < 7) return state

      let next = executeEffect(state, {
        type: 'DESTROY_PERMANENT',
        target: { type: 'permanent', instanceId: perm.instanceId },
      }, { controller: perm.controller })

      next = executeEffect(next, {
        type: 'CREATE_TOKEN',
        tokenId: 'token_in_memory',
        controller: 'controller',
        count: 1,
      }, { controller: perm.controller })

      console.log('[cardHandlers] nano_the_good_years: year counters reached 7 — In Memory created')
      return next
    },
  },

  // ── nano_separation_anxiety ─────────────────────────────────────────────────
  // When a permanent leaves the battlefield, deal damage equal to its power
  // to any target. Power is captured in sourceEvent at leave time.
  'nano_separation_anxiety': {
    onTrigger(state, trigger, event) {
      const power = event?.power ?? event?.payload?.power ?? 0
      if (power <= 0) {
        console.log('[cardHandlers] nano_separation_anxiety: power 0 — no damage')
        return state
      }

      const target = trigger.targets?.[0]
      if (!target) {
        console.log('[cardHandlers] nano_separation_anxiety: no target — fizzled')
        return state
      }

      console.log(`[cardHandlers] nano_separation_anxiety: dealing ${power} damage`)
      return executeEffect(state, {
        type: 'DEAL_DAMAGE',
        amount: power,
        source: trigger.sourceInstanceId,
        target,
      }, { controller: trigger.controller })
    },
  },

  // ── nano_overprotective ─────────────────────────────────────────────────────
  // When controller would take damage from a single source (≥ any amount),
  // redirect it to a Dog they control. Controller must choose which Dog.
  // Fires PROMPT_CHOOSE_DOG event; actual redirection happens when
  // ACTION_CHOOSE_DOG is received by the server.
  'nano_overprotective': {
    onTrigger(state, trigger, event) {
      const controller = trigger.controller
      const damageAmount = event?.payload?.amount ?? 0
      const sourceCardId = event?.payload?.sourceCardId

      const dogs = state.battlefield.filter(p => {
        if (p.controller !== controller) return false
        const card = tryGetCard(p.cardId)
        return card?.subtypes?.includes('Dog')
      })

      if (dogs.length === 0) {
        console.log('[cardHandlers] nano_overprotective: no Dogs to redirect to')
        return state
      }

      // Prompt controller to choose which Dog absorbs the damage
      fire('PROMPT_CHOOSE_DOG', {
        controller,
        reason: 'overprotective_redirect',
        damageAmount,
        sourceCardId,
        dogInstanceIds: dogs.map(d => d.instanceId),
      })
      console.log(`[cardHandlers] nano_overprotective: prompting ${controller} to choose Dog`)
      return state
    },
  },

  // ── nano_the_pack_remembers ─────────────────────────────────────────────────
  // When a Dog the controller owns dies, exile it instead with permission to
  // cast it for an additional {C} generic mana.
  'nano_the_pack_remembers': {
    onTrigger(state, trigger, event) {
      const controller = trigger.controller
      const deadCardId = event?.cardId ?? event?.payload?.cardId
      const deadOwner = event?.controller ?? event?.payload?.controller

      if (!deadCardId || !deadOwner) {
        console.log('[cardHandlers] nano_the_pack_remembers: missing event data')
        return state
      }

      const card = tryGetCard(deadCardId)
      if (!card?.subtypes?.includes('Dog')) {
        console.log(`[cardHandlers] nano_the_pack_remembers: ${deadCardId} is not a Dog`)
        return state
      }

      if (deadOwner !== controller) {
        console.log('[cardHandlers] nano_the_pack_remembers: Dog not owned by controller')
        return state
      }

      // Card is already in graveyard (CREATURE_DIED fires after move). Remove from
      // graveyard and add to exile with castableFrom permission + additional cost.
      const next = structuredClone(state)
      next.version++
      const graveyardIdx = next.players[deadOwner].graveyard.findIndex(c => c === deadCardId)
      if (graveyardIdx === -1) {
        console.log(`[cardHandlers] nano_the_pack_remembers: ${deadCardId} not in graveyard`)
        return state
      }

      next.players[deadOwner].graveyard.splice(graveyardIdx, 1)
      next.players[deadOwner].exile.push({
        cardId: deadCardId,
        castableFrom: true,
        additionalCost: { C: 1 },
      })

      fire('CARD_EXILED', { cardId: deadCardId, fromZone: 'graveyard' })
      console.log(`[cardHandlers] nano_the_pack_remembers: ${deadCardId} → exile (castable +{C})`)
      return next
    },
  },

  // ── nano_territorial_challenge ──────────────────────────────────────────────
  // When opponent casts a creature spell, prompt controller to choose a Dog
  // to fight the incoming creature when it ETBs.
  'nano_territorial_challenge': {
    onTrigger(state, trigger, event) {
      const controller = trigger.controller
      const castingPlayer = event?.payload?.controller ?? event?.controller
      if (!castingPlayer || castingPlayer === controller) return state

      const castCardId = event?.payload?.cardId ?? event?.cardId
      const castCard = tryGetCard(castCardId)
      if (!castCard || castCard.type !== 'Creature') return state

      const dogs = state.battlefield.filter(p => {
        if (p.controller !== controller) return false
        const card = tryGetCard(p.cardId)
        return card?.subtypes?.includes('Dog')
      })

      if (dogs.length === 0) {
        console.log('[cardHandlers] nano_territorial_challenge: no Dogs to fight with')
        return state
      }

      fire('PROMPT_CHOOSE_DOG', {
        controller,
        reason: 'territorial_fight',
        incomingCardId: castCardId,
        dogInstanceIds: dogs.map(d => d.instanceId),
      })
      console.log(`[cardHandlers] nano_territorial_challenge: prompting ${controller} to choose fighting Dog`)
      return state
    },
  },

  // ── nano_the_nose_knows ─────────────────────────────────────────────────────
  // onResolve: reveal target player's hand to controller. Controller chooses
  // a nonland card. Exile it with castableFrom and +2 generic additional cost.
  // Fires PROMPT_CHOOSE_CARD_FROM_HAND for the controller to select.
  'nano_the_nose_knows': {
    onResolve(state, stackItem) {
      const controller = stackItem.controller
      const target = stackItem.targets?.[0]
      if (!target || target.type !== 'player') {
        console.log('[cardHandlers] nano_the_nose_knows: no player target')
        return state
      }
      const targetPlayer = target.player

      let next = executeEffect(state, {
        type: 'LOOK_AT_HAND',
        viewingPlayer: controller,
        targetPlayer,
      }, { controller })

      fire('PROMPT_CHOOSE_CARD_FROM_HAND', {
        controller,
        targetPlayer,
        reason: 'nose_knows_exile',
        filter: 'nonland',
      })
      console.log(`[cardHandlers] nano_the_nose_knows: ${controller} looks at ${targetPlayer}'s hand`)
      return next
    },
  },

  // ── nano_it_followed_me_home ────────────────────────────────────────────────
  // onResolve: gain control of target creature with power ≤ number of Dogs
  // controller controls. The creature gains the Dog subtype for as long as
  // controller controls it.
  'nano_it_followed_me_home': {
    onResolve(state, stackItem) {
      const controller = stackItem.controller
      const target = stackItem.targets?.[0]
      if (!target || target.type !== 'permanent') {
        console.log('[cardHandlers] nano_it_followed_me_home: no permanent target')
        return state
      }

      const perm = state.battlefield.find(p => p.instanceId === target.instanceId)
      if (!perm) {
        console.log('[cardHandlers] nano_it_followed_me_home: target not on battlefield — fizzled')
        return state
      }

      const dogCount = state.battlefield.filter(p => {
        if (p.controller !== controller) return false
        const card = tryGetCard(p.cardId)
        return card?.subtypes?.includes('Dog')
      }).length

      const permCard = tryGetCard(perm.cardId)
      const permPower = (permCard?.power ?? 0) + perm.counters.plusOnePlusOne - perm.counters.minusOneMinusOne
      if (permPower > dogCount) {
        console.log(`[cardHandlers] nano_it_followed_me_home: power ${permPower} > dog count ${dogCount} — fizzled`)
        return state
      }

      let next = executeEffect(state, {
        type: 'GAIN_CONTROL',
        target: { type: 'permanent', instanceId: perm.instanceId },
        becomesSubtype: 'Dog',
      }, { controller, sourceInstanceId: stackItem.sourceInstanceId })

      console.log(`[cardHandlers] nano_it_followed_me_home: ${controller} gains control of ${perm.cardId}`)
      return next
    },
  },

  // ── nano_off_the_counter ────────────────────────────────────────────────────
  // onResolve: gain control of target artifact with CMC ≤ 3. If the artifact
  // is a token, sacrifice it and draw 2 cards instead.
  'nano_off_the_counter': {
    onResolve(state, stackItem) {
      const controller = stackItem.controller
      const target = stackItem.targets?.[0]
      if (!target || target.type !== 'permanent') {
        console.log('[cardHandlers] nano_off_the_counter: no permanent target')
        return state
      }

      const perm = state.battlefield.find(p => p.instanceId === target.instanceId)
      if (!perm) {
        console.log('[cardHandlers] nano_off_the_counter: target not on battlefield — fizzled')
        return state
      }

      const permCard = tryGetCard(perm.cardId)
      if (!permCard || permCard.type !== 'Artifact') {
        console.log('[cardHandlers] nano_off_the_counter: target is not an artifact — fizzled')
        return state
      }

      const cmc = permCard.cmc ?? permCard.convertedManaCost ?? 0
      if (cmc > 3) {
        console.log(`[cardHandlers] nano_off_the_counter: CMC ${cmc} > 3 — fizzled`)
        return state
      }

      if (perm.flags.isToken) {
        // Token: sacrifice and draw 2
        let next = executeEffect(state, {
          type: 'DESTROY_PERMANENT',
          target: { type: 'permanent', instanceId: perm.instanceId },
        }, { controller })
        next = executeEffect(next, {
          type: 'DRAW_CARDS',
          player: 'controller',
          amount: 2,
        }, { controller })
        console.log(`[cardHandlers] nano_off_the_counter: token sacrificed → drew 2`)
        return next
      }

      const next = executeEffect(state, {
        type: 'GAIN_CONTROL',
        target: { type: 'permanent', instanceId: perm.instanceId },
      }, { controller, sourceInstanceId: stackItem.sourceInstanceId })
      console.log(`[cardHandlers] nano_off_the_counter: ${controller} gains control of ${perm.cardId}`)
      return next
    },
  },

  // ── nano_wont_drop_it ───────────────────────────────────────────────────────
  // When this Aura leaves the battlefield for any reason, return it to
  // its owner's hand instead.
  'nano_wont_drop_it': {
    onLeavesBattlefield(state, instanceId) {
      // The permanent has already left the battlefield at this point.
      // Find the card in any zone and return it to hand.
      // We need the owner — we check who owns the card by looking through zones.
      for (const slot of ['p1', 'p2']) {
        const graveIdx = state.players[slot].graveyard.indexOf('nano_wont_drop_it')
        if (graveIdx !== -1) {
          const next = executeEffect(state, {
            type: 'RETURN_TO_HAND',
            target: { type: 'card_in_zone', player: slot, zone: 'graveyard', cardId: 'nano_wont_drop_it' },
          }, { controller: slot })
          console.log(`[cardHandlers] nano_wont_drop_it: returned to ${slot}'s hand from graveyard`)
          return next
        }
        const exileIdx = state.players[slot].exile.findIndex(
          e => (typeof e === 'string' ? e : e.cardId) === 'nano_wont_drop_it'
        )
        if (exileIdx !== -1) {
          const next = executeEffect(state, {
            type: 'RETURN_TO_HAND',
            target: { type: 'card_in_zone', player: slot, zone: 'exile', cardId: 'nano_wont_drop_it' },
          }, { controller: slot })
          console.log(`[cardHandlers] nano_wont_drop_it: returned to ${slot}'s hand from exile`)
          return next
        }
      }
      console.log('[cardHandlers] nano_wont_drop_it: card not found in graveyard or exile — no return')
      return state
    },
  },

  // ── nano_wont_leave_your_side ───────────────────────────────────────────────
  // Whenever controller would lose 3+ life from a single source, prevent 2.
  // At beginning of controller's end step, if they lost life this turn, gain 1.
  'nano_wont_leave_your_side': {
    onTrigger(state, trigger, event) {
      const controller = trigger.controller
      const eventType = trigger.sourceEvent?.type ?? event?.type

      if (eventType === 'END_STEP') {
        // If controller lost life this turn, gain 1
        const lifeLostThisTurn = state.turnState.lifeLostThisTurn?.[controller] ?? 0
        if (lifeLostThisTurn > 0) {
          console.log(`[cardHandlers] nano_wont_leave_your_side: end step — gaining 1 life for ${controller}`)
          return executeEffect(state, {
            type: 'GAIN_LIFE',
            player: 'controller',
            amount: 1,
          }, { controller })
        }
        return state
      }

      // LIFE_LOST event: prevent 2 if amount >= 3
      const amount = event?.payload?.amount ?? event?.amount ?? 0
      if (amount < 3) return state

      // Find this permanent's instanceId
      const perm = state.battlefield.find(
        p => p.cardId === 'nano_wont_leave_your_side' && p.controller === controller
      )
      if (!perm) return state

      // Gain 2 life to offset the prevented damage (approximate prevention)
      console.log(`[cardHandlers] nano_wont_leave_your_side: preventing 2 of ${amount} damage`)
      return executeEffect(state, {
        type: 'GAIN_LIFE',
        player: 'controller',
        amount: 2,
      }, { controller })
    },
  },

  // ── nano_knows_the_way_home ─────────────────────────────────────────────────
  // Return target Dog from graveyard to hand. If the Dog had flags.slumbered
  // when it last left the battlefield, return it to the battlefield instead.
  'nano_knows_the_way_home': {
    onResolve(state, stackItem) {
      const controller = stackItem.controller
      const target = stackItem.targets?.[0]
      if (!target) {
        console.log('[cardHandlers] nano_knows_the_way_home: no target')
        return state
      }

      const targetCardId = target.cardId
      const targetPlayer = target.player ?? controller

      const card = tryGetCard(targetCardId)
      if (!card?.subtypes?.includes('Dog')) {
        console.log(`[cardHandlers] nano_knows_the_way_home: ${targetCardId} is not a Dog — fizzled`)
        return state
      }

      // Check if the Dog was slumbered when it last died (stored in sourceEvent)
      const wasSlumbered = stackItem.sourceEvent?.wasSlumbered ?? false

      if (wasSlumbered) {
        console.log(`[cardHandlers] nano_knows_the_way_home: ${targetCardId} was slumbered — to battlefield`)
        return executeEffect(state, {
          type: 'RETURN_TO_BATTLEFIELD',
          cardId: targetCardId,
          controller: 'controller',
          fromZone: 'graveyard',
        }, { controller })
      }

      console.log(`[cardHandlers] nano_knows_the_way_home: ${targetCardId} → hand`)
      return executeEffect(state, {
        type: 'RETURN_TO_HAND',
        target: { type: 'card_in_zone', player: targetPlayer, zone: 'graveyard', cardId: targetCardId },
      }, { controller })
    },
  },

  // ── nano_muddy_floor_clean_heart ────────────────────────────────────────────
  // onETB: each opponent discards a card. Registers a persistent listener:
  // whenever any opponent discards for any reason, gain 1 life + create Nap token.
  'nano_muddy_floor_clean_heart': {
    onETB(state, instanceId) {
      const perm = state.battlefield.find(p => p.instanceId === instanceId)
      if (!perm) return state

      const controller = perm.controller
      const opponent = controller === 'p1' ? 'p2' : 'p1'

      // Opponent discards on ETB
      let next = executeEffect(state, {
        type: 'DISCARD_CARDS',
        player: opponent,
        amount: 1,
        mode: 'choose',
      }, { controller })

      // Register persistent listener for opponent discards
      on('CARD_DISCARDED', (event) => {
        // This handler fires globally — we check if discarding player is opponent
        // The actual state update happens in the server's event processing loop.
        // We fire a synthetic event that the server can react to.
        const discardingPlayer = event.payload?.player ?? event.player
        if (discardingPlayer !== controller) {
          fire('MUDDY_FLOOR_TRIGGERED', {
            controller,
            sourceInstanceId: instanceId,
            reason: 'opponent_discarded',
          })
          console.log(`[cardHandlers] nano_muddy_floor_clean_heart: opponent discarded — trigger queued`)
        }
      })

      console.log(`[cardHandlers] nano_muddy_floor_clean_heart: ${opponent} discards; listener registered`)
      return next
    },

    onTrigger(state, trigger, event) {
      // Fires when opponent discards (via MUDDY_FLOOR_TRIGGERED)
      const controller = trigger.controller

      let next = executeEffect(state, {
        type: 'GAIN_LIFE',
        player: 'controller',
        amount: 1,
      }, { controller })

      next = executeEffect(next, {
        type: 'CREATE_TOKEN',
        tokenId: 'token_nap',
        controller: 'controller',
        count: 1,
      }, { controller })

      console.log(`[cardHandlers] nano_muddy_floor_clean_heart: gained 1 life + Nap token for ${controller}`)
      return next
    },
  },

  // ── nano_death_star_nano ────────────────────────────────────────────────────
  // onTrigger (CREATURE_ATTACKED): when this creature attacks, deal 1 damage
  // to each opponent creature.
  // onResolve (activated {3}): destroy target creature.
  'nano_death_star_nano': {
    onTrigger(state, trigger, event) {
      const controller = trigger.controller
      const attackerInstanceId = event?.attackerInstanceId ?? event?.payload?.attackerInstanceId
      if (attackerInstanceId !== trigger.sourceInstanceId) return state

      const opponent = controller === 'p1' ? 'p2' : 'p1'
      const opponentCreatures = state.battlefield.filter(p => {
        if (p.controller !== opponent) return false
        const card = tryGetCard(p.cardId)
        return card?.type === 'Creature'
      })

      let next = state
      for (const creature of opponentCreatures) {
        next = executeEffect(next, {
          type: 'DEAL_DAMAGE',
          amount: 1,
          source: trigger.sourceInstanceId,
          target: { type: 'permanent', instanceId: creature.instanceId },
        }, { controller })
      }

      console.log(`[cardHandlers] nano_death_star_nano: 1 damage to ${opponentCreatures.length} opponent creatures`)
      return next
    },

    onResolve(state, stackItem) {
      const controller = stackItem.controller
      const target = stackItem.targets?.[0]
      if (!target || target.type !== 'permanent') {
        console.log('[cardHandlers] nano_death_star_nano: no permanent target')
        return state
      }

      const perm = state.battlefield.find(p => p.instanceId === target.instanceId)
      if (!perm) {
        console.log('[cardHandlers] nano_death_star_nano: target not on battlefield — fizzled')
        return state
      }

      const card = tryGetCard(perm.cardId)
      if (!card || card.type !== 'Creature') {
        console.log('[cardHandlers] nano_death_star_nano: target is not a creature — fizzled')
        return state
      }

      console.log(`[cardHandlers] nano_death_star_nano: destroying ${perm.cardId}`)
      return executeEffect(state, {
        type: 'DESTROY_PERMANENT',
        target: { type: 'permanent', instanceId: target.instanceId },
      }, { controller })
    },
  },

  // ── nano_windbreaker_nano ───────────────────────────────────────────────────
  // onETB: look at opponent's hand; grant first_strike to all controlled creatures.
  // onLeavesBattlefield: remove first_strike grants sourced from this permanent.
  'nano_windbreaker_nano': {
    onETB(state, instanceId) {
      const perm = state.battlefield.find(p => p.instanceId === instanceId)
      if (!perm) return state
      const controller = perm.controller
      const opponent = controller === 'p1' ? 'p2' : 'p1'

      let next = executeEffect(state, {
        type: 'LOOK_AT_HAND',
        viewingPlayer: controller,
        targetPlayer: opponent,
      }, { controller })

      const controlledCreatures = state.battlefield.filter(p => {
        if (p.controller !== controller) return false
        const card = tryGetCard(p.cardId)
        return card?.type === 'Creature'
      })

      for (const creature of controlledCreatures) {
        next = executeEffect(next, {
          type: 'GAIN_KEYWORD',
          keyword: 'first_strike',
          target: { type: 'permanent', instanceId: creature.instanceId },
        }, { controller, sourceInstanceId: instanceId })
      }

      console.log(`[cardHandlers] nano_windbreaker_nano: looked at ${opponent}'s hand; first_strike → ${controlledCreatures.length} creatures`)
      return next
    },

    onLeavesBattlefield(state, instanceId) {
      const next = structuredClone(state)
      next.version++

      for (const perm of next.battlefield) {
        const grantedFirstStrike = perm.modifiers.some(
          m => m.sourceId === instanceId && m.keyword === 'first_strike'
        )
        perm.modifiers = perm.modifiers.filter(m => m.sourceId !== instanceId)
        if (grantedFirstStrike) {
          const stillGranted = perm.modifiers.some(
            m => m.type === 'keyword_grant' && m.keyword === 'first_strike'
          )
          if (!stillGranted) {
            perm.abilities = perm.abilities.filter(k => k !== 'first_strike')
          }
        }
      }

      console.log(`[cardHandlers] nano_windbreaker_nano: first_strike grants removed (source: ${instanceId})`)
      return next
    },
  },

  // ── nano_sneaker_nap_nano ───────────────────────────────────────────────────
  // onETB: all controlled Nap creatures get +0/+1 until end of turn.
  'nano_sneaker_nap_nano': {
    onETB(state, instanceId) {
      const perm = state.battlefield.find(p => p.instanceId === instanceId)
      if (!perm) return state
      const controller = perm.controller

      const napCreatures = state.battlefield.filter(p => {
        if (p.controller !== controller) return false
        const card = tryGetCard(p.cardId)
        return card?.subtypes?.includes('Nap')
      })

      let next = state
      for (const nap of napCreatures) {
        next = executeEffect(next, {
          type: 'MODIFY_STATS',
          target: { type: 'permanent', instanceId: nap.instanceId },
          toughnessMod: 1,
          expires: 'end_of_turn',
        }, { controller, sourceInstanceId: instanceId })
      }

      console.log(`[cardHandlers] nano_sneaker_nap_nano: +0/+1 → ${napCreatures.length} Nap creatures`)
      return next
    },
  },

  // ── nano_builder_nano ───────────────────────────────────────────────────────
  // onTrigger (STEP_STARTED): at controller's upkeep, create a Cardboard 1/1 token.
  'nano_builder_nano': {
    onTrigger(state, trigger, event) {
      const controller = trigger.controller
      const step = event?.step ?? event?.payload?.step
      const stepPlayer = event?.player ?? event?.payload?.player
      if (step !== 'UPKEEP' || stepPlayer !== controller) return state

      console.log(`[cardHandlers] nano_builder_nano: upkeep — creating Cardboard token for ${controller}`)
      return executeEffect(state, {
        type: 'CREATE_TOKEN',
        tokenId: 'token_cardboard_1_1',
        controller: 'controller',
        count: 1,
      }, { controller })
    },
  },

  // ── nano_taco_nano ──────────────────────────────────────────────────────────
  // onTrigger (COMBAT_DAMAGE_DEALT): when this creature deals combat damage,
  // gain {C}. If the damaged creature died, gain {C}{C} instead.
  'nano_taco_nano': {
    onTrigger(state, trigger, event) {
      const controller = trigger.controller
      const sourceInstanceId = event?.sourceInstanceId ?? event?.payload?.sourceInstanceId
      if (sourceInstanceId !== trigger.sourceInstanceId) return state

      const targetInstanceId = event?.targetInstanceId ?? event?.payload?.targetInstanceId
      const targetDied = targetInstanceId
        ? !state.battlefield.some(p => p.instanceId === targetInstanceId)
        : false

      const manaAmount = targetDied ? 2 : 1
      console.log(`[cardHandlers] nano_taco_nano: gaining {C:${manaAmount}} from combat damage`)
      return executeEffect(state, {
        type: 'PRODUCE_MANA',
        player: 'controller',
        mana: { C: manaAmount },
      }, { controller })
    },
  },

  // ── nano_ta_nano ────────────────────────────────────────────────────────────
  // onETB: look at top 4 cards of library, draw 2 (simplified — no choose prompt).
  // onResolve (activated {T}): fire CHOOSE_MODAL for Extra Credit (+1/+1) or
  //   Failing Grade (-1/-1) on target creature until end of turn.
  'nano_ta_nano': {
    onETB(state, instanceId) {
      const perm = state.battlefield.find(p => p.instanceId === instanceId)
      if (!perm) return state
      const controller = perm.controller

      let next = executeEffect(state, {
        type: 'LOOK_AT_LIBRARY_TOP',
        player: controller,
        count: 4,
      }, { controller })

      next = executeEffect(next, {
        type: 'DRAW_CARDS',
        player: 'controller',
        amount: 2,
      }, { controller })

      console.log(`[cardHandlers] nano_ta_nano: looked at top 4, drew 2`)
      return next
    },

    onResolve(state, stackItem) {
      const controller = stackItem.controller
      const target = stackItem.targets?.[0]
      if (!target || target.type !== 'permanent') {
        console.log('[cardHandlers] nano_ta_nano: no permanent target')
        return state
      }

      fire('CHOOSE_MODAL', {
        controller,
        sourceInstanceId: stackItem.sourceInstanceId,
        reason: 'ta_nano_grade',
        targetInstanceId: target.instanceId,
        options: [
          {
            id: 'extra_credit',
            label: 'Extra Credit: target creature gets +1/+1 until end of turn',
            effect: {
              type: 'MODIFY_STATS',
              target: { type: 'permanent', instanceId: target.instanceId },
              powerMod: 1,
              toughnessMod: 1,
              expires: 'end_of_turn',
            },
          },
          {
            id: 'failing_grade',
            label: 'Failing Grade: target creature gets -1/-1 until end of turn',
            effect: {
              type: 'MODIFY_STATS',
              target: { type: 'permanent', instanceId: target.instanceId },
              powerMod: -1,
              toughnessMod: -1,
              expires: 'end_of_turn',
            },
          },
        ],
      })
      console.log(`[cardHandlers] nano_ta_nano: grade choice prompted for ${target.instanceId}`)
      return state
    },
  },

  // ── nano_veterinary_visit ───────────────────────────────────────────────────
  // onResolve: remove all modifiers, clear cantBlock, reset damage, untap target.
  // If target had any negative toughness modifiers, gain {C} as a bonus.
  'nano_veterinary_visit': {
    onResolve(state, stackItem) {
      const controller = stackItem.controller
      const target = stackItem.targets?.[0]
      if (!target || target.type !== 'permanent') {
        console.log('[cardHandlers] nano_veterinary_visit: no permanent target')
        return state
      }

      const perm = state.battlefield.find(p => p.instanceId === target.instanceId)
      if (!perm) {
        console.log('[cardHandlers] nano_veterinary_visit: target not on battlefield — fizzled')
        return state
      }

      const hadReducedToughness = perm.modifiers.some(m => m.type === 'toughness' && m.value < 0)

      const next = structuredClone(state)
      next.version++
      const permIdx = next.battlefield.findIndex(p => p.instanceId === target.instanceId)
      next.battlefield[permIdx].modifiers = []
      next.battlefield[permIdx].flags.cantBlock = false
      next.battlefield[permIdx].damage = 0
      next.battlefield[permIdx].tapped = false
      fire('PERMANENT_UNTAPPED', { instanceId: target.instanceId })
      console.log(`[cardHandlers] nano_veterinary_visit: healed ${perm.cardId} — mods cleared, untapped`)

      if (hadReducedToughness) {
        console.log(`[cardHandlers] nano_veterinary_visit: toughness was reduced — gaining {C}`)
        return executeEffect(next, {
          type: 'PRODUCE_MANA',
          player: 'controller',
          mana: { C: 1 },
        }, { controller })
      }

      return next
    },
  },

  // ── nano_cone_of_shame ──────────────────────────────────────────────────────
  // onResolve: target creature gets -2 power until EOT.
  // If effective power drops to 0 or below, set cantBlock flag.
  'nano_cone_of_shame': {
    onResolve(state, stackItem) {
      const controller = stackItem.controller
      const target = stackItem.targets?.[0]
      if (!target || target.type !== 'permanent') {
        console.log('[cardHandlers] nano_cone_of_shame: no permanent target')
        return state
      }

      const perm = state.battlefield.find(p => p.instanceId === target.instanceId)
      if (!perm) {
        console.log('[cardHandlers] nano_cone_of_shame: target not on battlefield — fizzled')
        return state
      }

      let next = executeEffect(state, {
        type: 'MODIFY_STATS',
        target: { type: 'permanent', instanceId: target.instanceId },
        powerMod: -2,
        expires: 'end_of_turn',
      }, { controller, sourceInstanceId: stackItem.sourceInstanceId })

      const updatedPerm = next.battlefield.find(p => p.instanceId === target.instanceId)
      if (updatedPerm) {
        const card = tryGetCard(updatedPerm.cardId)
        const basePower = card?.power ?? 0
        const powerMods = updatedPerm.modifiers
          .filter(m => m.type === 'power')
          .reduce((sum, m) => sum + m.value, 0)
        const totalPower = basePower
          + updatedPerm.counters.plusOnePlusOne
          - updatedPerm.counters.minusOneMinusOne
          + powerMods

        if (totalPower <= 0) {
          next = executeEffect(next, {
            type: 'SET_FLAG',
            instanceId: target.instanceId,
            flag: 'cantBlock',
            value: true,
          }, { controller })
          console.log(`[cardHandlers] nano_cone_of_shame: power ${totalPower} ≤ 0 — cantBlock set`)
        }
      }

      console.log(`[cardHandlers] nano_cone_of_shame: -2 power applied to ${perm.cardId}`)
      return next
    },
  },

  // ── nano_bath_time ──────────────────────────────────────────────────────────
  // onResolve: all opponent creatures get -1/-1 until end of turn.
  'nano_bath_time': {
    onResolve(state, stackItem) {
      const controller = stackItem.controller
      const opponent = controller === 'p1' ? 'p2' : 'p1'

      const opponentCreatures = state.battlefield.filter(p => {
        if (p.controller !== opponent) return false
        const card = tryGetCard(p.cardId)
        return card?.type === 'Creature'
      })

      let next = state
      for (const creature of opponentCreatures) {
        next = executeEffect(next, {
          type: 'MODIFY_STATS',
          target: { type: 'permanent', instanceId: creature.instanceId },
          powerMod: -1,
          toughnessMod: -1,
          expires: 'end_of_turn',
        }, { controller, sourceInstanceId: stackItem.sourceInstanceId })
      }

      console.log(`[cardHandlers] nano_bath_time: -1/-1 applied to ${opponentCreatures.length} opponent creatures`)
      return next
    },
  },

  // ── m21_terror_of_the_peaks ─────────────────────────────────────────────────
  // onETB: registers a PERMANENT_ENTERED listener. Whenever a creature enters
  // under controller's control, fires TERROR_TRIGGERED so the server can
  // prompt for a target and queue the damage effect.
  // onTrigger: deals damage equal to entering creature's power to chosen target.
  'm21_terror_of_the_peaks': {
    onETB(state, instanceId) {
      const perm = state.battlefield.find(p => p.instanceId === instanceId)
      if (!perm) return state
      const controller = perm.controller

      on('PERMANENT_ENTERED', (event) => {
        const enteredInstanceId = event.payload?.instanceId ?? event.instanceId
        const enteredCardId = event.payload?.cardId ?? event.cardId
        const enteredController = event.payload?.controller ?? event.controller
        if (enteredController !== controller) return
        if (enteredInstanceId === instanceId) return  // don't trigger on own ETB

        const enteredCard = tryGetCard(enteredCardId)
        if (!enteredCard || enteredCard.type !== 'Creature') return

        fire('TERROR_TRIGGERED', {
          controller,
          sourceInstanceId: instanceId,
          enteringCardId: enteredCardId,
          enteringPower: enteredCard.power ?? 0,
        })
        console.log(`[cardHandlers] m21_terror_of_the_peaks: ${enteredCardId} entered → terror trigger`)
      })

      console.log(`[cardHandlers] m21_terror_of_the_peaks: listener registered for ${controller}`)
      return state
    },

    onTrigger(state, trigger, event) {
      const power = event?.enteringPower ?? event?.payload?.enteringPower ?? 0
      if (power <= 0) return state

      const target = trigger.targets?.[0]
      if (!target) {
        console.log('[cardHandlers] m21_terror_of_the_peaks: no target — fizzled')
        return state
      }

      console.log(`[cardHandlers] m21_terror_of_the_peaks: dealing ${power} damage`)
      return executeEffect(state, {
        type: 'DEAL_DAMAGE',
        amount: power,
        source: trigger.sourceInstanceId,
        target,
      }, { controller: trigger.controller })
    },
  },

  // ── m21_elder_gargaroth ─────────────────────────────────────────────────────
  // customCombatHook: when it attacks or blocks, fire CHOOSE_MODAL prompt.
  // Controller chooses: CREATE_TOKEN beast_3_3, GAIN_LIFE 3, or DRAW_CARDS 1.
  'm21_elder_gargaroth': {
    customCombatHook(state, instanceId, step) {
      if (step !== 'DECLARE_ATTACKERS' && step !== 'DECLARE_BLOCKERS') return state

      const perm = state.battlefield.find(p => p.instanceId === instanceId)
      if (!perm) return state

      const isAttacking = state.combat.attackers.some(a => a.instanceId === instanceId)
      const isBlocking = Object.values(state.combat.blockers).some(
        b => b.blockerInstanceId === instanceId
      )
      if (!isAttacking && !isBlocking) return state

      fire('CHOOSE_MODAL', {
        controller: perm.controller,
        sourceInstanceId: instanceId,
        reason: 'elder_gargaroth',
        options: [
          { id: 'create_beast', label: 'Create a 3/3 green Beast token', effect: { type: 'CREATE_TOKEN', tokenId: 'token_beast_3_3_green', controller: 'controller', count: 1 } },
          { id: 'gain_life',    label: 'Gain 3 life',                    effect: { type: 'GAIN_LIFE', player: 'controller', amount: 3 } },
          { id: 'draw_card',    label: 'Draw a card',                    effect: { type: 'DRAW_CARDS', player: 'controller', amount: 1 } },
        ],
      })
      console.log(`[cardHandlers] m21_elder_gargaroth: modal prompt queued for ${perm.controller}`)
      return state
    },
  },

  // ── m21_brash_taunter ───────────────────────────────────────────────────────
  // ETB: set mustBeBlocked flag. Leave: clear flag.
  // onTrigger: when dealt damage, deal that much to target opponent.
  'm21_brash_taunter': {
    onETB(state, instanceId) {
      const next = structuredClone(state)
      next.version++
      const idx = next.battlefield.findIndex(p => p.instanceId === instanceId)
      if (idx === -1) return state
      next.battlefield[idx].flags.mustBeBlocked = true
      console.log(`[cardHandlers] m21_brash_taunter: mustBeBlocked set`)
      return next
    },

    onLeavesBattlefield(state, instanceId) {
      // Flag is gone with the permanent — nothing to clean up in state.
      console.log(`[cardHandlers] m21_brash_taunter: left battlefield`)
      return state
    },

    onTrigger(state, trigger, event) {
      const controller = trigger.controller
      const damageAmount = event?.payload?.amount ?? event?.amount ?? 0
      if (damageAmount <= 0) return state

      const opponent = controller === 'p1' ? 'p2' : 'p1'
      console.log(`[cardHandlers] m21_brash_taunter: reflecting ${damageAmount} damage to ${opponent}`)
      return executeEffect(state, {
        type: 'DEAL_DAMAGE',
        amount: damageAmount,
        source: trigger.sourceInstanceId,
        target: { type: 'player', player: opponent },
      }, { controller })
    },
  },

  // ── m21_mangara_the_diplomat ────────────────────────────────────────────────
  // onTrigger (ATTACKERS_DECLARED): if opponent attacks with 2+, draw a card.
  // onTrigger (SPELL_CAST): if opponent casts their 2nd spell, draw a card.
  'm21_mangara_the_diplomat': {
    onTrigger(state, trigger, event) {
      const controller = trigger.controller
      const opponent = controller === 'p1' ? 'p2' : 'p1'
      const eventType = trigger.sourceEvent?.type ?? event?.type

      if (eventType === 'ATTACKERS_DECLARED') {
        const attackers = state.combat.attackers ?? []
        const opponentAttackers = attackers.filter(a => a.controller === opponent)
        if (opponentAttackers.length < 2) return state
        console.log(`[cardHandlers] m21_mangara_the_diplomat: opponent attacked with ${opponentAttackers.length} — drawing`)
        return executeEffect(state, {
          type: 'DRAW_CARDS',
          player: 'controller',
          amount: 1,
        }, { controller })
      }

      if (eventType === 'SPELL_CAST') {
        const castingPlayer = event?.payload?.controller ?? event?.controller
        if (castingPlayer !== opponent) return state
        const spellsCast = state.turnState.spellsCastByPlayer[opponent] ?? 0
        if (spellsCast !== 2) return state
        console.log(`[cardHandlers] m21_mangara_the_diplomat: opponent cast 2nd spell — drawing`)
        return executeEffect(state, {
          type: 'DRAW_CARDS',
          player: 'controller',
          amount: 1,
        }, { controller })
      }

      return state
    },
  },

  // ── m21_liliana_standard_bearer ─────────────────────────────────────────────
  // onETB: draw cards equal to creatures that died this turn.
  'm21_liliana_standard_bearer': {
    onETB(state, instanceId) {
      const perm = state.battlefield.find(p => p.instanceId === instanceId)
      if (!perm) return state
      const controller = perm.controller
      const dead = state.turnState.creaturesDeadThisTurn

      if (dead === 0) {
        console.log('[cardHandlers] m21_liliana_standard_bearer: no creatures died this turn')
        return state
      }

      console.log(`[cardHandlers] m21_liliana_standard_bearer: drawing ${dead} cards`)
      return executeEffect(state, {
        type: 'DRAW_CARDS',
        player: 'controller',
        amount: dead,
      }, { controller })
    },
  },

  // ── m21_rin_and_seri_inseparable ────────────────────────────────────────────
  // onTrigger: Dog spell cast → create Cat token; Cat spell cast → create Dog token.
  // onResolve: for the activated ability (tap + sac Dog + sac Cat),
  //   deal damage = Dog count, gain life = Cat count.
  'm21_rin_and_seri_inseparable': {
    onTrigger(state, trigger, event) {
      const controller = trigger.controller
      const castCardId = event?.payload?.cardId ?? event?.cardId
      const castingPlayer = event?.payload?.controller ?? event?.controller
      if (castingPlayer !== controller) return state

      const castCard = tryGetCard(castCardId)
      if (!castCard) return state

      if (castCard.subtypes?.includes('Dog')) {
        console.log('[cardHandlers] m21_rin_and_seri: Dog cast → Cat token')
        return executeEffect(state, {
          type: 'CREATE_TOKEN',
          tokenId: 'token_cat_1_1_white',
          controller: 'controller',
          count: 1,
        }, { controller })
      }

      if (castCard.subtypes?.includes('Cat')) {
        console.log('[cardHandlers] m21_rin_and_seri: Cat cast → Dog token')
        return executeEffect(state, {
          type: 'CREATE_TOKEN',
          tokenId: 'token_dog_1_1_white',
          controller: 'controller',
          count: 1,
        }, { controller })
      }

      return state
    },

    onResolve(state, stackItem) {
      const controller = stackItem.controller
      const dogCount = state.battlefield.filter(p => {
        if (p.controller !== controller) return false
        const card = tryGetCard(p.cardId)
        return card?.subtypes?.includes('Dog')
      }).length
      const catCount = state.battlefield.filter(p => {
        if (p.controller !== controller) return false
        const card = tryGetCard(p.cardId)
        return card?.subtypes?.includes('Cat')
      }).length

      const target = stackItem.targets?.[0]

      let next = state
      if (dogCount > 0 && target) {
        next = executeEffect(next, {
          type: 'DEAL_DAMAGE',
          amount: dogCount,
          source: stackItem.sourceInstanceId,
          target,
        }, { controller })
      }
      if (catCount > 0) {
        next = executeEffect(next, {
          type: 'GAIN_LIFE',
          player: 'controller',
          amount: catCount,
        }, { controller })
      }
      console.log(`[cardHandlers] m21_rin_and_seri: ${dogCount} damage, ${catCount} life`)
      return next
    },
  },

  // ── m21_grim_tutor ──────────────────────────────────────────────────────────
  // onResolve: search library for any card (prompt), shuffle, lose 3 life.
  'm21_grim_tutor': {
    onResolve(state, stackItem) {
      const controller = stackItem.controller

      let next = executeEffect(state, {
        type: 'SEARCH_LIBRARY',
        player: controller,
        filter: {},
        count: 1,
        putInto: 'hand',
      }, { controller })

      next = executeEffect(next, {
        type: 'SHUFFLE_LIBRARY',
        player: controller,
      }, { controller })

      next = executeEffect(next, {
        type: 'LOSE_LIFE',
        player: 'controller',
        amount: 3,
      }, { controller })

      console.log(`[cardHandlers] m21_grim_tutor: searched, shuffled, lost 3 life`)
      return next
    },
  },

  // ── m21_cultivate ───────────────────────────────────────────────────────────
  // onResolve: search for 2 basic lands (prompt), put one into battlefield tapped,
  // the other into hand. Shuffle library.
  'm21_cultivate': {
    onResolve(state, stackItem) {
      const controller = stackItem.controller

      let next = executeEffect(state, {
        type: 'SEARCH_LIBRARY',
        player: controller,
        filter: { type: 'Land', supertype: 'Basic' },
        count: 2,
        putInto: 'hand',
      }, { controller })

      // Prompt controller to choose one of the found lands to put into battlefield tapped
      fire('PROMPT_CULTIVATE_CHOICE', {
        controller,
        reason: 'cultivate_land_tapped',
      })

      next = executeEffect(next, {
        type: 'SHUFFLE_LIBRARY',
        player: controller,
      }, { controller })

      console.log(`[cardHandlers] m21_cultivate: searched 2 basic lands, shuffled`)
      return next
    },
  },

  // ── m21_azusa_lost_but_seeking ──────────────────────────────────────────────
  // onETB: allow 3 land plays per turn.
  // onLeavesBattlefield: reset to 1.
  'm21_azusa_lost_but_seeking': {
    onETB(state, instanceId) {
      const perm = state.battlefield.find(p => p.instanceId === instanceId)
      if (!perm) return state
      const next = structuredClone(state)
      next.version++
      next.players[perm.controller].maxLandsPerTurn = 3
      console.log(`[cardHandlers] m21_azusa_lost_but_seeking: maxLandsPerTurn = 3 for ${perm.controller}`)
      return next
    },

    onLeavesBattlefield(state, instanceId) {
      // Find who controlled it — search the battlefield for a hint or look at whose zone it went to.
      // Since it already left, we check both players and reset whoever has > 1.
      const next = structuredClone(state)
      next.version++
      for (const slot of ['p1', 'p2']) {
        if (next.players[slot].maxLandsPerTurn > 1) {
          next.players[slot].maxLandsPerTurn = 1
          console.log(`[cardHandlers] m21_azusa_lost_but_seeking: maxLandsPerTurn reset to 1 for ${slot}`)
        }
      }
      return next
    },
  },

  // ── m21_village_rites ───────────────────────────────────────────────────────
  // Additional cost (sacrifice) is declarative. Handler: draw 2 cards.
  'm21_village_rites': {
    onResolve(state, stackItem) {
      const controller = stackItem.controller
      console.log(`[cardHandlers] m21_village_rites: drawing 2`)
      return executeEffect(state, {
        type: 'DRAW_CARDS',
        player: 'controller',
        amount: 2,
      }, { controller })
    },
  },

  // ── m21_peer_into_the_abyss ─────────────────────────────────────────────────
  // onResolve: target player draws half their library (rounded up), then discards
  // that many cards.
  'm21_peer_into_the_abyss': {
    onResolve(state, stackItem) {
      const target = stackItem.targets?.[0]
      if (!target || target.type !== 'player') {
        console.log('[cardHandlers] m21_peer_into_the_abyss: no player target')
        return state
      }
      const targetPlayer = target.player
      const halfLibrary = Math.ceil(state.players[targetPlayer].library.length / 2)

      let next = executeEffect(state, {
        type: 'DRAW_CARDS',
        player: targetPlayer,
        amount: halfLibrary,
      }, { controller: stackItem.controller })

      next = executeEffect(next, {
        type: 'DISCARD_CARDS',
        player: targetPlayer,
        amount: halfLibrary,
        mode: 'choose',
      }, { controller: stackItem.controller })

      console.log(`[cardHandlers] m21_peer_into_the_abyss: ${targetPlayer} draws/discards ${halfLibrary}`)
      return next
    },
  },

  // ── m21_radha_heart_of_keld ─────────────────────────────────────────────────
  // Static first strike on your turn (handled in keywords.js).
  // customCombatHook (attack): look at top card; if land, may put tapped into play.
  'm21_radha_heart_of_keld': {
    customCombatHook(state, instanceId, step) {
      if (step !== 'DECLARE_ATTACKERS') return state

      const perm = state.battlefield.find(p => p.instanceId === instanceId)
      if (!perm) return state
      const controller = perm.controller

      const isAttacking = state.combat.attackers.some(a => a.instanceId === instanceId)
      if (!isAttacking) return state

      const library = state.players[controller].library
      if (library.length === 0) return state

      const topCardId = library[0]
      const topCard = tryGetCard(topCardId)
      if (!topCard || topCard.type !== 'Land') {
        console.log(`[cardHandlers] m21_radha_heart_of_keld: top card ${topCardId} is not a land`)
        return state
      }

      fire('PROMPT_RADHA_LAND', {
        controller,
        sourceInstanceId: instanceId,
        landCardId: topCardId,
      })
      console.log(`[cardHandlers] m21_radha_heart_of_keld: top land ${topCardId} — prompting`)
      return state
    },
  },

  // ── m21_selfless_savior ─────────────────────────────────────────────────────
  // Activated ability (declarative): sac self → target gains indestructible EOT.
  // onResolve: grant indestructible until end of turn.
  'm21_selfless_savior': {
    onResolve(state, stackItem) {
      const controller = stackItem.controller
      const target = stackItem.targets?.[0]
      if (!target || target.type !== 'permanent') {
        console.log('[cardHandlers] m21_selfless_savior: no permanent target')
        return state
      }

      console.log(`[cardHandlers] m21_selfless_savior: granting indestructible to ${target.instanceId}`)
      return executeEffect(state, {
        type: 'GAIN_KEYWORD',
        keyword: 'indestructible',
        target: { type: 'permanent', instanceId: target.instanceId },
        expires: 'end_of_turn',
      }, { controller, sourceInstanceId: stackItem.sourceInstanceId })
    },
  },

  // ── m21_ghostform ───────────────────────────────────────────────────────────
  // Aura grants flying and haste (declarative).
  // onTrigger: when enchanted creature dies, return it to hand.
  'm21_ghostform': {
    onTrigger(state, trigger, event) {
      const deadInstanceId = event?.instanceId ?? event?.payload?.instanceId
      const deadCardId = event?.cardId ?? event?.payload?.cardId
      if (!deadInstanceId || !deadCardId) return state

      const controller = trigger.controller

      // Return the dead creature to its owner's hand.
      // The creature is in the graveyard at this point.
      // Find which player owns it.
      for (const slot of ['p1', 'p2']) {
        const inGraveyard = state.players[slot].graveyard.includes(deadCardId)
        if (inGraveyard) {
          console.log(`[cardHandlers] m21_ghostform: returning ${deadCardId} to ${slot}'s hand`)
          return executeEffect(state, {
            type: 'RETURN_TO_HAND',
            target: { type: 'card_in_zone', player: slot, zone: 'graveyard', cardId: deadCardId },
          }, { controller })
        }
      }
      console.log(`[cardHandlers] m21_ghostform: ${deadCardId} not found in any graveyard`)
      return state
    },
  },

  // ── m21_baneslayer_angel ────────────────────────────────────────────────────
  // Static: protection from Demons and Dragons.
  // Targeting restriction is enforced in casting.js.
  // Cannot be blocked by Demons or Dragons (enforced in combat.js).
  // No ETB/trigger hooks needed — protection is static and checked at targeting time.
  'm21_baneslayer_angel': {},

  // ── m21_containment_priest ──────────────────────────────────────────────────
  // onTrigger: when a nontoken permanent enters from a non-stack zone, exile it.
  'm21_containment_priest': {
    onTrigger(state, trigger, event) {
      const controller = trigger.controller
      const fromZone = event?.payload?.fromZone ?? event?.fromZone
      const instanceId = event?.payload?.instanceId ?? event?.instanceId
      const cardId = event?.payload?.cardId ?? event?.cardId

      // Only intercept permanents entering from non-stack zones (not cast)
      if (fromZone === 'stack') return state

      // Find the permanent that just entered
      const perm = state.battlefield.find(p => p.instanceId === instanceId)
      if (!perm) return state
      if (perm.flags.isToken) return state  // tokens are exempt

      console.log(`[cardHandlers] m21_containment_priest: exiling ${cardId} (entered from ${fromZone})`)
      return executeEffect(state, {
        type: 'EXILE_PERMANENT',
        target: { type: 'permanent', instanceId },
      }, { controller })
    },
  },

  // ── m21_primal_might ────────────────────────────────────────────────────────
  // onResolve: target creature gets +X/+X until EOT, then fights another target.
  'm21_primal_might': {
    onResolve(state, stackItem) {
      const controller = stackItem.controller
      const xValue = stackItem.xValue ?? 0
      const target1 = stackItem.targets?.[0]  // creature getting the pump
      const target2 = stackItem.targets?.[1]  // creature to fight

      if (!target1 || target1.type !== 'permanent') {
        console.log('[cardHandlers] m21_primal_might: no primary target')
        return state
      }

      let next = state

      if (xValue > 0) {
        next = executeEffect(next, {
          type: 'MODIFY_STATS',
          target: { type: 'permanent', instanceId: target1.instanceId },
          powerMod: xValue,
          toughnessMod: xValue,
          expires: 'end_of_turn',
        }, { controller, sourceInstanceId: stackItem.sourceInstanceId })
      }

      if (target2 && target2.type === 'permanent') {
        // Fight: each deals damage equal to its power to the other
        const perm1 = next.battlefield.find(p => p.instanceId === target1.instanceId)
        const perm2 = next.battlefield.find(p => p.instanceId === target2.instanceId)
        if (perm1 && perm2) {
          const card1 = tryGetCard(perm1.cardId)
          const card2 = tryGetCard(perm2.cardId)
          const power1 = Math.max(0, (card1?.power ?? 0) + perm1.counters.plusOnePlusOne - perm1.counters.minusOneMinusOne + xValue)
          const power2 = Math.max(0, (card2?.power ?? 0) + perm2.counters.plusOnePlusOne - perm2.counters.minusOneMinusOne)

          if (power1 > 0) {
            next = executeEffect(next, {
              type: 'DEAL_DAMAGE',
              amount: power1,
              source: stackItem.sourceInstanceId,
              target: { type: 'permanent', instanceId: target2.instanceId },
            }, { controller })
          }
          if (power2 > 0) {
            next = executeEffect(next, {
              type: 'DEAL_DAMAGE',
              amount: power2,
              source: target2.instanceId,
              target: { type: 'permanent', instanceId: target1.instanceId },
            }, { controller })
          }
          console.log(`[cardHandlers] m21_primal_might: fight! ${power1} vs ${power2}`)
        }
      }

      return next
    },
  },
}
