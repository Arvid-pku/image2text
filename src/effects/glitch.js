import { forEachInRadius, artSize } from './util.js'

// A click scrambles the characters around it for a moment; they then snap
// back to the picture.
export class GlitchEffect {
  constructor() {
    this.active = false
    this.intensity = 1
    this.duration = 380
    this.bursts = []
  }

  trigger(x, y, now = performance.now()) {
    if (!this.active) return false
    this.bursts.push({ x, y, start: now })
    return true
  }

  update(r, dt, p, now) {
    if (!this.bursts.length) return
    const radius = artSize(r) * 0.11
    const last = r.ramp.chars.length - 1
    this.bursts = this.bursts.filter(b => {
      const t = (now - b.start) / this.duration
      if (t >= 1 || !this.active) {
        forEachInRadius(r, b.x, b.y, radius, i => { r.over[i] = -1 })
        r.dirty = true
        return false
      }
      const strength = (1 - t) * this.intensity
      forEachInRadius(r, b.x, b.y, radius, (i, dx, dy, d, fall) => {
        if (Math.random() < strength * 0.4) r.over[i] = 1 + ((Math.random() * last) | 0)
        r.tx[i] += (Math.random() - 0.5) * strength * r.cw * 1.4 * fall
        r.ty[i] += (Math.random() - 0.5) * strength * r.ch * 0.8 * fall
      })
      r.dirty = true
      return true
    })
  }
}
