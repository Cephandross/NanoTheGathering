# PROMPTS.md
## NanoTheGathering — Claude Code Prompt Sequence

Each prompt is a self-contained unit of work. Before running any prompt,
place ARCHITECTURE.md in the repository root. Every prompt begins by
reading it.

**Standard preamble for every prompt (copy verbatim at the top):**
```
Read ARCHITECTURE.md fully before writing any code. After completing the
work, list which sections of ARCHITECTURE.md you used, and flag any
contradictions or ambiguities you found — do not resolve them silently.
```

**Prompts are grouped into phases.** Complete each phase before starting
the next. Tests for engine modules must pass before moving to the server.
The server must run before building the client.

---

## Phase 1 — Data & Foundation

---

### P1 — Project Scaffold + Package Files

**What to create:**
- `server/package.json`
- `client/package.json`
- `client/vite.config.js`
- `.env`
- `.gitignore`
- `data/tokens.json`

**Prompt:**
```
Read ARCHITECTURE.md.

Create the project scaffold. Do not write any game logic yet.

1. server/package.json — exact contents from §33. Include all dependencies,
   devDependencies, and scripts listed there.

2. client/package.json — exact contents from §33.

3. client/vite.config.js — configure the dev server to proxy /socket.io
   to http://localhost:3000 with ws:true, as specified in §32.3.
   Also configure @vitejs/plugin-react.

4. .env — PORT=3000 and NODE_ENV=production as specified in §32.2.

5. .gitignore — exclude exactly the paths listed in §32.1: client/dist/,
   client/public/images/cards/m21/, and both node_modules/ directories.

6. data/tokens.json — create this file containing token definitions for
   every token referenced in the Nano card set:
   - Nap (Artifact token with tap+sac ability)
   - Dog 1/1 white (from Den Mother, Basri's Acolyte, etc.)
   - Zombie 2/2 black (from Liliana's Devotee)
   - Cat 1/1 white (from Rin and Seri)
   - Beast 3/3 green (from Elder Gargaroth)
   - In Memory (7/7 white Dog Spirit with flying and indestructible —
     legendary, created by The Good Years)

   Each token must conform exactly to the Token schema in §5.6.
```

**Success criteria:** `npm install` runs without errors in both
`server/` and `client/`. `.gitignore` is correct. `tokens.json` validates
against the schema.

---

### P2 — Game State Constructor

**What to create:**
- `server/engine/gameState.js`
- `server/engine/testHelpers.js`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §6 (Game State Shape).

Create server/engine/gameState.js. This file:
1. Exports a makeGameState(p1DeckCards, p2DeckCards) function that
   constructs and returns the initial GameState object defined in §6.
   Both deck arrays are arrays of cardId strings (the library, unshuffled).
   All fields must be present and match the exact shapes in §6 —
   no fields added, none omitted.

2. Exports selector helper functions:
   - getActivePlayer(state) → PlayerSlot
   - getOpponent(state, slot) → PlayerSlot
   - getPermanent(state, instanceId) → Permanent | undefined
   - getCard(cardId) → Card (reads from the loaded card map — import cardLoader)
   - isPlayerTurn(state, slot) → boolean

3. Exports a makeInstanceId() function that returns a UUID string using
   crypto.randomUUID().

Also create server/engine/testHelpers.js exporting:
- makeGameState(overrides = {}) — constructs a minimal valid GameState,
  deeply merging overrides. Start with two empty 60-card libraries.
- makePermanent(cardId, overrides = {}) — constructs a minimal valid
  Permanent object with a fresh instanceId.
- makePlayer(slot, overrides = {}) — constructs a minimal valid PlayerState.

All files use ESM (import/export). No CommonJS.
```

**Success criteria:** Import `makeGameState` and call it with two arrays
of 60 dummy card IDs. The result matches every field in §6 with correct
initial values.

---

### P3 — Card Loader

**What to create:**
- `server/engine/cardLoader.js`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §2, §5.1, and §9.

Create server/engine/cardLoader.js. This file:

1. On module load, reads data/nano_cards.json and data/m21_cards.json
   using fs/promises. Both files are arrays of Card objects.

2. Merges them into a single Map<string, Card> keyed by card.id.
   If a card id appears in both files, throw an error — ids must be unique.

3. Exports:
   - getCard(id: string) → Card  (throws if not found)
   - getAllCards() → Card[]
   - getImplementedCards() → Card[]  (filter: implemented === true)
   - getCardsBySet(set: "nano" | "m21") → Card[]

4. On startup, logs: "Loaded {N} cards ({nano} Nano, {m21} M21,
   {implemented} implemented)"

Note: data/nano_cards.json and data/m21_cards.json may not exist yet
(they are authored separately). If either file is missing, log a warning
and continue with an empty array for that set — do not throw.
```

**Success criteria:** Import `cardLoader.js` in a test file. With both
JSON files missing, it loads with warnings. With stub JSON files present,
`getAllCards()` returns the combined array.

---

## Phase 2 — Engine Core

---

### P4 — Event Bus + Effect Executor

**What to create:**
- `server/engine/events.js`
- `server/engine/effects.js`
- `server/engine/effects.test.js`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §4 (Core Invariants), §7 (Event
Vocabulary), and §8 (Effect Vocabulary).

Create server/engine/events.js:
- Implements a simple pub/sub event bus.
- Exports: fire(eventType, payload), on(eventType, handler),
  off(eventType, handler), drainQueue() → GameEvent[].
- Events fired via fire() are queued, not dispatched immediately.
  drainQueue() dispatches all queued events to registered handlers
  and returns the list of events that fired.
- The bus is a singleton module-level instance (not a class).

Create server/engine/effects.js:
- Exports: executeEffect(state, effect) → GameState
- Implements a switch on effect.type covering every effect type in §8.
- NEVER mutates the input state. Always return a new state object
  (use structuredClone for deep copy, then modify the clone).
- After executing each effect, does NOT call sba.check() —
  that is the caller's responsibility.
- Each effect fires the appropriate event from §7 via events.fire().

Create server/engine/effects.test.js using Vitest:
- One describe block per effect type.
- Each test: constructs minimal state with makeGameState/makePermanent
  from testHelpers, calls executeEffect, asserts the returned state
  changed correctly, AND asserts the original state was not mutated
  (deep equal the original before and after).
- Cover at minimum: DEAL_DAMAGE, GAIN_LIFE, DRAW_CARDS, CREATE_TOKEN,
  ADD_COUNTERS, DESTROY_PERMANENT, EXILE_PERMANENT, RETURN_TO_HAND,
  TAP_PERMANENT, MILL_CARDS.
