import React from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './ui/animations.js'
import App from './App.jsx'
import { connectStore } from './store/gameStore.js'

// Wire socket events to the Zustand game store and initiate the connection.
connectStore()

const root = createRoot(document.getElementById('root'))
root.render(<App />)
