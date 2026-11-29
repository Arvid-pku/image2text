// The art "breathes": a slow travelling wave of opacity, and a few characters
// at a time swap to a neighbour of similar density.
export class BreathingEffect {
  constructor() {
    this.active = false
    this.time = 0
  }

  update(r, dt) {
    if (!this.active || !r.n) return
    this.time += dt / 1000
    const t = this.time
    const { cols, n, alpha, over, glyph } = r
    const last = r.ramp.chars.length - 1
    for (let i = 0; i < n; i++) {
      const col = i % cols
      const row = (i - col) / cols
      const p = Math.sin(t * 0.9 + (col + row) * 0.12) + Math.sin(t * 0.55 + (col * 0.7 - row * 0.3) * 0.15)
      // Quantised so that neighbouring cells share one canvas alpha state.
      alpha[i] = Math.round((0.84 + 0.08 * p) * 24) / 24
    }
    // Swap a small random sample per frame; swapped cells drift back later.
    const swaps = Math.ceil(n * 0.0015 * Math.min(dt, 64) / 16.67)
    for (let s = 0; s < swaps; s++) {
      const i = (Math.random() * n) | 0
      const g = glyph[i]
      if (over[i] >= 0) { over[i] = -1; continue }
      if (g === 0) continue
      over[i] = Math.max(1, Math.min(last, g + (Math.random() < 0.5 ? -1 : 1)))
    }
  }

  stop(r) {
    if (!r.n) return
    r.alpha.fill(1)
    r.over.fill(-1)
    r.dirty = true
  }
}
