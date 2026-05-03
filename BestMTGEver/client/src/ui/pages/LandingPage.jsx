import React from 'react'
import { Link } from 'react-router-dom'
import './LandingPage.css'

const FEATURES = [
  {
    icon: '⚔',
    title: 'Full Turn Structure',
    body: 'Untap, Upkeep, Draw, Main, Combat, Main, End — every phase and step of the Magic turn, properly implemented.',
  },
  {
    icon: '🃏',
    title: '259 M21 Cards',
    body: 'The entire Core Set 2021 card pool, complete with Scryfall imagery and oracle text, ready to build decks from.',
  },
  {
    icon: '🌙',
    title: 'Nano Mechanics',
    body: 'Slumber, Bite, and Nap tokens — original mechanics designed for this set that reward patience and timing.',
  },
]

export default function LandingPage() {
  return (
    <div className="landing">
      <section className="hero">
        <h1 className="hero-title">NanoTheGathering</h1>
        <p className="hero-subtitle">
          A faithful two-player implementation of Magic: The Gathering,
          built from the ground up with a full rules engine.
        </p>
        <div className="divider" />
        <div className="hero-ctas">
          <Link to="/game" className="cta-primary">Start a Game</Link>
          <Link to="/gallery" className="cta-secondary">View the Cards</Link>
        </div>
      </section>

      <section className="features">
        {FEATURES.map(f => (
          <div key={f.title} className="feature-card">
            <span className="feature-icon">{f.icon}</span>
            <div className="feature-title">{f.title}</div>
            <div className="feature-body">{f.body}</div>
          </div>
        ))}
      </section>

      <footer className="landing-footer">
        NanoTheGathering — CSC 391 Team 4 &middot; Card data &copy; Scryfall / Wizards of the Coast
      </footer>
    </div>
  )
}
