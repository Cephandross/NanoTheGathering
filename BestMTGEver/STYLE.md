# STYLE.md
## NanoTheGathering — Style Constraints
### Referenced by CLAUDE.md

Read this file when writing any CSS or styling any component.
These are constraints, not suggestions. Do not deviate without flagging it.

---

## Color Tokens

All colors are defined as CSS custom properties on `:root`. Use the
variable names everywhere. Never hardcode a hex value in a component.

```css
:root {
  /* Backgrounds — darkest to lightest */
  --color-bg-deep:    #0A0803;   /* page background */
  --color-bg-base:    #0F0D08;   /* nav, sidebars, footers */
  --color-bg-surface: #161209;   /* cards, panels, gallery items */
  --color-bg-raised:  #1F1A0E;   /* player battlefield zone */
  --color-bg-hover:   #2A2210;   /* elevated: modals, hover states */
  --color-bg-active:  #362C14;   /* pressed / selected */

  /* Gold scale */
  --color-gold:       #C9A84C;   /* primary gold — borders, headings, CTAs */
  --color-gold-light: #E8D48B;   /* highlights, hover text */
  --color-gold-shadow:#8B6914;   /* borders, dividers */
  --color-gold-muted: #A89060;   /* secondary labels, log text */
  --color-gold-dark:  #504030;   /* disabled text, deep borders */
  --color-gold-deep:  #2E1E0A;   /* very dark backgrounds */

  /* Text */
  --color-text-primary:   #F0E6C8;   /* main readable text */
  --color-text-secondary: #A89060;   /* labels, subtitles */
  --color-text-disabled:  #504030;   /* disabled states */

  /* Semantic */
  --color-danger:  #C44444;   /* damage, life loss, error states */
  --color-success: #4A8A5A;   /* life gain, success */
  --color-info:    #3A6A9A;   /* blue — slumber state, info */

  /* Mana colors (for pip UI only) */
  --mana-W-bg:   #E8E4C8; --mana-W-text: #3A3010;
  --mana-U-bg:   #1A4A8A; --mana-U-text: #C0D4F0;
  --mana-B-bg:   #2A1830; --mana-B-text: #C8B0C8;
  --mana-R-bg:   #8A2A18; --mana-R-text: #F0C0B0;
  --mana-G-bg:   #1A5A28; --mana-G-text: #B0D4B0;
  --mana-C-bg:   var(--color-bg-raised); --mana-C-text: var(--color-text-disabled);

  /* Card frame colors (color bar at top of each card) */
  --frame-W: #CEC8A0;
  --frame-U: #1A4A8A;
  --frame-B: #1A0E22;
  --frame-R: #8A2418;
  --frame-G: #1A5A28;
  --frame-M: #8B6914;   /* multicolor — same as gold-shadow */
  --frame-A: #2A2A2A;   /* artifact / colorless */

  /* Card art backgrounds (when no image is loaded) */
  --art-W: #1E1C14;
  --art-U: #0A1220;
  --art-B: #0C080E;
  --art-R: #1A0802;
  --art-G: #081408;
  --art-M: #140E02;
  --art-A: #181818;
}
```

---

## Typography

Two fonts. No others. Both loaded from Google Fonts in `<head>`.

```html
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Eagle+Lake&family=EB+Garamond:ital,wght@0,400;0,500;1,400&display=swap" rel="stylesheet">
```

```css
:root {
  --font-display: 'Eagle Lake', Georgia, serif;   /* headings, card names, nav, CTAs */
  --font-body:    'EB Garamond', Georgia, serif;  /* body text, rules text, labels */
}
```

### Usage Rules

| Element | Font | Size | Weight | Notes |
|---------|------|------|--------|-------|
| Page title / hero | `--font-display` | 52–60px | 400 | Letter-spacing 0.08–0.09em |
| Section headings | `--font-display` | 16–20px | 400 | Letter-spacing 0.05em |
| Nav items | `--font-display` | 12–14px | 400 | Letter-spacing 0.06em |
| Card names (gallery) | `--font-display` | 10–11px | 400 | Letter-spacing 0.02em |
| Card names (battlefield) | `--font-display` | 7–9px | 400 | Overflow: ellipsis |
| Button labels | `--font-display` | 11–13px | 400 | Letter-spacing 0.07em |
| Phase step labels | `--font-display` | 9px | 400 | Letter-spacing 0.04em |
| Body / descriptions | `--font-body` | 15–16px | 400 | Line-height 1.75 |
| Rules text | `--font-body` | 7–11px | 400 | Line-height 1.5 |
| Flavor text | `--font-body` italic | 7–11px | 400 | |
| Log lines | `--font-body` | 10–11px | 400 | |
| Life totals | `--font-display` | 22–26px | 400 | |
| P/T values | `--font-display` | 8–11px | 400 | |

Do not use bold (`font-weight: 700`) anywhere. Eagle Lake has no bold variant
and EB Garamond bold at small sizes is not part of the design system.

---

## Spacing System

Base unit: **4px**. All spacing values are multiples of 4px.

```
4px   — tight gaps (badge padding, small icon margins)
8px   — component internal padding (small)
12px  — component internal padding (standard)
16px  — component internal padding (large), section margins
20px  — page-level padding
24px  — section gaps
28px  — between major UI regions
32px  — section padding in landing/rules pages
```

Do not use arbitrary pixel values (e.g. `padding: 7px`, `margin: 11px`).
Stick to the 4px grid.

---

## Layout

### Page structure
```css
body {
  background: var(--color-bg-deep);
  color: var(--color-text-primary);
  font-family: var(--font-body);
  min-height: 100vh;
}
```