```

**Success criteria:** `npm test` passes all effects tests. Mutability
check passes — original state is identical after executeEffect.

---

### P5 — Mana System + Turn Phases

**What to create:**
- `server/engine/mana.js`
- `server/engine/phases.js`
- `server/engine/mana.test.js`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §10 (Turn Structure) and §16
(Activated Abilities — mana ability rules).

Create server/engine/mana.js:
- Exports:
  - canPayCost(state, slot, cost) → boolean
    Checks mana pool + available untapped lands. Does not modify state.
  - payCost(state, slot, cost) → GameState
    Deducts from mana pool. Throws if cost cannot be paid.
  - produceMana(state, instanceId) → GameState
    Taps a land and adds its mana to the pool. Validates it's a land,
    it's untapped, and the controller has priority.
    Mana abilities do not use the stack (§16).
  - emptyManaPool(state, slot) → GameState
    Sets all mana pool values to 0. Called at end of each step.
  - handleXCost(state, slot, cost, xValue) → GameState
    Validates and pays a cost containing X.

Create server/engine/phases.js:
- Exports:
  - advancePhase(state) → GameState
    Moves to the next phase/step per the sequence in §10.
    Handles automatic actions: untap all at UNTAP, draw 1 at DRAW
    (skipping draw on turn 1 for first player), discard to 7 and
    remove damage at CLEANUP, reset turnState at UNTAP.
  - getCurrentPhase(state) → Phase
  - getCurrentStep(state) → Step
  - isMainPhase(state) → boolean  (MAIN_1 or MAIN_2)
  - isCombatPhase(state) → boolean

Create server/engine/mana.test.js:
- Test canPayCost: sufficient mana, insufficient mana, color restrictions.
- Test payCost: correct deduction, throws on insufficient mana.
- Test emptyManaPool: all values zero after call.
- Test X cost: correct mana deducted for chosen X value.
```

**Success criteria:** All mana tests pass. advancePhase cycles through
all phases/steps in the correct order per §10.

---

### P6 — Stack, Priority, and Casting

**What to create:**
- `server/engine/stack.js`
- `server/engine/priority.js`
- `server/engine/casting.js`
- `server/engine/casting.test.js`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §11 (Stack & Priority), §18
(Casting Flow), and §5.4/5.5 (Activation and Additional Costs).

Create server/engine/stack.js:
- Exports:
  - pushStack(state, stackItem) → GameState
  - popStack(state) → { state: GameState, item: StackItem }
  - resolveTop(state) → GameState
    Pops top item, executes all effects in item.effects in order,
    fires STACK_ITEM_RESOLVED event. Checks fizzle rule: if all
    targets are now illegal, moves to graveyard with no effect.
  - counterTop(state) → GameState
    Pops top item, moves spell to graveyard, fires STACK_ITEM_COUNTERED.

Create server/engine/priority.js:
- Exports:
  - passPriority(state, slot) → GameState
    Records the pass. If both players have passed in succession:
    if stack is non-empty → resolveTop. If empty → advancePhase.
  - grantPriority(state, slot) → GameState
    Sets state.priority = slot, resets both-passed tracking.
  - hasPriority(state, slot) → boolean

Create server/engine/casting.js:
- Exports:
  - canCast(state, slot, cardId) → { legal: boolean, reason?: string }
    Checks: card in hand, timing rules (sorcery vs instant speed),
    mana available, additional cost satisfiable.
  - castSpell(state, slot, cardId, targets, xValue) → GameState
    Executes the full casting flow from §18:
    pays additional costs, pays mana, removes from hand,
    creates StackItem with the card's effects, pushes to stack,
    fires SPELL_CAST event.
  - playLand(state, slot, cardId) → GameState
    Validates land play rules (main phase, stack empty, land limit).
    Creates Permanent directly (no stack), fires LAND_PLAYED and
    PERMANENT_ENTERED events.

Create server/engine/casting.test.js:
- Test canCast returns false with reason for: wrong phase (sorcery at
  instant timing), not enough mana, card not in hand.
- Test castSpell: card removed from hand, appears on stack, mana deducted.
- Test playLand: land count increments, permanent appears on battlefield.
- Test land limit: second land play in a turn is rejected.
```

**Success criteria:** All casting tests pass. Stack is LIFO — last pushed
resolves first.

---

### P7 — State-Based Actions

**What to create:**
- `server/engine/sba.js`
- `server/engine/sba.test.js`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §12 (State-Based Actions).

Create server/engine/sba.js:
- Exports: checkSBAs(state) → GameState
  Checks all SBAs listed in §12 simultaneously, applies all that
  trigger in a single pass, then checks again recursively until
  no new SBAs trigger (the loop terminates when a pass produces
  no changes).
- SBAs do not use the stack. They apply directly to state.
- SBAs do not fire triggers (triggers are the engine's concern,
  not SBAs).
- Each SBA that fires must fire the appropriate event from §7
  (e.g. CREATURE_DIED when a creature is destroyed by SBA).
- Implement all 9 SBAs listed in §12.

Create server/engine/sba.test.js with the following tests:
1. Creature with toughness 0 → destroyed (removed from battlefield,
   appears in graveyard, CREATURE_DIED event fired).
2. Creature with damage >= toughness → destroyed.
3. Indestructible creature with damage >= toughness → NOT destroyed,
   stays on battlefield.
4. Aura whose host has left the battlefield → moved to graveyard.
5. Player at 0 life → gameOver.winner set.
6. Two legendary permanents with the same cardId controlled by same
   player → one removed (controller would choose; in test, the first
   one in the array is kept).
7. Token not on battlefield → ceases to exist (verify it's not in any zone).
8. +1/+1 and -1/-1 counters on same permanent → net to one type.
9. SBA cascade: destroying a creature triggers another SBA (aura falls off).
   Verify both SBAs applied in one checkSBAs call.
```

**Success criteria:** All 9 SBA tests pass. The cascade test (test 9)
demonstrates the loop termination.

---

### P8 — Keywords

**What to create:**
- `server/engine/keywords.js`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §14 (Keyword System).

Create server/engine/keywords.js:
- Exports pure functions used by combat.js and casting.js.
- Does not modify state directly — returns values combat/casting use
  to make decisions.

Implement the following functions:
- hasKeyword(permanent, keyword) → boolean
  Checks permanent.abilities array (not the card definition — the
  current effective abilities including granted ones).
- canBlock(blocker, attacker) → boolean
  Enforces flying (only flying/reach can block), menace (need 2+
  blockers if creature has menace — this function checks the single
  pair; combat.js enforces the 2+ requirement).
- assignTrampleDamage(attacker, blockers, totalDamage) → DamageAssignment[]
  Calculates damage overflow past lethal for trample attackers.
  Lethal damage is toughness - existing damage on the blocker.
  With deathtouch, 1 damage is lethal.
