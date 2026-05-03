/**
 * ingest-m21.js
 * Downloads all M21 Core Set 2021 cards from Scryfall's bulk data endpoint,
 * maps them to the project's Card schema, downloads card images, and writes
 * data/m21_cards.json.
 *
 * Run: node scripts/ingest-m21.js
 * Safe to re-run — existing images are skipped (idempotent).
 */

import fs from 'fs/promises'
import { createWriteStream } from 'fs'
import path from 'path'
import { pipeline } from 'stream/promises'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

const DATA_OUT   = path.join(ROOT, 'data', 'm21_cards.json')
const IMAGES_DIR = path.join(ROOT, 'client', 'public', 'images', 'cards', 'm21')

const IMAGE_BATCH_SIZE     = 10
const IMAGE_BATCH_DELAY_MS = 100

const FETCH_HEADERS = { 'User-Agent': 'NanoTheGathering/1.0 (personal project)' }

// ─── Helpers ──────────────────────────────────────────────────────────────────

function slugify(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
}

function parseCost(manaCostStr) {
  if (!manaCostStr) return {}
  const cost = {}
  const tokens = manaCostStr.match(/\{[^}]+\}/g) ?? []
  for (const token of tokens) {
    const inner = token.slice(1, -1)
    if (/^\d+$/.test(inner)) {
      cost.generic = (cost.generic ?? 0) + parseInt(inner, 10)
    } else if (inner === 'X') {
      cost.X = true
    } else if (['W', 'U', 'B', 'R', 'G', 'C'].includes(inner)) {
      cost[inner] = (cost[inner] ?? 0) + 1
    }
    // Hybrid and Phyrexian mana simplified to their color component
  }
  return cost
}

