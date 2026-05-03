import React from 'react'
import './PhaseBar.css'

// All steps in turn order. MAIN_1 and MAIN_2 have no sub-steps (step is null here).
const ALL_STEPS = [
  { phase: 'BEGINNING', step: 'UNTAP',               label: 'UTN',  title: 'Untap'               },
  { phase: 'BEGINNING', step: 'UPKEEP',              label: 'UPK',  title: 'Upkeep'              },
  { phase: 'BEGINNING', step: 'DRAW',                label: 'DRW',  title: 'Draw'                },
  { phase: 'MAIN_1',    step: null,                  label: 'M1',   title: 'Main 1'              },
  { phase: 'COMBAT',    step: 'BEGINNING_OF_COMBAT', label: 'BOC',  title: 'Beginning of Combat' },
  { phase: 'COMBAT',    step: 'DECLARE_ATTACKERS',   label: 'ATK',  title: 'Declare Attackers'   },
  { phase: 'COMBAT',    step: 'DECLARE_BLOCKERS',    label: 'BLK',  title: 'Declare Blockers'    },
  { phase: 'COMBAT',    step: 'FIRST_STRIKE_DAMAGE', label: 'FS',   title: 'First Strike'        },
  { phase: 'COMBAT',    step: 'COMBAT_DAMAGE',       label: 'DMG',  title: 'Combat Damage'       },
  { phase: 'COMBAT',    step: 'END_OF_COMBAT',       label: 'EOC',  title: 'End of Combat'       },
  { phase: 'MAIN_2',    step: null,                  label: 'M2',   title: 'Main 2'              },
  { phase: 'ENDING',    step: 'END_STEP',            label: 'END',  title: 'End Step'            },
  { phase: 'ENDING',    step: 'CLEANUP',             label: 'CLN',  title: 'Cleanup'             },
]

function getCurrentIndex(phase, step) {
  for (let i = 0; i < ALL_STEPS.length; i++) {
    const s = ALL_STEPS[i]
    if (s.step === null) {
      // Main phases match on phase alone (step is NONE or MAIN on the server)
      if (s.phase === phase) return i
    } else {
      if (s.phase === phase && s.step === step) return i
    }
  }
  return -1
}

// Props:
//   phase       — current phase string from displayState
//   step        — current step string from displayState
//   priority    — current priority holder ("p1" | "p2")
//   playerSlot  — this client's slot
//   activePlayer — whose turn it is
export default function PhaseBar({ phase, step, priority, playerSlot, activePlayer }) {
  const currentIdx = getCurrentIndex(phase, step)

  const priorityLabel = priority
    ? priority === playerSlot ? 'Your priority' : 'Opponent priority'
    : ''

  const turnLabel = activePlayer
    ? activePlayer === playerSlot ? 'Your turn' : "Opponent's turn"
    : ''

  return (
    <div className="phase-bar">
      <div className="phase-bar-steps">
        {ALL_STEPS.map((s, i) => {
          let cls = 'phase-pill phase-pill--upcoming'
          if (i < currentIdx) cls = 'phase-pill phase-pill--done'
          if (i === currentIdx) cls = 'phase-pill phase-pill--active'
          return (
            <div key={`${s.phase}-${s.label}`} className={cls} title={s.title}>
              {s.label}
            </div>
          )
        })}
      </div>
      <div className="phase-bar-info">
        <span className="phase-bar-turn">{turnLabel}</span>
        {priorityLabel && <span className="phase-bar-priority">{priorityLabel}</span>}
      </div>
    </div>
  )
}
