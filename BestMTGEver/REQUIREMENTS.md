# Requirements & Constraints Document
## NanoTheGathering — AI Component
### CSC391 Web Development | Team 4

---

## Website Description

NanoTheGathering is a browser-based two-player card game built around a
custom Magic: The Gathering set themed around Nano the Sealyham terrier.
The site provides a card gallery, deck builder, and a fully playable game
engine running raw MTG rules — including the stack, priority, triggered
abilities, and state-based actions — served over WebSockets to allow
two players to connect from the same local network and play in real time.

The game includes 70 original Nano set cards and 259 playable cards from
MTG Core Set 2021 (M21), with card images sourced from Scryfall and stored
locally.

---

## Website Purpose

The purpose of this site is threefold:

1. **Playability** — provide a fully rules-legal card game environment for
   a small private playgroup, running on a shared VM they can all access
   from a browser with no installation required.

2. **Card showcase** — display the original Nano card set + the M21 Core set with a searchable,
   filterable gallery so players can browse cards, read rules text, and plan
   decks before sitting down to play.

3. **Deck construction** — allow players to build, save, and export decks
   locally using a drag-and-drop deck editor that validates legality rules
   in real time.

---

## Target Audience

Primary audience: a small private playgroup of 2–6 people with existing
familiarity with Magic: The Gathering rules. These users will access the
site on desktop or laptop computers over a local area network or shared VM.

Secondary audience: anyone receiving the Nano card set who wants to browse
the cards without playing — the gallery serves as a standalone reference.

No mobile support is in scope. No public internet access is required. No
user accounts, authentication, or persistent server-side user data are needed.

---

## Style Rationale

The visual language is heraldic gold on deep warm black — chosen to evoke
the premium feel of physical card game aesthetics (foil cards, illuminated
rulebooks, wax-sealed packaging) without mimicking any specific TCG brand.

Eagle Lake provides the display typography: slightly medieval, high
legibility at large sizes, distinct personality that reads as "important"
without being decorative for its own sake. EB Garamond handles body text
and rules text — a classical serif that reads like a rulebook should.

The warm dark-brown blacks (not neutral) pull the gold accents forward and
prevent the palette from feeling cold or tech-generic. Overlay badges on
card art (P/T modifications, keyword grants) use the same gold system so
modified cards feel like natural extensions of the design rather than
debug overlays.

The game board uses vertical split layout (opponent top, player bottom)
because it mirrors how players think about the game — opponent's side is
"up there," yours is "down here" — and because it maximizes battlefield
space on a 1600px wide desktop display.

---

## Functionality Table

| # | Feature | Description |
|---|---------|-------------|
| 1 | **Card Gallery** | Browse all 329 cards (70 Nano + 259 M21) in a responsive grid with live search by name and rules text |
| 2 | **Color / Type / Rarity Filters** | Filter gallery by one or more color identities, card type, set, and rarity simultaneously |
| 3 | **Card Zoom** | Right-click any card anywhere on the site to open a full-size modal showing the card image, current counters, active modifiers, and effective P/T |
| 4 | **Deck Builder** | Create, edit, save, and delete 60-card decks stored in browser localStorage with real-time validation feedback |
| 5 | **Deck Import / Export** | Export any deck as a JSON file for sharing; import a JSON deck file back into the builder |
| 6 | **Two-Player WebSocket Game** | Two players connect to the same server and play a rules-legal game in real time over Socket.io |
| 7 | **Full Rules Engine** | Server-side MTG rules engine with the stack, priority passing, state-based actions, combat, triggered abilities, and mana system |
| 8 | **Mulligan Flow** | Opening hand dealt to both players; each may mulligan (draw one fewer card) down to a minimum of 4 cards before play begins |
| 9 | **Card Modification Overlays** | In-game cards display live overlays for modified P/T, counter badges, and temporary keyword grants without altering the underlying card image |
| 10 | **Animated Game Actions** | Card draw, casting, tapping, death, damage floats, and stack push/resolve play CSS-keyframe animations driven by server-sent animation hints |
| 11 | **Phase / Priority UI** | Phase bar shows all turn steps; active step highlighted; priority indicator always shows whose turn it is to act |
| 12 | **Stack Visualization** | Sidebar panel shows all items currently on the stack in LIFO order with effect descriptions; Pass Priority button always visible |
| 13 | **Game Log** | Scrolling log of game events (casts, attacks, damage, triggered abilities) with player actions color-coded |
| 14 | **Reconnect Handling** | If a player disconnects, the game holds for 60 seconds and resumes on reconnect; after 60 seconds the connected player wins by forfeit |
| 15 | **Rules Reference Page** | Static page covering turn structure, the stack, combat, and Nano-specific mechanics (Slumber, Bite, Fetch, Nap tokens) |

---

## Style Table

| # | Style Item | Specification |
|---|-----------|---------------|
| 1 | **Color Palette** | Background `#0A0803` / `#0F0D08`; surfaces `#161209` / `#1F1A0E` / `#2A2210`; primary gold `#C9A84C`; highlight gold `#E8D48B`; shadow gold `#8B6914`; muted gold `#A89060`; primary text `#F0E6C8`; secondary text `#A89060`; danger `#C44444`; success `#4A8A5A` |
| 2 | **Typography** | Display / headings / card names / nav: Eagle Lake (Google Fonts). Body text / rules text / labels / buttons: EB Garamond (Google Fonts). Flavor text: EB Garamond italic. No other typefaces. |
| 3 | **Spacing & Layout** | Base unit: 4px. Standard component padding: 8px / 12px / 16px / 24px. Game board uses CSS Grid: `1fr 284px` (board + sidebar). Gallery uses `repeat(auto-fill, minmax(170px, 1fr))`. Min viewport: 1280px wide. No mobile breakpoints. |
| 4 | **Card Dimensions** | Battlefield cards: 100×140px. Hand cards: 108×152px. Gallery cards: aspect-ratio 5:7, ~170px wide. Land cards: 68×96px. All cards: border-radius 5–8px, border `1px solid rgba(201,168,76,0.2)`, gold border on hover. |
| 5 | **Interactive States** | Hover: `border-color: #C9A84C`, `transform: scale(1.04–1.05) translateY(-4–6px)`. Tapped: `transform: rotate(90deg)`. Active zone (player has priority): `border: 2px solid #C9A84C`. Disabled: `color: #504030`, no hover effect. Active phase step: `background: rgba(201,168,76,0.1)`, gold border. |

---

## Supporting Documents

The following constraint files are referenced by `CLAUDE.md` and must be
read alongside it:

| File | Contents |
|------|----------|
| `CLAUDE.md` | Primary AI instructions: tech stack, data location, verification loop, do-not list |
| `STYLE.md` | Full design token definitions, typography rules, component style constraints |
| `DATA.md` | Dataset specification, file locations, fetch() loading patterns, schema references |
| `ARCHITECTURE.md` | Full system architecture, all data schemas, module responsibilities, socket protocol |
| `PROMPTS.md` | Ordered prompt sequence for building the project phase by phase |