- isLethal(permanent, incomingDamage, hasDeathtouch) → boolean
  Returns true if the damage would cause destruction.
- getEffectivePower(state, permanent) → number
  Computes power including +1/+1 counters, -1/-1 counters, and
  active modifiers from permanent.modifiers.
- getEffectiveToughness(state, permanent) → number
  Same for toughness.
- getProwessBonus(state, slot) → number
  Counts noncreature spells cast this turn by slot (reads turnState).
  Used to compute prowess buff for display; combat.js applies it.
```

**Success criteria:** Import keywords.js in a test file. Verify trample
damage assignment is correct: a 5/5 trample attacking into a 2/2 blocker
assigns 2 to the blocker, 3 to the player.

---

### P9 — Combat System

**What to create:**
- `server/engine/combat.js`
- `server/engine/combat.test.js`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §13 (Combat System) including the
full Slumber and Bite subsections.

Create server/engine/combat.js implementing the full combat flow
described in §13. Export the following functions:

- declareAttackers(state, slot, attackerInstanceIds) → GameState
  Validates each attacker (not tapped, no summoning sickness unless
  haste, not cantAttack). Taps attackers (unless vigilance).
  Fires CREATURE_ATTACKED for each, then ATTACKERS_DECLARED.
  Enforces mustAttack flag — permanents with it must be included
  if legally able to attack.

- declareBlockers(state, slot, blockerPairs) → GameState
  blockerPairs: [{ blockerInstanceId, attackerInstanceId }]
  Validates each blocker (not tapped, not cantBlock, flying rules,
  menace rules). Sets blocked flag on attackers. Fires CREATURE_BLOCKED,
  then BLOCKERS_DECLARED. Expects attacker damage ordering to be provided
  by separate ACTION_CHOOSE_ORDER before damage.

- assignCombatDamage(state, firstStrike) → GameState
  firstStrike=true: only first/double strike creatures deal damage.
  firstStrike=false: only non-first-strike and double strike deal damage.
  Applies trample overflow via keywords.assignTrampleDamage.
  Applies lifelink: controller gains life equal to damage dealt.
  Marks damage on permanents (permanent.damage += N).
  Fires COMBAT_DAMAGE_DEALT for each damage event.

- resolveSlumberChoice(state, instanceId, choice) → GameState
  choice: "slumber" | "skip". If "slumber", applies MODIFY_STATS
  effect per §13 Slumber section, sets flags.slumbered = true.

- resolveBiteChoice(state, instanceId, choice) → GameState
  choice: "bite" | "skip". If "bite", applies MODIFY_STATS effect
  per §13 Bite section, sets flags.bit = true.

- endCombat(state) → GameState
  Fires slumber/bite rewards for qualifying permanents.
  Resets slumbered, bit, blocked, mustAttack flags.
  Fires COMBAT_ENDED.

Create server/engine/combat.test.js:
1. Unblocked 3/3 attacker → deals 3 damage to player.
2. Blocked 3/3 vs 2/2 blocker → both take damage, blocker dies (SBA).
3. 5/5 trample vs 2/2 blocker → 2 to blocker, 3 to player.
4. Deathtouch 1/1 → kills any blocker regardless of toughness.
5. Lifelink 2/2 → controller gains 2 life when it deals damage.
6. Double block: 4/4 vs [1/1, 2/2] → controller assigns 1 to 1/1,
   3 to 2/2 (or any legal assignment).
7. Slumber: 2/2 chooses slumber → becomes 0/4 until end of combat.
8. Bite: 1/4 chooses bite → becomes 4/1 until end of combat.
9. Vigilance: creature attacks and is NOT tapped.
10. Menace: single blocker assignment is rejected (returns error state
    or throws).
```

**Success criteria:** All 10 combat tests pass.

---

### P10 — Triggered Abilities + Trigger Registry

**What to create:**
- `server/engine/triggers.js`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §15 (Triggered Abilities).

Create server/engine/triggers.js:

The trigger system listens to events fired through events.js and
queues matching triggered abilities onto state.triggers[].

Exports:
- registerCardTriggers(cardId, abilities)
  Called by cardLoader for each card with triggered abilities.
  Registers handlers on the event bus.

- drainTriggerQueue(state) → GameState
  Called when a player would receive priority.
  Takes all items in state.triggers[], orders them APNAP (§15),
  creates StackItems for each, pushes them to state.stack[].
  Clears state.triggers[].
  Returns new state.

- registerHandler(eventType, handler)
  Internal — adds a trigger condition check to a given event type.

Trigger resolution flow (per §15):
1. An event fires through events.js.
2. All registered trigger handlers for that event type run.
3. Each checks: is the source permanent on the battlefield?
   Does the optional condition pass?
4. If yes: push a PendingTrigger to state.triggers[].
5. When a player would receive priority, drainTriggerQueue() is
   called. Triggers go APNAP onto the stack.
6. Player receives priority.

Important: triggers check the state AT THE TIME the event fires,
not at the time they resolve. Capture the relevant state into the
PendingTrigger.sourceEvent field.

Implement handlers for keyword-triggered abilities:
- Prowess: subscribe to SPELL_CAST, check if spell is a noncreature,
  queue a ModifyStats trigger on each creature with prowess the
  active player controls.
- Lifelink: handled in combat.js directly, NOT through the trigger
  system (lifelink is simultaneous with damage).
