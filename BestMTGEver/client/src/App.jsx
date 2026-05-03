import React from 'react'
import { BrowserRouter, Routes, Route, NavLink } from 'react-router-dom'
import useGameStore from './store/gameStore.js'

import LandingPage    from './ui/pages/LandingPage.jsx'
import GalleryPage    from './ui/pages/GalleryPage.jsx'
import DeckListPage   from './ui/pages/DeckListPage.jsx'
import DeckEditorPage from './ui/pages/DeckEditorPage.jsx'
import GamePage       from './ui/pages/GamePage.jsx'
import RulesPage      from './ui/pages/RulesPage.jsx'

import './App.css'

function NavBar() {
  return (
    <nav className="navbar">
      <NavLink to="/" className="navbar-logo">NanoTheGathering</NavLink>
      <div className="navbar-links">
        <NavLink to="/gallery"       className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>Gallery</NavLink>
        <NavLink to="/deck-builder"  className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>Decks</NavLink>
        <NavLink to="/game"          className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>Play</NavLink>
        <NavLink to="/rules"         className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>Rules</NavLink>
      </div>
    </nav>
  )
}

function AppShell() {
  const roomState = useGameStore(s => s.roomState)
  const hideNav = roomState === 'active'

  return (
    <>
      {!hideNav && <NavBar />}
      <Routes>
        <Route path="/"                element={<LandingPage />} />
        <Route path="/gallery"         element={<GalleryPage />} />
        <Route path="/deck-builder"    element={<DeckListPage />} />
        <Route path="/deck-builder/:id" element={<DeckEditorPage />} />
        <Route path="/game"            element={<GamePage />} />
        <Route path="/rules"           element={<RulesPage />} />
      </Routes>
    </>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  )
}
