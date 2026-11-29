// After a while without input the characters start to wander a little; any
// interaction calls them back.
export class DriftEffect {
  constructor() {
    this.active = false
    this.idle = 0
    this.strength = 0
    this.time = 0
    this.idleThreshold = 15000
  }

  recordActivity() {
    this.idle = 0
  }

  update(r, dt) {
    if (!this.active) {
      this.strength = 0
      return
    }
    this.idle += dt
    this.time += dt / 1000
    const goal = this.idle > this.idleThreshold ? 1 : 0
    this.strength += (goal - this.strength) * Math.min(1, dt / (goal ? 8000 : 600))
    if (this.strength < 0.01) return
    const { n, cw, ch, tx, ty } = r
    const t = this.time * 0.35
    const ax = cw * 1.2 * this.strength
    const ay = ch * 0.5 * this.strength
    for (let i = 0; i < n; i++) {
      // Cheap per-cell phase from the index.
      const ph = (i * 2.399963) % 6.2832
      tx[i] += Math.sin(t + ph) * ax
      ty[i] += Math.cos(t * 0.8 + ph * 1.3) * ay
    }
  }
}