```

**Success criteria:** Write a manual integration test: create a
Steadfast Pup on the battlefield, have it block, fire the BLOCKS event,
verify a PendingTrigger appears in state.triggers[]. Call
drainTriggerQueue and verify the trigger appears on state.stack[].

---

## Phase 3 — Card Handlers

---

### P11 — Nano Card Handlers

**What to create:**
- `server/engine/cardHandlers.js` (Nano section — 12 handlers)

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §17 (Card Handler System).

Create server/engine/cardHandlers.js.

This file exports:
  export const handlers = {}

Implement the following 12 Nano handlers. Each handler is an object
with only the hook functions it needs (onResolve, onTrigger, onETB,
onLeavesBattlefield, customCombatHook) — do not implement unused hooks.

Use only executeEffect(), events.fire(), and state manipulation
through the effect system. No direct state mutation.

Handlers to implement:

nano_the_good_years
  onETB: nothing. customCombatHook: nothing.
  The Year counter increment is a triggered ability (declarative).
  onTrigger: when Year counters reach 7, sacrifice this, create
  the In Memory token (7/7 white Dog Spirit, flying, indestructible,
  legendary) using CREATE_TOKEN effect with the token from tokens.json.

nano_separation_anxiety
  The permanent listens for PERMANENT_LEFT events.
  onTrigger: capture power at the moment of leaving (read from
  sourceEvent.power), execute DEAL_DAMAGE to any target equal to
  that power.

nano_overprotective
  onTrigger: when a DAMAGE_DEALT event targets the controller,
  redirect it to target Dog they control instead (controller chooses).
  If the Dog would be destroyed by that damage, SACRIFICE it instead
  (bypasses indestructible; deathtouch still applies).

nano_the_pack_remembers
  onTrigger: intercept CREATURE_DIED for Dogs the controller owns.
  Instead of going to graveyard, exile them with castableFrom: true
  and additionalCost: { C: 1 } (the +1 generic tax).

nano_territorial_challenge
  onTrigger: when opponent casts a creature spell, queue a fight
  between target Dog the controller controls and the incoming creature
  when it ETBs. Prompt controller to choose which Dog fights.

nano_the_nose_knows
  onResolve: look at target player's hand. Controller chooses a
  nonland card. Exile it with castableFrom: true and
  additionalCost: { generic: 2 }. Prompt target player to
  acknowledge (hidden information — only controller sees the hand).

nano_it_followed_me_home
  onResolve: execute GAIN_CONTROL on target creature with power <=
  number of Dogs controller controls. Add "Dog" to the permanent's
  subtypes array for as long as controller controls it. When
  PERMANENT_LEFT fires for this creature, remove the Dog subtype.

nano_off_the_counter
  onResolve: execute GAIN_CONTROL on target artifact with CMC <= 3.
  If that artifact is a token, instead: sacrifice it immediately
  and execute DRAW_CARDS { amount: 2 } for the controller.

nano_wont_drop_it
  onLeavesBattlefield: when this Aura would go to the graveyard
  from the battlefield (for any reason — host left, enchantment
  destroyed, etc.), return it to its owner's hand instead.
  Execute RETURN_TO_HAND on itself.

nano_wont_leave_your_side
  onTrigger: whenever controller would lose 3 or more life from a
  single source, prevent 2 of that damage. (Requires intercepting
  the damage event before it applies.)
  onTrigger: at beginning of controller's end step, if they lost
  life this turn, gain 1 life.

nano_knows_the_way_home
  onResolve: return target Dog from graveyard to hand. If that Dog
  had flags.slumbered === true when it last left the battlefield
  (read from sourceEvent to find the last CREATURE_DIED event for
  this card and check the state at that time), return it to the
  battlefield instead.

nano_muddy_floor_clean_heart
  onETB: each opponent discards a card (DISCARD_CARDS effect).
  Register a persistent listener: whenever any opponent discards
  a card for any reason (CARD_DISCARDED event, controller !== self),
  gain 1 life (GAIN_LIFE) and create a Nap token (CREATE_TOKEN).
```

**Success criteria:** Each handler can be imported and called with a
minimal test state without throwing. At least nano_separation_anxiety,
nano_the_pack_remembers, and nano_wont_drop_it should have unit tests
verifying their core behavior.

---

### P12 — M21 Card Handlers

**What to create:**
- `server/engine/cardHandlers.js` (M21 section — add to existing file)

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §17 (Card Handler System), specifically
the M21 handler list.

Add the following 17 implemented M21 handlers to the existing handlers
object in cardHandlers.js. The 6 planeswalker stubs (implemented: false)
do not need handlers — they will never be called.

m21_terror_of_the_peaks
  onETB: whenever any creature enters the battlefield under controller's
  control, deal damage equal to that creature's power to any target.
  Prompt for target. Stack as a triggered ability.

m21_elder_gargaroth
  customCombatHook: whenever it attacks or blocks, queue a CHOOSE_MODAL
  trigger. Options: [CREATE_TOKEN beast_3_3, GAIN_LIFE 3, DRAW_CARDS 1].
  Controller chooses one.

m21_brash_taunter
  Static: this creature must be blocked if able (set flags.mustBeBlocked
  on ETB, clear on leave).
  onTrigger: whenever it is dealt damage (COMBAT_DAMAGE_DEALT or
  DAMAGE_DEALT targeting this permanent), deal that much damage to
  target opponent or planeswalker.

m21_mangara_the_diplomat
  onTrigger: whenever an opponent attacks with 2+ creatures in a single
  attack declaration (check ATTACKERS_DECLARED event, count attackers
  controlled by opponent), draw a card.
  onTrigger: whenever an opponent casts their second spell this turn
  (check turnState.spellsCastByPlayer[opponent] === 2 on SPELL_CAST),
  draw a card.

m21_liliana_standard_bearer
  onETB: draw cards equal to turnState.creaturesDeadThisTurn.

m21_rin_and_seri_inseparable
  onTrigger: whenever controller casts a Dog spell (SPELL_CAST, check
  card subtypes), create a 1/1 white Cat token.
  onTrigger: whenever controller casts a Cat spell, create a 1/1 white
  Dog token.
  Activated ability (in the declarative schema, but handled here due to
  sac cost): tap + sac a Dog + sac a Cat: deal damage equal to Dog count
  to any target, gain life equal to Cat count.

m21_grim_tutor
  onResolve: execute SEARCH_LIBRARY with filter {} (any card),
  count: 1, putInto: "hand". Trigger SHUFFLE_LIBRARY after.
  Controller loses 3 life.

m21_cultivate
  onResolve: execute SEARCH_LIBRARY { type: "Land", supertype: "Basic" }
  count: 2, putInto: "hand" initially. Then prompt controller to choose
  one to put onto the battlefield tapped instead.
  Execute SHUFFLE_LIBRARY.

m21_azusa_lost_but_seeking
  onETB: set state.players[controller].maxLandsPerTurn = 3.
  onLeavesBattlefield: reset maxLandsPerTurn to 1.

m21_village_rites
  The additional cost (sacrifice creature) is handled declaratively
  in the card schema. Handler only needed for the draw effect.
  onResolve: DRAW_CARDS { amount: 2 }.

m21_peer_into_the_abyss
  onResolve: target player draws cards equal to Math.ceil(their
  library.length / 2), then discards that many cards.

m21_radha_heart_of_keld
  Static: "As long as it's your turn, has first strike" — implemented
  as a condition on the keyword in keywords.js by checking
  state.turn.activePlayer === permanent.controller.
  customCombatHook (attack): look at top card of library. If it's a
  land, may put it onto the battlefield tapped.

m21_selfless_savior
  Activated ability (declarative schema): sacrifice self → target
  creature gains indestructible until end of turn.
  Handler only for the indestructible grant:
  onResolve: GAIN_KEYWORD { keyword: "indestructible", expires: "end_of_turn" }.