function parseTypeLine(typeLine) {
  if (!typeLine) return { type: 'Artifact', subtypes: [], supertypes: [] }

  const [left, right] = typeLine.split('—').map(s => s.trim())
  const leftParts = (left ?? '').split(' ').filter(Boolean)

  const knownSupertypes = new Set(['Legendary', 'Basic', 'Snow', 'World', 'Ongoing'])
  const knownTypes = new Set([
    'Creature', 'Instant', 'Sorcery', 'Enchantment',
    'Artifact', 'Land', 'Planeswalker',
  ])

  const supertypes = []
  let type = 'Artifact'

  for (const part of leftParts) {
    if (knownSupertypes.has(part)) supertypes.push(part)
    else if (knownTypes.has(part)) type = part
  }

  const subtypes = right ? right.split(' ').filter(Boolean) : []
  return { type, subtypes, supertypes }
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

// Download a single image. Returns true if downloaded, false if skipped.
async function downloadImage(url, destPath) {
  try {
    await fs.access(destPath)
    return false  // already exists
  } catch {
    // File doesn't exist — download it.
  }

  const res = await fetch(url, { headers: FETCH_HEADERS })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`)
  }

  await fs.mkdir(path.dirname(destPath), { recursive: true })
  const fileStream = createWriteStream(destPath)
  await pipeline(res.body, fileStream)
  return true
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log('[ingest] Starting M21 ingestion via Scryfall search API...')

  // ── Steps 1–3: Fetch M21 cards via search API (paginated) ─────────────────
  // Using search API instead of bulk download to avoid the 500MB+ file that
  // exceeds Node's string length limit when read into memory.
  const rawCards = []
  let nextUrl = 'https://api.scryfall.com/cards/search?q=set%3Am21&unique=cards'
  let page = 1

  while (nextUrl) {
    console.log(`[ingest] Fetching page ${page}...`)
    let res
    try {
      res = await fetch(nextUrl, { headers: FETCH_HEADERS })
    } catch (err) {
      console.error('[ingest] ERROR: Scryfall API is unreachable:', err.message)
      process.exit(1)
    }

    if (!res.ok) {
      console.error(`[ingest] ERROR: Scryfall search returned HTTP ${res.status}`)
      process.exit(1)
    }

    const data = await res.json()
    for (const card of data.data) {
      if (!card.digital &&
          card.layout !== 'token' &&
          card.layout !== 'art_series' &&
          card.layout !== 'emblem') {
        rawCards.push(card)
      }
    }

    nextUrl = data.has_more ? data.next_page : null
    page++
    if (nextUrl) await delay(100) // stay within Scryfall rate limits
  }

  console.log(`[ingest] Fetched ${rawCards.length} M21 cards.`)

  // ── Step 4: Map to Card schema ─────────────────────────────────────────────
  const imageJobs = []
  const cards = []

  for (const raw of rawCards) {
    // Double-faced cards: use front face for primary field mapping.
    const face = raw.card_faces ? raw.card_faces[0] : raw
    const { type, subtypes, supertypes } = parseTypeLine(face.type_line ?? raw.type_line ?? '')

    // Resolve image URL for main face.
    let scryfallImageUrl = null
    if (raw.image_uris?.normal) {
      scryfallImageUrl = raw.image_uris.normal
    } else if (raw.card_faces?.[0]?.image_uris?.normal) {
      scryfallImageUrl = raw.card_faces[0].image_uris.normal
    }

    const landTypes = subtypes.filter(s =>
      ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'].includes(s)
    )

    const card = {
      id:          `m21_${slugify(raw.name)}`,
      name:        raw.name,
      set:         'm21',
      scryfallId:  raw.id,
      imageUri:    `/images/cards/m21/${raw.id}.jpg`,
      cost:        parseCost(face.mana_cost ?? raw.mana_cost ?? ''),
      cmc:         raw.cmc ?? 0,
      color:       raw.colors ?? face.colors ?? [],
      type,
      subtypes,
      supertypes,
      power:       face.power !== undefined ? face.power : null,
      toughness:   face.toughness !== undefined ? face.toughness : null,
      oracleText:  face.oracle_text ?? raw.oracle_text ?? null,
      rarity:      raw.rarity,
      flavorText:  face.flavor_text ?? raw.flavor_text ?? null,
      keywords:    [],
      abilities:   [],
      handler:     null,
      implemented: type !== 'Planeswalker',
      isXSpell:    (face.mana_cost ?? raw.mana_cost ?? '').includes('{X}'),
    }

    if (landTypes.length > 0) card.landTypes = landTypes

    // DFC: store back face data for future transform support (§25.3).
    if (raw.card_faces?.[1]) {
      const back = raw.card_faces[1]
      const backImageUrl = back.image_uris?.normal ?? null
      card.backFace = {
        name:       back.name,
        imageUri:   `/images/cards/m21/${raw.id}_back.jpg`,
        oracleText: back.oracle_text ?? null,
        type:       parseTypeLine(back.type_line ?? '').type,
      }
      if (backImageUrl) {
        imageJobs.push({
          url:  backImageUrl,
          dest: path.join(IMAGES_DIR, `${raw.id}_back.jpg`),
        })
      }
    }

    cards.push(card)

    if (scryfallImageUrl) {
      imageJobs.push({
        url:  scryfallImageUrl,
        dest: path.join(IMAGES_DIR, `${raw.id}.jpg`),
      })
    }
  }

  console.log(`[ingest] Mapped ${cards.length} cards.`)

  // ── Step 5: Download card images ───────────────────────────────────────────
  await fs.mkdir(IMAGES_DIR, { recursive: true })

  console.log(`[ingest] Downloading ${imageJobs.length} images in batches of ${IMAGE_BATCH_SIZE}...`)

  let downloaded = 0
  let skipped = 0
  let failed = 0

  for (let i = 0; i < imageJobs.length; i += IMAGE_BATCH_SIZE) {
    const batch = imageJobs.slice(i, i + IMAGE_BATCH_SIZE)

    await Promise.all(batch.map(async job => {
      try {
        const wasDownloaded = await downloadImage(job.url, job.dest)
        if (wasDownloaded) downloaded++
        else skipped++
      } catch (err) {
        console.warn(`\n[ingest] WARNING: Failed to download ${path.basename(job.dest)}: ${err.message}`)
        failed++
      }
    }))

    const total = downloaded + skipped + failed
    process.stdout.write(
      `\r[ingest] Images: ${total}/${imageJobs.length} (${downloaded} new, ${skipped} cached, ${failed} failed)`
    )

    if (i + IMAGE_BATCH_SIZE < imageJobs.length) {
      await delay(IMAGE_BATCH_DELAY_MS)
    }
  }

  process.stdout.write('\n')

  // ── Step 6: Write JSON ─────────────────────────────────────────────────────
  await fs.mkdir(path.dirname(DATA_OUT), { recursive: true })
  await fs.writeFile(DATA_OUT, JSON.stringify(cards, null, 2), 'utf8')

  // ── Step 7: Summary ────────────────────────────────────────────────────────
  console.log(`[ingest] ${cards.length} cards written, ${downloaded} images downloaded, ${skipped} images skipped (cached)`)
  console.log('[ingest] Done.')
}

main()