### Navigation bar
- `position: sticky; top: 0; z-index: 200`
- Height: 52px
- Background: `var(--color-bg-base)`
- Bottom border: `1px solid var(--color-gold-shadow)`
- Logo: Eagle Lake, 17px, `var(--color-gold)`, letter-spacing 0.08em
- Active tab: `color: var(--color-gold)`, `border-bottom: 2px solid var(--color-gold)`

### Game board
- Two-column grid: `grid-template-columns: 1fr 284px`
- Board main column: flex column, top to bottom:
  opponent hand → opponent battlefield → center strip → player battlefield → player hand
- Sidebar: fixed 284px, flex column

### Gallery
- Two-column: `grid-template-columns: 190px 1fr`
- Card grid: `grid-template-columns: repeat(auto-fill, minmax(170px, 1fr))`
- Card grid gap: 16px

### Minimum viewport
**1280px wide.** No responsive breakpoints. No mobile layout. If the
viewport is narrower than 1280px, content may overflow — that is acceptable.

---

## Card Styling

### Battlefield cards
```css
.card {
  width: 100px;
  height: 140px;
  border-radius: 6px;
  border: 1px solid rgba(201, 168, 76, 0.2);
  background: var(--color-bg-deep);
  transition: transform 0.15s, border-color 0.2s;
}
.card:hover {
  border-color: var(--color-gold);
  transform: translateY(-6px);
}
.card.tapped {
  transform: rotate(90deg);
  transform-origin: center center;
}
```

### Hand cards
```css
.hand-card {
  width: 108px;
  height: 152px;
  border-radius: 6px;
  border: 1px solid rgba(201, 168, 76, 0.3);
  transition: transform 0.2s, border-color 0.2s;
}
.hand-card:hover {
  transform: translateY(-20px);
  border-color: var(--color-gold);
  z-index: 30;
}
```

### Gallery cards
```css
.gallery-card {
  aspect-ratio: 5 / 7;
  border-radius: 8px;
  border: 1px solid rgba(201, 168, 76, 0.2);
  transition: transform 0.2s, border-color 0.2s;
}
.gallery-card:hover {
  transform: scale(1.05) translateY(-6px);
  border-color: var(--color-gold);
  z-index: 5;
}
```

### Card overlay system
The card art area is `position: relative; overflow: hidden`. Overlays use
`position: absolute` within it. Never modify the `<img>` tag itself.

- **P/T overlay:** `bottom: 10%; right: 6%` — dark semi-transparent background,
  gold border, Eagle Lake font
- **Keyword badges:** `bottom: 10%; left: 6%` — stacked vertically
- **Counter badge:** `top: -7px; right: -7px` — outside the card corner,
  circular gold badge
- **No EOT strip.** No banner across the top or bottom of the art area.

---

## Interactive States

| State | CSS |
|-------|-----|
| Default border | `rgba(201, 168, 76, 0.2)` |
| Hover border | `var(--color-gold)` — `#C9A84C` |
| Active / priority zone | `border: 2px solid var(--color-gold)` |
| Tapped | `transform: rotate(90deg)` |
| Slumbered | `border-color: rgba(58, 106, 154, 0.7)` |
| Trigger on stack | `border-color: rgba(196, 68, 68, 0.6)` |
| Token card | `border-style: dashed` |
| Disabled button | `color: var(--color-text-disabled); cursor: not-allowed` |
| Active phase step | `background: rgba(201,168,76,0.1); border-color: var(--color-gold); color: var(--color-gold)` |
| Done phase step | `border-color: var(--color-gold-shadow); color: var(--color-gold-muted)` |
| Inactive phase step | `border-color: var(--color-gold-dark); color: var(--color-gold-dark)` |

---

## Buttons and CTAs

```css
.btn {
  font-family: var(--font-display);
  font-size: 13px;
  letter-spacing: 0.07em;
  padding: 12px 32px;
  border: 1px solid var(--color-gold-shadow);
  background: none;
  color: var(--color-gold);
  cursor: pointer;
  transition: background 0.2s, border-color 0.2s;
}
.btn:hover, .btn.primary {
  background: var(--color-bg-hover);
  border-color: var(--color-gold);
}
.btn:disabled {
  color: var(--color-text-disabled);
  border-color: var(--color-gold-dark);
  cursor: not-allowed;
}
```

Pass Priority button, sidebar section titles, phase pills: all use the
same Eagle Lake + uppercase letter-spacing pattern. Do not mix in sans-serif
or system fonts.

---

## Decorative Elements

**Divider with ornament** (landing page):
```css
.divider {
  width: 150px;
  height: 1px;
  background: var(--color-gold-shadow);
  margin: 30px auto;
  position: relative;
}
.divider::before {
  content: '✦';
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  background: var(--color-bg-base);
  padding: 0 10px;
  color: var(--color-gold);
  font-size: 14px;
}
```

---

## What Not To Do

- Do not use `color: white` or `background: black` — use the token variables
- Do not use system fonts (`Arial`, `Helvetica`, `sans-serif`) for anything
  other than the fallback in the font stack
- Do not use `font-weight: bold` or `font-weight: 700`
- Do not add drop shadows or `text-shadow` — not part of the design language
- Do not use `border-radius` values above 8px on cards or panels
- Do not use gradients except for card frame color bars (where the Scryfall
  image already provides visual complexity)
- Do not add transition durations above 500ms on interactive elements —
  the game needs to feel responsive
- Do not use `!important` to override styles — fix the specificity
- Do not hardcode hex values inline — always use the CSS variable
