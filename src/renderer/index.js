// Canvas renderer for a character grid.
//
// Per-character state lives in typed arrays so that effects and drawing stay
// cheap at 10-20k characters. Layout is computed in CSS pixels and the canvas
// backing store is scaled by devicePixelRatio, so the grid (and therefore the
// conversion result) never depends on the screen density.

import { FONT_FAMILY, LINE_HEIGHT, getRamp, getCellAspect } from '../converter/glyphs.js'

export const PAPER = '#ffffff'
export const INK = '#1b1b1b'

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.cols = 0
    this.rows = 0
    this.n = 0
    this.cw = 0 // cell width, CSS px
    this.ch = 0 // cell height, CSS px
    this.cssW = 0
    this.cssH = 0
    this.dpr = 1
    this.colorMode = true
    this.ramp = getRamp('letters')
    this.dirty = true
    this.moving = false
    this.reveal = null
  }

  // Replace the grid. Keeps animation state when the size is unchanged
  // (video frames), resets it otherwise.
  setGrid(grid) {
    const sameSize = grid.cols === this.cols && grid.rows === this.rows
    this.grid = grid
    if (!sameSize) {
      this.cols = grid.cols
      this.rows = grid.rows
      const n = this.n = grid.cols * grid.rows
      this.glyph = new Uint8Array(n)
      this.over = new Int16Array(n).fill(-1)
      this.ox = new Float32Array(n)
      this.oy = new Float32Array(n)
      this.vx = new Float32Array(n)
      this.vy = new Float32Array(n)
      this.tx = new Float32Array(n)
      this.ty = new Float32Array(n)
      this.alpha = new Float32Array(n).fill(1)
      this.scale = new Float32Array(n).fill(1)
      this.fill = new Array(n)
    }
    this.refreshGlyphs()
    const { rgb } = grid
    for (let i = 0; i < this.n; i++) {
      this.fill[i] = `rgb(${rgb[i * 3]},${rgb[i * 3 + 1]},${rgb[i * 3 + 2]})`
    }
    this.dirty = true
    return !sameSize
  }

  setRamp(ramp) {
    this.ramp = ramp
    if (this.over) this.over.fill(-1)
    this.refreshGlyphs()
  }

  refreshGlyphs() {
    if (!this.grid) return
    const { lut } = this.ramp
    const { level } = this.grid
    for (let i = 0; i < this.n; i++) this.glyph[i] = lut[level[i]]
    this.dirty = true
  }

  // Fit the grid into a box of availW x availH CSS pixels.
  layout(availW, availH) {
    if (!this.cols) return
    const aspect = getCellAspect()
    const ch = Math.min(availH / this.rows, availW / (this.cols * aspect))
    this.ch = ch
    this.cw = ch * aspect
    this.cssW = Math.round(this.cols * this.cw)
    this.cssH = Math.round(this.rows * this.ch)
    this.dpr = Math.min(window.devicePixelRatio || 1, 3)
    this.canvas.style.width = this.cssW + 'px'
    this.canvas.style.height = this.cssH + 'px'
    this.canvas.width = Math.round(this.cssW * this.dpr)
    this.canvas.height = Math.round(this.cssH * this.dpr)
    this.dirty = true
  }

  // Start a column-by-column fade-in of the current grid.
  startReveal(direction = 'next', reduced = false) {
    if (reduced) return
    this.reveal = { start: performance.now(), dir: direction, colDelay: Math.min(12, 700 / this.cols), fade: 180 }
  }

  // Ease characters toward their targets. Effects write tx/ty/vx/vy/alpha/
  // scale/over before this is called.
  update(dt) {
    const f = Math.min(dt, 64) / 16.67
    const k = 1 - Math.pow(0.8, f)
    const damp = Math.pow(0.88, f)
    const { ox, oy, vx, vy, tx, ty, n } = this
    let moving = false
    for (let i = 0; i < n; i++) {
      let x = ox[i], y = oy[i]
      let u = vx[i], v = vy[i]
      if (u !== 0 || v !== 0) {
        x += u * f
        y += v * f
        u *= damp
        v *= damp
        if (Math.abs(u) < 0.01) u = 0
        if (Math.abs(v) < 0.01) v = 0
        vx[i] = u
        vy[i] = v
      }
      x += (tx[i] - x) * k
      y += (ty[i] - y) * k
      if (Math.abs(x - tx[i]) < 0.02) x = tx[i]
      if (Math.abs(y - ty[i]) < 0.02) y = ty[i]
      if (x !== 0 || y !== 0 || u !== 0 || v !== 0) moving = true
      ox[i] = x
      oy[i] = y
    }
    if (this.moving || moving) this.dirty = true
    this.moving = moving
  }

  // Draw at the canvas's own resolution, or into another context at `scale`.
  draw(now = performance.now(), target = null, scale = this.dpr) {
    if (!this.n) return
    const ctx = target || this.ctx
    const { cols, n, cw, ch, glyph, over, ox, oy, alpha, fill } = this
    const chars = this.ramp.chars
    const colorMode = this.colorMode

    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.globalAlpha = 1
    ctx.fillStyle = PAPER
    ctx.fillRect(0, 0, this.cssW, this.cssH)
    ctx.font = `${ch / LINE_HEIGHT}px ${FONT_FAMILY}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = INK

    let reveal = this.reveal
    if (reveal && now - reveal.start > cols * reveal.colDelay + reveal.fade) {
      reveal = this.reveal = null
    }

    let lastFill = null
    let lastAlpha = 1
    const halfW = cw / 2, halfH = ch / 2
    const sc = this.scale
    const rect = this.ramp.rect
    for (let i = 0; i < n; i++) {
      const g = over[i] >= 0 ? over[i] : glyph[i]
      if (g === 0) continue // the lightest glyph is a space
      const col = i % cols
      let a = alpha[i]
      if (reveal) {
        const order = reveal.dir === 'prev' ? cols - 1 - col : col
        const t = (now - reveal.start - order * reveal.colDelay) / reveal.fade
        if (t <= 0) continue
        if (t < 1) a *= t
      }
      const r = rect[g]
      if (r) a *= r
      if (a <= 0.01) continue
      if (a !== lastAlpha) { ctx.globalAlpha = a; lastAlpha = a }
      if (colorMode) {
        const fs = fill[i]
        if (fs !== lastFill) { ctx.fillStyle = fs; lastFill = fs }
      }
      const row = (i - col) / cols
      if (r) {
        // Block step: a rectangle snapped to device pixels so that
        // neighbouring cells tile with no seam at any pixel ratio.
        const x0 = Math.round((col * cw + ox[i]) * scale)
        const x1 = Math.round(((col + 1) * cw + ox[i]) * scale)
        const y0 = Math.round((row * ch + oy[i]) * scale)
        const y1 = Math.round(((row + 1) * ch + oy[i]) * scale)
        ctx.fillRect(x0 / scale, y0 / scale, (x1 - x0) / scale, (y1 - y0) / scale)
        continue
      }
      const x = col * cw + halfW + ox[i]
      const y = row * ch + halfH + oy[i]
      const s = sc[i]
      if (s !== 1) {
        ctx.setTransform(scale * s, 0, 0, scale * s, x * scale, y * scale)
        ctx.fillText(chars[g], 0, 0)
        ctx.setTransform(scale, 0, 0, scale, 0, 0)
      } else {
        ctx.fillText(chars[g], x, y)
      }
    }
    ctx.globalAlpha = 1
    this.dirty = !!reveal
  }

  get needsDraw() {
    return this.dirty || this.moving || !!this.reveal
  }

  // Render the current frame at a fixed scale (independent of the screen).
  renderToCanvas(scale = 2) {
    const c = document.createElement('canvas')
    c.width = Math.round(this.cssW * scale)
    c.height = Math.round(this.cssH * scale)
    this.draw(performance.now(), c.getContext('2d'), scale)
    this.dirty = true
    return c
  }

  toText() {
    const chars = this.ramp.chars
    const lines = []
    for (let r = 0; r < this.rows; r++) {
      let line = ''
      for (let c = 0; c < this.cols; c++) {
        const i = r * this.cols + c
        const g = this.over[i] >= 0 ? this.over[i] : this.glyph[i]
        line += chars[g]
      }
      lines.push(line.trimEnd())
    }
    return lines.join('\n') + '\n'
  }

  // Grid coordinates of a point in CSS pixels relative to the canvas.
  cellAt(x, y) {
    return { col: Math.floor(x / this.cw), row: Math.floor(y / this.ch) }
  }
}
