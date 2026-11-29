// Image -> character grid conversion.
//
// Pipeline: decode -> area-averaged downscale -> per-cell mean colour in
// linear light -> perceptual lightness (CIE L*) -> optional auto-levels ->
// 8-bit level. The renderer maps the level to a glyph through the measured
// ramp, so switching character sets does not require a new conversion.

import { srgbToLinear, linearToSrgb, lightness, getCellAspect } from './glyphs.js'

export const MAX_FILE_BYTES = 100 * 1024 * 1024
export const MAX_PIXELS = 100e6
// Long side of the stored source image; more detail than this is never used.
const SOURCE_MAX_SIDE = 2048

const INK_DARKEN = 0.6
// Share of histogram equalisation in the tone curve, and its clip limit
// (multiples of the mean bin count).
const EQ_MIX = 0.85
const EQ_CLIP = 3

const LINEAR = new Float32Array(256)
for (let i = 0; i < 256; i++) LINEAR[i] = srgbToLinear(i)

export class ConvertError extends Error {}

function makeCanvas(w, h) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, w)
  c.height = Math.max(1, h)
  return c
}

// Downscale by repeated halving (each step is an exact 2x2 box filter), then
// one final high-quality resample. Avoids the aliasing of a single large step.
export function downscale(src, w, h, tw, th) {
  let cur = src
  let cw = w
  let ch = h
  while (cw / 2 >= tw && ch / 2 >= th && cw > 1 && ch > 1) {
    const nw = Math.ceil(cw / 2)
    const nh = Math.ceil(ch / 2)
    const c = makeCanvas(nw, nh)
    const ctx = c.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh)
    cur = c
    cw = nw
    ch = nh
  }
  const out = makeCanvas(tw, th)
  const ctx = out.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(cur, 0, 0, cw, ch, 0, 0, tw, th)
  return out
}

// Decode an image file into a canvas no larger than SOURCE_MAX_SIDE.
export async function decodeImage(file) {
  if (file.size > MAX_FILE_BYTES) {
    throw new ConvertError(`This file is ${Math.round(file.size / 1048576)} MB. Images up to 100 MB can be opened.`)
  }
  let bitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new ConvertError(`"${file.name}" could not be read as an image. The file may be damaged or in a format this browser cannot decode.`)
  }
  const { width, height } = bitmap
  if (!width || !height) {
    bitmap.close()
    throw new ConvertError(`"${file.name}" has no pixels.`)
  }
  if (width * height > MAX_PIXELS) {
    bitmap.close()
    throw new ConvertError(`This image is ${Math.round(width * height / 1e6)} megapixels. Images up to 100 megapixels can be opened.`)
  }
  const s = Math.min(1, SOURCE_MAX_SIDE / Math.max(width, height))
  const canvas = downscale(bitmap, width, height, Math.round(width * s), Math.round(height * s))
  bitmap.close()
  return canvas
}

// Grid size for a target number of characters and a source aspect ratio.
export function gridSize(srcW, srcH, targetChars) {
  const cell = getCellAspect()
  const cols = Math.max(4, Math.round(Math.sqrt(targetChars * (srcW / srcH) / cell)))
  const rows = Math.max(2, Math.round(cols * (srcH / srcW) * cell))
  return { cols, rows }
}

// Sub-samples per cell. Cells are about twice as tall as wide, so sample
// 2 x 4 so that each sub-sample covers a roughly square area.
const SX = 2
const SY = 4

/**
 * Convert a drawable source to a grid.
 * @param {CanvasImageSource} src  canvas, image bitmap or video element
 * @param {number} srcW
 * @param {number} srcH
 * @param {number} cols
 * @param {number} rows
 * @param {{mirror?: boolean, levels?: {lo:number, hi:number}|null, smooth?: number, autoLevels?: boolean}} opts
 *   `levels` carries the black/white points between video frames so that
 *   auto-levels does not flicker; `smooth` is the blend factor for them.
 */