m21_ghostform
  Aura grants flying and haste (declarative).
  onTrigger: when enchanted creature dies (CREATURE_DIED where
  permanent.attachments includes this aura's instanceId),
  RETURN_TO_HAND the creature.

m21_baneslayer_angel
  Static: "protection from Demons and Dragons" — implemented as a
  targeting restriction in casting.js: spells/abilities controlled by
  an opponent cannot target this creature if the source is a Demon or
  Dragon (check source card subtypes). Combat: cannot be blocked by
  Demons or Dragons.

m21_containment_priest
  onTrigger: whenever a nontoken permanent would enter the battlefield
  without being cast (i.e. via effect, reanimation, etc.), exile it
  instead. Check PERMANENT_ENTERED event: if fromZone !== "stack",
  intercept and EXILE_PERMANENT.

m21_primal_might
  onResolve: target creature gets +X/+X until end of turn (X = xValue).
  Then fight between that creature and target creature opponent controls.
```

**Success criteria:** All 17 handlers export without errors. At minimum,
m21_terror_of_the_peaks and m21_mangara_the_diplomat should have unit
tests.

---

## Phase 4 — Server

---

### P13 — Express Server + Socket Room

**What to create:**
- `server/index.js`
- `server/gameServer.js`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §3 (Networking Model), §19 (Socket
Protocol), §29 (Game Room Lifecycle), and §32 (Build and Deployment).

Create server/index.js:
- Creates an Express app and an HTTP server.
- Attaches Socket.io to the HTTP server.
- Imports and calls initGameServer(io) from gameServer.js.
- Serves client/dist/ as static files (§32.4).
- Catch-all route returns client/dist/index.html for client-side routing.
- Reads PORT from process.env (default 3000).
- Logs "NanoTheGathering server running on port {PORT}".

Create server/gameServer.js:
- Exports initGameServer(io).
- Maintains a single Room object (§29.1) with state "idle".
- On socket connect:
  - Assigns the socket to p1 or p2 slot (first connected = p1).
  - If both slots full, emits PLAYER_ASSIGNED to each.
  - Emits ROOM_STATE to the connecting player.
  - If a slot is already taken (reconnect within 60s), reassigns
    the socket to that slot and emits full GAME_STATE_UPDATE.
- Handles ACTION_SELECT_DECK: stores deck for that player's slot.
  Emits updated ROOM_STATE to both.
- Handles ACTION_START_GAME:
  - Validates both decks present and legal (§24).
  - Rejects with ACTION_REJECTED if invalid.
  - Runs game initialization (§23): coin flip, shuffle, deal 7,
    set room.state = "active".
  - Emits PROMPT_MULLIGAN to both players.
- Handles ACTION_KEEP_HAND and ACTION_MULLIGAN (§23.2).
- Handles ACTION_CONCEDE: sets winner, emits GAME_OVER.
- Handles ACTION_REMATCH: re-runs game initialization with same decks.
- On socket disconnect: starts 60-second timer. If not reconnected,
  emits GAME_OVER with reason "opponent_disconnected" to the other player.
- Wraps all action handlers in try/catch. On error: emits SERVER_ERROR
  to both clients, logs to console.error.
- After every game state change: calls personalizeState(state, slot)
  for each player and emits GAME_STATE_UPDATE with animations.

Do not implement individual game actions (cast, attack, etc.) in this
prompt — that is the next prompt.
```

**Success criteria:** Server starts on port 3000. Two browser tabs can
connect and both receive PLAYER_ASSIGNED. Selecting decks and starting
a game sends PROMPT_MULLIGAN to both.

---

### P14 — Game Action Router + Animation Builder

**What to create:**
- Add to `server/gameServer.js` (game action handlers)
- `server/gameServer.buildAnimationHints.js`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §19 (Socket Protocol — all action
types), §27 (Animation System — §27.5 buildAnimationHints), and
§11 (Stack & Priority).

Add socket handlers to gameServer.js for all remaining game actions:

ACTION_PASS_PRIORITY → priority.passPriority()
ACTION_CAST_SPELL → casting.castSpell()
ACTION_PLAY_LAND → casting.playLand()
ACTION_ACTIVATE_ABILITY → find permanent, find ability, validate cost,
  execute as stack item (non-mana) or immediately (mana ability).
ACTION_DECLARE_ATTACKERS → combat.declareAttackers()
ACTION_DECLARE_BLOCKERS → combat.declareBlockers()
ACTION_CHOOSE_TARGET → find pending prompt, resolve with chosen targets
ACTION_CHOOSE_MODAL → find pending prompt, resolve with chosen index
ACTION_CHOOSE_ORDER → set blocker damage order on an attacker
ACTION_CHOOSE_SACRIFICE → resolve a pending additional cost prompt
ACTION_SEARCH_CHOICE → resolve a pending library search prompt
ACTION_SLUMBER_CHOICE → combat.resolveSlumberChoice()
ACTION_BITE_CHOICE → combat.resolveBiteChoice()

Each handler must:
1. Verify it is the sender's turn / they have priority (reject otherwise).
2. Pass action to the appropriate engine function.
3. Call checkSBAs(state) after any state change.
4. Call drainTriggerQueue(state) before granting priority.
5. Build animation hints and emit GAME_STATE_UPDATE to both players.

Create server/gameServer.buildAnimationHints.js:
- Exports buildAnimationHints(firedEvents, prevState, nextState) →
  AnimationHint[]
- Pure function. Maps GameEvent types to AnimationHint objects per the
  table in §27.4.
- One AnimationHint per meaningful visual change. Order matters —
  hints play sequentially on the client.
- Example mappings:
  CARD_DRAWN → CARD_DRAW hint with player and cardId
  SPELL_CAST → CARD_CAST hint
  PERMANENT_TAPPED → CARD_TAP hint with instanceId
  CREATURE_DIED → PERMANENT_DIES hint
  COMBAT_DAMAGE_DEALT → DAMAGE_FLOAT hint with amount
  LIFE_GAINED / LIFE_LOST → LIFE_CHANGE hint
  COUNTER_ADDED → COUNTER_ADD hint
```

**Success criteria:** Two players can connect, start a game, and complete
a full turn cycle: draw → play land → cast creature → pass → opponent passes
→ next turn. All actions route correctly and state updates emit to both.

---

## Phase 5 — Ingest Script

---

### P15 — Scryfall Ingestion Script

**What to create:**
- `scripts/ingest-m21.js`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §25 (Scryfall Data Ingestion) in full.

Create scripts/ingest-m21.js implementing the exact flow in §25.1:

1. Fetch the Scryfall bulk data index and find the "default_cards" entry.
2. Download the bulk JSON (stream to a temp file to avoid memory issues).
3. Parse and filter to set === "m21", excluding digital-only and token
   layout cards.
4. For each card, map Scryfall fields to the Card schema (§5.1) as
   described in §25.1 step 4. Start with implemented: false and empty
   abilities/keywords arrays.
5. For DFCs, handle as specified in §25.3.
6. Download card images to client/public/images/cards/m21/{scryfallId}.jpg.
   - Download in batches of 10.
   - 100ms delay between batches.
   - Skip if file already exists.
   - Use card.image_uris.normal (or card.card_faces[0].image_uris.normal).
7. Write data/m21_cards.json with pretty-print (2-space indent).
8. Log the summary line from §25.1 step 7.

Use only Node.js built-ins (fetch, fs/promises, path, stream/promises).
Make the script robust: if the Scryfall API is unreachable, exit with a
clear error message. If an individual image download fails, log a warning
and continue.

The script should be runnable as: node scripts/ingest-m21.js
```

**Success criteria:** Running the script produces `data/m21_cards.json`
with 259+ card objects and downloads ~259 images to the m21/ folder.
Re-running skips existing images (idempotent).

---

## Phase 6 — Client Foundation

---

### P16 — React App + Routing + Stores

**What to create:**
- `client/src/main.jsx`
- `client/src/App.jsx`
- `client/src/store/gameStore.js`
- `client/src/store/deckStore.js`
- `client/src/socket.js`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §20 (Client State), §27.2 (Client
State Separation for animations), §28 (UI Routing), and §33
(Dependencies — exact package names).

Create client/src/socket.js:
- Creates and exports a single Socket.io client instance.
- Connects to the server at window.location.origin (same host/port).
- Does not connect until connect() is explicitly called.
- Exports the socket instance directly — not a hook.

Create client/src/store/gameStore.js using Zustand:
- Implement the exact store shape from §20, including:
  displayState, pendingState, animationQueue, isAnimating,
  playerSlot, roomState, pendingPrompt, connectionStatus.
- Implement onStateUpdate(msg): stores pendingState and animationQueue.
  If not already animating, starts the animation queue runner.
- Animation queue runner: for each hint in animationQueue, dispatches
  a custom DOM event "ntg:animate" with the hint as detail, waits
  hint.duration ms, then moves to the next. When done, sets
  displayState = pendingState, clears queue, sets isAnimating = false.
- Implement sendAction(type, payload): emits via socket.
- Wire all GAME_STATE_UPDATE, ROOM_STATE, PLAYER_ASSIGNED, GAME_OVER,
  ACTION_REJECTED, and PROMPT_* socket events to store handlers.

Create client/src/store/deckStore.js using Zustand:
- Persists to localStorage key "ntg_decks".
- Implements all operations from §20: saveDeck, deleteDeck, setActive,
  importDeck (parse JSON string), exportDeck (stringify with indent).
- On load, reads existing decks from localStorage.

Create client/src/App.jsx with React Router v6:
- Defines all routes from §28.1.
- Wraps routes in a persistent top nav bar with links to all pages.
- The nav bar is hidden when roomState === "active".

Create client/src/main.jsx:
- Entry point. Renders <App /> into #root.
```

**Success criteria:** `npm run dev` in client/ shows the app. Navigating
between routes works. Zustand devtools (if installed) shows both stores.
The socket connects when the component mounts and logs the ROOM_STATE.

---

## Phase 7 — Game UI

---

### P17 — Card Component + Overlay System

**What to create:**
- `client/src/ui/components/Card.jsx`
- `client/src/ui/components/TokenFace.jsx`
- `client/src/ui/components/Card.css`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §22 (UI Card Rendering System) in full,
including all subsections (22.1 through 22.8).

Create client/src/ui/components/Card.jsx:

This component renders a single permanent on the battlefield or in hand.
Props: { permanent, card, onClick, onRightClick, size }
  size: "battlefield" | "hand" | "gallery"

Structure per §22.1:
  <div className="card-wrapper" data-instance-id={permanent?.instanceId}>
    {card.imageUri
      ? <img src={card.imageUri} className="card-image" alt={card.name} />
      : <TokenFace card={card} />}
    <div className="card-overlays" style={{ pointerEvents: "none" }}>
      {/* Counter badge — §22.2 */}
      {/* P/T overlay — §22.2, only when modified */}
      {/* Keyword badges — §22.2 */}
    </div>
  </div>

Counter badge: render for each counter type in permanent.counters that
is non-zero. Position per §22.2.

P/T overlay: compute effectivePower and effectiveToughness from counters
and modifiers. Only render if different from card.power/card.toughness.
Position per §22.2. Do NOT render a strikethrough on the card image.

Keyword badges: render one badge per item in permanent.modifiers where
type === "keyword_grant". Color per §22.2. Max 3 visible, collapse to
"N effects" if more. Position per §22.2.

Apply .tapped class when permanent.tapped === true (CSS handles rotation).
Apply .slumbered class when permanent.flags.slumbered === true.
Apply .has-trigger-on-stack class per §22.7.
Apply .token class when permanent.flags.isToken === true.

Right-click opens the card zoom (§28.3 — emit a custom event
"ntg:zoom" with the card data; GamePage listens and renders the modal).

Create client/src/ui/components/TokenFace.jsx:
- Renders a styled card face for tokens without images (Nap tokens, etc.)
- Shows: name, type line, rules text, P/T if applicable.
- Color scheme matches the token's color.

Create Card.css with the card styling per the design system established
in the mockup: gold/black palette, Eagle Lake for names, EB Garamond for
rules text. Include tapped rotation, slumber border, stacking styles.
```

**Success criteria:** Render a Card with a mock permanent and card object.
Counter badge appears for +1/+1 counters. P/T overlay appears only when
modified. Tapped card rotates 90°.

---

### P18 — Game Board Layout

**What to create:**
- `client/src/ui/pages/GamePage.jsx`
- `client/src/ui/components/Battlefield.jsx`
- `client/src/ui/components/Hand.jsx`
- `client/src/ui/components/InfoBar.jsx`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §28.3 (GamePage States) and the game
board layout from the mockup (vertical split: opponent zone / center strip /
player zone, with right sidebar).

Create client/src/ui/pages/GamePage.jsx:
- Reads displayState and roomState from gameStore.
- Renders three internal states (§28.3):
  Idle/Waiting: empty board zones, centered "Waiting for opponent..."
    panel showing local IP address (window.location.hostname) and a
    disabled "Start Game" button (enabled when both players connected
    and both decks selected).
  Active: full game board.
  Finished: frozen board + centered overlay with winner + Rematch/Exit.
- Listens for "ntg:zoom" custom events and renders a full-screen card
  zoom modal when triggered. Clicking anywhere outside the zoomed card
  or right-clicking dismisses it. The modal shows: full card image,
  current counters, active modifiers, current effective P/T.
- The nav bar is hidden when roomState === "active".

Create client/src/ui/components/Battlefield.jsx:
- Props: { permanents, cards, controller, isActive }
- Renders two rows: non-land permanents and land permanents.
- Groups same-cardId lands into stacks per §22.5.
- Applies priority border styling when isActive is true.
- Each permanent renders as a Card component.

Create client/src/ui/components/Hand.jsx:
- Props: { cards, isOpponent }
- isOpponent=true: renders card backs (count from cards.count).
- isOpponent=false: renders full Card components with hover lift.

Create client/src/ui/components/InfoBar.jsx:
- Props: { player, playerState, isBottom }
- Shows: player name, life total (Eagle Lake font, large), mana pool
  pips (filled/empty colored circles per color), library count,
  graveyard count, exile count.
- Bottom bar: also shows "Pass Priority" button (disabled when player
  doesn't have priority) and current phase label.
```

**Success criteria:** With a mock displayState, the full game board
renders with both players' zones, hand card backs for opponent, hand
cards for self, and the center strip visible.

---

### P19 — Stack Panel, Phase Bar, and Sidebar

**What to create:**
- `client/src/ui/components/StackPanel.jsx`
- `client/src/ui/components/PhaseBar.jsx`
- `client/src/ui/components/GameLog.jsx`
- `client/src/ui/components/ManaPool.jsx`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §10 (Turn Structure — phase/step
names), §11 (Stack), §27 (Animation System — STACK_PUSH/STACK_RESOLVE),
and the mockup design.

Create client/src/ui/components/StackPanel.jsx:
- Reads state.stack from displayState.
- Renders stack items LIFO (index 0 at top — resolves first).
- Each item shows: card name, type, effect description, controller.
- Items with pending prompts are highlighted.
- "Pass Priority" button at the bottom. Disabled if not player's priority.
- Listens for "ntg:animate" events of type STACK_PUSH: animates item
  sliding in from the right. STACK_RESOLVE: animates item collapsing.

Create client/src/ui/components/PhaseBar.jsx:
- Reads phase, step, and priority from displayState.
- Renders all steps as pills in order per §10.
- Current step: bright gold highlight.
- Completed steps (earlier in same turn): muted gold.
- Upcoming steps: dark/inactive.
- Shows whose priority it is below the steps.

Create client/src/ui/components/GameLog.jsx:
- Reads state.log from displayState.
- Renders the last 20 log entries, newest at top.
- Your actions highlighted in gold; opponent's in muted gold.

Create client/src/ui/components/ManaPool.jsx:
- Props: { manaPool }
- Renders one pip per color (W/U/B/R/G/C).
- Filled pip: colored circle with the amount as a number if > 1.
- Empty pip: dark circle outline.
```

**Success criteria:** Stack panel shows items in LIFO order. Phase bar
highlights the correct step. Passing priority in the game triggers the
phase bar to advance.

---

### P20 — Animations

**What to create:**
- `client/src/ui/animations.css`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §27 (Animation System), specifically
§27.3 (queue runner — already implemented in gameStore.js) and §27.4
(vocabulary table).

Create client/src/ui/animations.css defining CSS keyframes for each
animation type in §27.4:

@keyframes card-draw: card translates from a "library" position
  (top-right of the game board) to a "hand" position (bottom of screen).
  Use transform: translate() with approximate positions.

@keyframes card-cast: card scales up slightly (1.0 → 1.05) and
  translates toward the stack panel position, then fades out.

@keyframes card-tap: rotate from 0deg to 90deg smoothly.

@keyframes card-untap: rotate from 90deg to 0deg smoothly.

@keyframes permanent-enters: fade in (opacity 0→1) and translate up
  slightly (translateY 12px → 0).

@keyframes permanent-dies: fade out (opacity 1→0) and translate down
  (translateY 0 → 12px).

@keyframes permanent-exiles: rotate 180deg and fade out simultaneously.

@keyframes damage-float: a number element (the damage amount) floats
  upward (translateY 0 → -40px) and fades (opacity 1→0).

@keyframes life-change: a ±N indicator appears next to the life total,
  translates up slightly, and fades.

@keyframes stack-push: stack item translates in from the right
  (translateX 60px → 0) and fades in.

@keyframes stack-resolve: stack item scales down vertically
  (scaleY 1 → 0) and fades out.

@keyframes counter-add: counter badge scales from 0 to 1.1 to 1.0
  (bounce effect).

The "ntg:animate" event handler in gameStore.js adds a CSS class to the
relevant DOM element (found by data-instance-id or a game-log element),
then removes it after hint.duration ms. Name the classes to match:
.anim-card-draw, .anim-card-cast, .anim-card-tap, etc.

The damage float and life change animations require creating a temporary
DOM element, positioning it over the target, running the animation, and
removing it after. Implement a createFloatingLabel(text, targetEl, css)
helper in a separate animations.js file.

Wrap all animations in @media (prefers-reduced-motion: no-preference)
so users who prefer reduced motion see instant transitions.
```

**Success criteria:** Drawing a card plays the card-draw animation.
A creature dying plays the permanent-dies animation. Animations respect
prefers-reduced-motion.

---

## Phase 8 — Gallery and Deck Builder

---

### P21 — Gallery Page

**What to create:**
- `client/src/ui/pages/GalleryPage.jsx`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §28 (UI Routing) and the gallery
design from the mockup.

Create client/src/ui/pages/GalleryPage.jsx:

Layout: filter sidebar (left, fixed width) + card grid (right, scrollable).

Filter sidebar:
- Color identity toggles (W/U/B/R/G) — multi-select, toggle on/off.
- Card type selector (Creature/Instant/Sorcery/Enchantment/Artifact/Land).
- Set selector (Nano/M21/All).
- Rarity selector (C/U/R/M) — multi-select.
- Search input: filters by card name and oracle text (case-insensitive).

Card grid:
- Uses CSS grid: repeat(auto-fill, minmax(170px, 1fr)).
- Each card: aspect-ratio 5/7, shows card image (or TokenFace if none),
  card name, mana cost, type line, rarity pip at bottom.
- Right-click: zoom modal same as GamePage zoom behavior.
- Hover: scale up slightly with a gold border.

Data: import getAllCards() from cardLoader via a fetch to a GET /api/cards
endpoint (add this route to server/index.js — returns the merged card
array as JSON). Filter client-side using the active filters.

Result count displayed above the grid: "Showing {n} of {total} cards".
```

**Success criteria:** Gallery renders all implemented cards. Filters
reduce the visible set correctly. Search finds cards by name and text.

---

### P22 — Deck Builder

**What to create:**
- `client/src/ui/pages/DeckListPage.jsx`
- `client/src/ui/pages/DeckEditorPage.jsx`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §5.7 (Deck Schema), §24 (Deck
Validation rules), and §28 (UI Routing — /deck-builder routes).

Create client/src/ui/pages/DeckListPage.jsx (/deck-builder):
- Lists all saved decks from deckStore.
- Each deck entry shows: name, card count, format, last edited date.
- Buttons: Edit, Delete, Export (downloads JSON file), Set as Active.
- "New Deck" button → navigate to /deck-builder/new.
- Import button: file input accepting .json, calls deckStore.importDeck.

Create client/src/ui/pages/DeckEditorPage.jsx (/deck-builder/:id):
- Split layout: card browser (left) + deck list (right).
- Card browser is a compact version of GalleryPage with the same filters.
  Clicking a card adds one copy to the deck (up to the 4-of limit).
- Deck list shows cards grouped by type, with counts. Click to remove.
- Footer shows: card count, mana curve (horizontal bar chart of CMC 0–7+),
  color distribution (pip counts).
- Validation panel: shows any violations from §24 in real time.
- Save button: calls deckStore.saveDeck. Disabled if validation fails.
- Deck name is editable inline.
- Format selector: "Nano Only" or "Nano + M21".
```

**Success criteria:** Create a new deck, add 60 cards, verify the
validation panel shows no errors, save it, and see it in the deck list.
Export the deck as JSON and import it back successfully.

---

## Phase 9 — Remaining Pages + Polish

---

### P23 — Landing Page + Rules Page + Toast

**What to create:**
- `client/src/ui/pages/LandingPage.jsx`
- `client/src/ui/pages/RulesPage.jsx`
- `client/src/ui/components/Toast.jsx`

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §28.1 (routes), §30.1 (toast
behavior), and the landing page design from the mockup.

Create client/src/ui/pages/LandingPage.jsx:
- Hero section: "NanoTheGathering" in Eagle Lake at large size (60px+),
  subtitle in EB Garamond italic, gold divider with ✦ ornament.
- Two CTAs: "Start a Game" (→ /game) and "View the Cards" (→ /gallery).
- Three feature cards below the hero (Nano Set, M21 Compatible,
  Real Rules Engine) as described in the mockup.
- Full gold/black color scheme per the design system.

Create client/src/ui/pages/RulesPage.jsx:
- Static content page covering:
  - Turn structure (phases and steps from §10)
  - The stack and priority (from §11)
  - Combat flow (from §13)
  - Nano mechanics: Slumber, Bite, Fetch, Nap tokens — explained in
    plain language with examples.
  - State-based actions (from §12, simplified)
- Styled with EB Garamond for body text, Eagle Lake for headings.

Create client/src/ui/components/Toast.jsx:
- Renders a non-blocking toast notification at the bottom of the screen.
- Consumes ACTION_REJECTED events from gameStore via a subscription.
- Auto-dismisses after 3 seconds.
- Maximum 1 toast visible at a time; new toast replaces old.
- Positioned bottom-center, above the player info bar.
- Styling: dark warm background, gold border, EB Garamond text.
- Mount Toast in App.jsx so it's available on all pages.
```

**Success criteria:** Landing page matches the mockup design. Rules page
is readable and accurate. Toast appears when an action is rejected and
auto-dismisses.

---

## Phase 10 — Nano Card Data

---

### P24 — Nano Card Data (nano_cards.json)

**What to create:**
- `data/nano_cards.json`

> **Note:** This is a data authoring prompt, not a code prompt. It is
> large and may need to be split across 2–3 sessions by rarity or color.
> Suggested splits: commons/uncommons first (50 cards), then rares (20 cards).

**Prompt:**
```
Read ARCHITECTURE.md, focusing on §5.1 (Card Schema), §5.2 (Mana Cost),
§5.3 (Ability Schema), §14 (Keyword System), and §17 (Card Handler System
— handler names for complex cards).

Create data/nano_cards.json as a JSON array containing all 70 Nano cards
defined in the card design documents. For each card:

1. id: "nano_{snake_case_name}" (e.g. "nano_steadfast_pup")
2. name: exact card name
3. set: "nano"
4. scryfallId: null
5. imageUri: "/images/cards/nano/nano_{snake_case_name}.jpg"
6. cost: use the ManaCost schema (§5.2)
7. cmc: total converted mana cost (X counts as 0)
8. color: array of color identifiers
9. type, subtypes, supertypes: from card type line
10. power, toughness: for creatures (null for non-creatures)
11. keywords: static keywords only (flying, trample, vigilance, etc.)
    Do NOT include slumber or bite here — they are ability triggers.
12. abilities: declarative ability array. For cards with handlers,
    leave abilities: [] and set handler to the handler name from §17.
13. handler: the key from cardHandlers.js if listed in §17, else null.
14. implemented: true for all Nano cards (they are all designed and ready).
15. rarity: common/uncommon/rare/mythic
16. flavorText: from the card design documents
17. artPrompt: from the image generation prompts document

Cards with handlers (from §17, nano set): set handler and leave abilities [].
All other cards: fill abilities[] fully using the TriggeredAbility,
ActivatedAbility, and StaticAbility schemas.

Include all Nap-generating lands in landTypes for basic lands.
```

**Success criteria:** cardLoader.js loads the file without errors.
`getImplementedCards()` returns 70 cards. At least 5 cards' abilities
arrays are correct enough to trigger properly in the engine.

---

## Completion Checklist

Before considering the project playable:

- [ ] P1–P3: Scaffold and data layer complete
- [ ] P4–P10: Full engine with tests passing
- [ ] P11–P12: All 35 card handlers implemented
- [ ] P13–P14: Server connects two players and routes actions
- [ ] P15: M21 cards ingested and images downloaded
- [ ] P16: Client stores and socket connected
- [ ] P17–P20: Full game board renders and animates
- [ ] P21–P22: Gallery and deck builder functional
- [ ] P23: Landing, rules, toast complete
- [ ] P24: nano_cards.json fully authored
- [ ] Manual test: complete game to conclusion (life total → 0)
- [ ] Manual test: slumber saves a creature in combat
- [ ] Manual test: Terror of the Peaks ETB trigger resolves correctly

---

## Post-V1 Backlog (do not start during initial build)

- Enable M21 implemented cards one by one after manual testing
- Planeswalker subsystem (§21 — deferred)
- Replacement effects (§21 — deferred)
- Phasing (§21 — deferred)
- Sound effects
- Mobile/tablet layout
- Draft mode (sealed deck from random card pool)
