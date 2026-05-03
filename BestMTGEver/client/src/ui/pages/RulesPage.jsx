import React, { useState } from 'react'
import './RulesPage.css'

// ─── Section component ─────────────────────────────────────────────────────────

function Section({ id, title, children }) {
  const [open, setOpen] = useState(true)

  return (
    <section className="rules-section" id={id}>
      <button className="rules-section-header" onClick={() => setOpen(o => !o)}>
        <span className="rules-section-title">{title}</span>
        <span className="rules-section-chevron">{open ? '▲' : '▼'}</span>
      </button>
      {open && <div className="rules-section-body">{children}</div>}
    </section>
  )
}

// ─── RulesPage ─────────────────────────────────────────────────────────────────

export default function RulesPage() {
  return (
    <div className="rules-page">
      <div className="rules-container">
        <div className="rules-hero">
          <h1 className="rules-title">How to Play</h1>
          <p className="rules-subtitle">
            NanoTheGathering follows the core rules of Magic: The Gathering.
            This page covers everything implemented in the engine.
          </p>
        </div>

        <div className="rules-divider" />

        {/* ── Turn Structure ─────────────────────────────────────────── */}
        <Section id="turn" title="Turn Structure">
          <p>Each turn proceeds through these phases in order:</p>
          <ol className="rules-list rules-list--ordered">
            <li>
              <strong>Beginning Phase</strong>
              <ul className="rules-list">
                <li><em>Untap Step</em> — the active player untaps all their permanents. No player receives priority.</li>
                <li><em>Upkeep Step</em> — triggers that say "at the beginning of your upkeep" go on the stack. Priority is passed.</li>
                <li><em>Draw Step</em> — the active player draws a card (skipped on the very first turn of the game). Priority is passed.</li>
              </ul>
            </li>
            <li>
              <strong>Pre-Combat Main Phase</strong> — play lands, cast spells. The active player receives priority first.
            </li>
            <li>
              <strong>Combat Phase</strong>
              <ul className="rules-list">
                <li><em>Beginning of Combat</em> — triggers check.</li>
                <li><em>Declare Attackers</em> — active player declares which creatures attack.</li>
                <li><em>Declare Blockers</em> — defending player declares blockers.</li>
                <li><em>Combat Damage</em> — creatures deal damage simultaneously.</li>
                <li><em>End of Combat</em> — "until end of combat" effects end.</li>
              </ul>
            </li>
            <li>
              <strong>Post-Combat Main Phase</strong> — same as pre-combat main. Lands played in the pre-combat main still count.
            </li>
            <li>
              <strong>Ending Phase</strong>
              <ul className="rules-list">
                <li><em>End Step</em> — "at end of turn" triggers fire.</li>
                <li><em>Cleanup Step</em> — damage is removed from creatures. "Until end of turn" effects end. Hand size is enforced (discard to 7). No priority unless a trigger fires.</li>
              </ul>
            </li>
          </ol>
        </Section>

        {/* ── Priority & the Stack ───────────────────────────────────── */}
        <Section id="stack" title="Priority & the Stack">
          <p>
            The <strong>stack</strong> is where spells and abilities wait to resolve. Only one spell or ability resolves at a time.
          </p>
          <ul className="rules-list">
            <li>After any player casts a spell or activates an ability, both players receive priority in turn order before anything resolves.</li>
            <li>When both players pass priority in succession with the stack in the same state, the top item resolves.</li>
            <li>After an item resolves, the active player receives priority again.</li>
            <li>When the stack is empty and both players pass, the current phase or step ends.</li>
            <li><strong>Instants</strong> can be cast any time you have priority. <strong>Sorceries</strong>, <strong>creatures</strong>, <strong>enchantments</strong>, <strong>artifacts</strong>, and <strong>planeswalkers</strong> can only be cast during your main phase when the stack is empty.</li>
            <li><strong>Lands</strong> are not cast — they are played. You may play one land per turn during your main phase when the stack is empty. Playing a land does not use the stack.</li>
          </ul>
        </Section>

        {/* ── Mana & Costs ──────────────────────────────────────────── */}
        <Section id="mana" title="Mana & Costs">
          <p>
            Mana is produced by tapping lands and certain other permanents. It is held in your <strong>mana pool</strong> until the end of the current step or phase.
          </p>
          <ul className="rules-list">
            <li>Basic lands produce one mana of their associated color: Plains → White, Island → Blue, Swamp → Black, Mountain → Red, Forest → Green.</li>
            <li>Mana costs are written in brackets, e.g. <code>{'{'}2{'}'}{'{'}R{'}'}</code> means two generic mana and one Red mana.</li>
            <li>Generic mana <code>{'{'}N{'}'}</code> can be paid with any color.</li>
            <li><code>{'{'}X{'}'}</code> in a cost means you choose any non-negative integer when you cast the spell.</li>
            <li>Unused mana in your pool is lost when a step or phase ends (mana burn is not used in this engine).</li>
          </ul>
        </Section>

        {/* ── Combat ────────────────────────────────────────────────── */}
        <Section id="combat" title="Combat">
          <ul className="rules-list">
            <li>Only untapped creatures can attack. Creatures with <strong>Summoning Sickness</strong> (entered the battlefield this turn) cannot attack or use tap abilities.</li>
            <li>Attacking does not tap a creature unless it has a relevant ability.</li>
            <li>The defending player may block with any number of untapped creatures. One blocker may block only one attacker, but multiple blockers can block the same attacker.</li>
            <li>When multiple creatures block a single attacker, the attacking player assigns combat damage in order — they must lethal-damage the first blocker before assigning to the second.</li>
            <li>An unblocked attacker deals its power as damage to the defending player (or planeswalker). A blocked attacker deals damage to its blockers.</li>
            <li>Creatures with <strong>Trample</strong> can assign excess damage to the player after blocking creatures are lethally damaged.</li>
            <li>Creatures with <strong>First Strike</strong> deal combat damage in a separate first-strike combat damage step before normal combat damage.</li>
          </ul>
        </Section>

        {/* ── Creatures ─────────────────────────────────────────────── */}
        <Section id="creatures" title="Creatures & Keywords">
          <div className="rules-keyword-grid">
            {[
              ['Flying', 'Can only be blocked by creatures with Flying or Reach.'],
              ['Reach', 'Can block creatures with Flying.'],
              ['Trample', 'Excess combat damage is dealt to the defending player.'],
              ['First Strike', 'Deals combat damage in a separate step before normal damage.'],
              ['Double Strike', 'Deals both first-strike and normal combat damage.'],
              ['Deathtouch', 'Any amount of damage dealt by this creature is enough to destroy the creature damaged.'],
              ['Lifelink', 'Damage dealt by this creature also causes its controller to gain that much life.'],
              ['Vigilance', 'Does not tap when attacking.'],
              ['Haste', 'Can attack and use tap abilities the turn it enters the battlefield.'],
              ['Hexproof', 'Cannot be the target of spells or abilities your opponents control.'],
              ['Indestructible', 'Cannot be destroyed by damage or effects that say "destroy."'],
              ['Menace', 'Must be blocked by two or more creatures if possible.'],
            ].map(([kw, desc]) => (
              <div key={kw} className="rules-keyword-entry">
                <div className="rules-keyword-name">{kw}</div>
                <div className="rules-keyword-desc">{desc}</div>
              </div>
            ))}
          </div>
        </Section>

        {/* ── State-Based Actions ────────────────────────────────────── */}
        <Section id="sba" title="State-Based Actions">
          <p>
            State-based actions (SBAs) are automatic rules checked continuously whenever a player would receive priority. They require no player action.
          </p>
          <ul className="rules-list">
            <li>A creature with 0 or less toughness is put into its owner's graveyard.</li>
            <li>A creature with damage equal to or greater than its toughness is destroyed (unless it has Indestructible).</li>
            <li>A player with 0 or less life loses the game.</li>
            <li>A player who must draw from an empty library loses the game on their next draw.</li>
            <li>A permanent with +1/+1 counters and −1/−1 counters has them cancel out one for one.</li>
            <li>A token that is not on the battlefield ceases to exist.</li>
          </ul>
        </Section>

        {/* ── Nano Mechanics ────────────────────────────────────────── */}
        <Section id="nano" title="Nano Mechanics">
          <p>
            Nano cards introduce three original mechanics not found in standard Magic.
          </p>
          <div className="rules-nano-grid">
            <div className="rules-nano-card">
              <div className="rules-nano-name">Slumber</div>
              <div className="rules-nano-rule">
                A creature with Slumber enters the battlefield with a <em>slumber counter</em>. While it has a slumber counter, it cannot attack or block. At the beginning of its controller's upkeep, remove a slumber counter from it. When the last slumber counter is removed, the creature <em>awakens</em> — a triggered ability fires.
              </div>
            </div>
            <div className="rules-nano-card">
              <div className="rules-nano-name">Bite N</div>
              <div className="rules-nano-rule">
                Bite is an activated ability: tap this creature, deal N damage to target creature or player. Using Bite does not cause the creature to be tapped unless the ability says otherwise. Creatures with summoning sickness cannot use Bite.
              </div>
            </div>
            <div className="rules-nano-card">
              <div className="rules-nano-name">Nap Tokens</div>
              <div className="rules-nano-rule">
                A Nap token is a 0/0 colorless artifact creature token with Slumber 2. Some Nano cards create Nap tokens as a cost or effect. When a Nap token wakes, it may grant bonuses to the cards that spawned it.
              </div>
            </div>
          </div>
        </Section>

        {/* ── Winning ───────────────────────────────────────────────── */}
        <Section id="winning" title="Winning the Game">
          <ul className="rules-list">
            <li>Reduce your opponent's life total to 0 or less.</li>
            <li>Your opponent attempts to draw from an empty library.</li>
            <li>Your opponent concedes.</li>
            <li>Your opponent has 10 or more poison counters (if poison is in play).</li>
          </ul>
          <p>If both players lose simultaneously, the game is a draw.</p>
        </Section>

        <div className="rules-footer">
          NanoTheGathering engine implements Magic: The Gathering Comprehensive Rules (2021 edition) as a subset.
          Card oracle text takes precedence over these general rules.
        </div>
      </div>
    </div>
  )
}
