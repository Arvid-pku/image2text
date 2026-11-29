// Glyph ramps ordered by measured ink coverage.
//
// The density of a glyph depends on the font, so instead of hand-written
// weights we render every candidate glyph once, measure how much of its cell
// it covers, and build a lookup table from perceptual lightness to glyph.

export const FONT_FAMILY = '"IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace'
// Line height of one text row, as a multiple of the font size.
export const LINE_HEIGHT = 1.2

const CANDIDATES = {
  // Printable ASCII; the measurement decides the order.
  // '_' and '-' are left out: they put all their ink on one line of the cell
  // and draw stripes across flat areas.
  letters: ' .\'`^",:;Il!i><~+?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$',
  // Light punctuation for the bright end of the block ramp.
  blocks: ' .·:;+=*'
}

// Shade blocks are drawn as filled cell rectangles with this ink coverage
// instead of as font glyphs: font block glyphs do not fill the line height,
// which left white stripes between rows, and IBM Plex Mono has none anyway.
// The character is what the text export writes for that step.
const BLOCK_RECTS = [['░', 0.2], ['░', 0.35], ['▒', 0.5], ['▓', 0.65], ['▓', 0.8], ['█', 1]]

// Number of glyphs kept in each ramp. Glyphs closer in coverage than this
// add nothing visible and only make the art noisier.
const RAMP_SIZE = { letters: 20, blocks: 12 }

const ramps = {}
let cellAspect = 0.5 // advance width / line height, measured below

// sRGB transfer functions, used for both pixels and glyph coverage.
export function srgbToLinear(v) {
  v /= 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

export function linearToSrgb(v) {
  const s = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055
  return Math.max(0, Math.min(255, Math.round(s * 255)))
}

// CIE L* (perceptual lightness) scaled to 0..1, from linear luminance.
export function lightness(y) {
  return y > 216 / 24389 ? 1.16 * Math.cbrt(y) - 0.16 : (y * 24389 / 27) / 100
}

function measureCoverage(chars) {
  const size = 48
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.font = `${size}px ${FONT_FAMILY}`
  const advance = ctx.measureText('M').width
  const w = Math.ceil(advance)
  const h = Math.ceil(size * LINE_HEIGHT)
  canvas.width = w
  canvas.height = h
  ctx.font = `${size}px ${FONT_FAMILY}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#000'

  const result = []
  for (const char of chars) {
    ctx.clearRect(0, 0, w, h)
    ctx.fillText(char, w / 2, h / 2)
    const { data } = ctx.getImageData(0, 0, w, h)
    let sum = 0
    for (let i = 3; i < data.length; i += 4) sum += data[i]
    result.push({ char, coverage: sum / (255 * w * h) })
  }
  return { result, aspect: advance / (size * LINE_HEIGHT) }
}

function buildRamp(name) {
  const chars = [...CANDIDATES[name]]
  const { result, aspect } = measureCoverage(chars)
  if (name === 'letters') cellAspect = aspect
  if (name === 'blocks') {
    for (const [char, coverage] of BLOCK_RECTS) result.push({ char, coverage, rect: coverage })
  }

  result.sort((a, b) => a.coverage - b.coverage)
  const max = result[result.length - 1].coverage || 1

  // Lightness assigned to a glyph: 1 - coverage / densest coverage. The
  // image side is in perceptual lightness (CIE L*), so equal steps in L* get
  // equal steps in ink. (Treating coverage as linear light instead crowds
  // almost all glyphs into the bright end, because even '$' covers only about
  // a third of its cell.)
  for (const g of result) g.light = 1 - g.coverage / max

  // Keep RAMP_SIZE glyphs spread evenly over the lightness range.
  const n = RAMP_SIZE[name]
  const picked = []
  for (let k = 0; k < n; k++) {
    const target = 1 - k / (n - 1)
    let best = null
    for (const g of result) {
      if (picked.includes(g)) continue
      if (!best || Math.abs(g.light - target) < Math.abs(best.light - target)) best = g
    }
    if (best) picked.push(best)
  }
  picked.sort((a, b) => b.light - a.light) // lightest (space) first

  // Lookup table: lightness level 0..255 -> index into picked.
  const lut = new Uint8Array(256)
  for (let v = 0; v < 256; v++) {
    const l = v / 255
    let bi = 0
    for (let i = 1; i < picked.length; i++) {
      if (Math.abs(picked[i].light - l) < Math.abs(picked[bi].light - l)) bi = i
    }
    lut[v] = bi
  }

  ramps[name] = {
    name,
    chars: picked.map(g => g.char),
    light: picked.map(g => g.light),
    // Ink coverage of a solid rectangle for block steps, 0 for font glyphs.
    rect: Float32Array.from(picked, g => g.rect || 0),
    lut
  }
}

// Measure both ramps. Call after the font has loaded.
export function initGlyphs() {
  buildRamp('letters')
  buildRamp('blocks')
}

export function getRamp(name) {
  return ramps[name] || ramps.letters
}

// Width / height of one character cell.
export function getCellAspect() {
  return cellAspect
}