export function convert(src, srcW, srcH, cols, rows, opts = {}) {
  const sw = cols * SX
  const sh = rows * SY
  let sample
  if (opts.sampler && opts.sampler.width === sw && opts.sampler.height === sh) {
    sample = opts.sampler
  } else {
    sample = makeCanvas(sw, sh)
  }
  const sctx = sample.getContext('2d', { willReadFrequently: true })
  sctx.imageSmoothingQuality = 'high'
  sctx.save()
  if (opts.mirror) {
    sctx.translate(sw, 0)
    sctx.scale(-1, 1)
  }
  if (srcW > sw * 2 || srcH > sh * 2) {
    // Large ratio: go through the halving filter first.
    const small = downscale(src, srcW, srcH, sw, sh)
    sctx.drawImage(small, 0, 0)
  } else {
    sctx.drawImage(src, 0, 0, srcW, srcH, 0, 0, sw, sh)
  }
  sctx.restore()
  const { data } = sctx.getImageData(0, 0, sw, sh)

  const n = cols * rows
  const light = new Float32Array(n)
  const rgb = new Uint8Array(n * 3)
  const inv = 1 / (SX * SY)
  const hist = new Uint32Array(256)

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let R = 0, G = 0, B = 0
      for (let y = 0; y < SY; y++) {
        let p = ((r * SY + y) * sw + c * SX) * 4
        for (let x = 0; x < SX; x++, p += 4) {
          // Composite transparent pixels over white paper.
          const a = data[p + 3] / 255
          R += LINEAR[data[p]] * a + (1 - a)
          G += LINEAR[data[p + 1]] * a + (1 - a)
          B += LINEAR[data[p + 2]] * a + (1 - a)
        }
      }
      R *= inv; G *= inv; B *= inv
      const i = r * cols + c
      const L = lightness(0.2126 * R + 0.7152 * G + 0.0722 * B)
      light[i] = L
      hist[Math.min(255, Math.round(L * 255))]++
      // Glyphs cover only part of their cell, so a glyph in the cell's own
      // colour looks paler than the picture. Darken the ink a little.
      rgb[i * 3] = linearToSrgb(R * INK_DARKEN)
      rgb[i * 3 + 1] = linearToSrgb(G * INK_DARKEN)
      rgb[i * 3 + 2] = linearToSrgb(B * INK_DARKEN)
    }
  }

  // Auto-levels: stretch the 1st..99th percentile of lightness to the full
  // ramp, with the gain capped so that flat images are not blown up.
  let lo = 0, hi = 1
  let flat = false
  if (opts.autoLevels !== false) {
    let acc = 0
    let p1 = 0, p99 = 255
    const a = n * 0.01, b = n * 0.99
    let foundLo = false
    for (let v = 0; v < 256; v++) {
      acc += hist[v]
      if (!foundLo && acc >= a) { p1 = v; foundLo = true }
      if (acc >= b) { p99 = v; break }
    }
    lo = p1 / 255
    hi = p99 / 255
    // A nearly flat picture (one colour, fog) is not stretched or equalised:
    // a solid dark image should stay dark, not become mid-grey.
    flat = hi - lo < 0.25
    if (flat) {
      lo = 0
      hi = 1
    }
    if (opts.levels) {
      const k = opts.smooth ?? 0.15
      lo = opts.levels.lo + (lo - opts.levels.lo) * k
      hi = opts.levels.hi + (hi - opts.levels.hi) * k
      opts.levels.lo = lo
      opts.levels.hi = hi
    }
  }

  // Clipped histogram equalisation, blended with the global stretch. On a
  // high-key picture (snow, a white wall) the stretch alone pushes skin and
  // other light mid-tones into the last steps of the ramp, which are dots and
  // spaces; equalisation gives those tones more glyph steps. The clip keeps a
  // large flat area from taking over the ramp. Both mappings are monotonic,
  // so a gradient stays a gradient.
  const clipped = new Float32Array(256)
  const limit = Math.max(1, (n / 256) * EQ_CLIP)
  let excess = 0
  for (let v = 0; v < 256; v++) {
    clipped[v] = Math.min(hist[v], limit)
    excess += hist[v] - clipped[v]
  }
  const cdf = new Float32Array(256)
  let cum = 0
  const total = n
  for (let v = 0; v < 256; v++) {
    const h = clipped[v] + excess / 256
    cdf[v] = (cum + h / 2) / total
    cum += h
  }
  if (opts.levels) {
    // Video: move the equalisation curve slowly as well.
    const k = opts.smooth ?? 0.15
    if (opts.levels.cdf) {
      for (let v = 0; v < 256; v++) cdf[v] = opts.levels.cdf[v] + (cdf[v] - opts.levels.cdf[v]) * k
    }
    opts.levels.cdf = cdf
  }

  const mix = flat || opts.autoLevels === false ? 0 : EQ_MIX
  const mapped = new Float32Array(n)
  const scale = 1 / Math.max(1e-3, hi - lo)
  for (let i = 0; i < n; i++) {
    const g = Math.max(0, Math.min(1, (light[i] - lo) * scale))
    const e = cdf[Math.min(255, Math.round(light[i] * 255))]
    mapped[i] = (1 - mix) * g + mix * e
  }

  // Local contrast (unsharp mask). At a few thousand cells most of the
  // picture's structure is in edges such as eyes, lips and outlines;
  // boosting the difference to the neighbourhood keeps them readable.
  const amount = opts.detail ?? 1
  const blur = amount > 0 ? boxBlur(mapped, cols, rows, Math.max(2, Math.round(cols / 32))) : mapped
  const level = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const v = mapped[i] + amount * (mapped[i] - blur[i])
    level[i] = Math.round(Math.max(0, Math.min(1, v)) * 255)
  }

  return { cols, rows, level, rgb, lo, hi, sampler: sample }
}

// Separable box blur of a cols x rows grid with the given radius.
function boxBlur(src, cols, rows, radius) {
  const tmp = new Float32Array(src.length)
  const out = new Float32Array(src.length)
  const pass = (a, b, len, count, stride, step) => {
    for (let k = 0; k < count; k++) {
      const base = k * stride
      let sum = 0
      let num = 0
      for (let j = 0; j < Math.min(radius, len); j++) { sum += a[base + j * step]; num++ }
      for (let j = 0; j < len; j++) {
        const add = j + radius
        const sub = j - radius - 1
        if (add < len) { sum += a[base + add * step]; num++ }
        if (sub >= 0) { sum -= a[base + sub * step]; num-- }
        b[base + j * step] = sum / num
      }
    }
  }
  pass(src, tmp, cols, rows, cols, 1) // rows
  pass(tmp, out, rows, cols, 1, cols) // columns
  return out
}
