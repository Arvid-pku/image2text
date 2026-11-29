// Pointer movement builds up a wind that blows the whole picture in the
// direction of travel, with some turbulence, and slowly dies down.
export class WindEffect {
  constructor() {
    this.active = false
    this.intensity = 1
    this.wx = 0
    this.wy = 0
    this.time = 0
  }

  push(dx, dy) {
    if (!this.active) return
    this.wx += dx * 0.08
    this.wy += dy * 0.08
    const s = Math.hypot(this.wx, this.wy)
    const max = 5
    if (s > max) {
      this.wx *= max / s
      this.wy *= max / s
    }
  }

  update(r, dt) {
    if (!this.active) {
      this.wx = this.wy = 0
      return
    }
    const f = Math.min(dt, 64) / 16.67
    const decay = Math.pow(0.965, f)
    this.wx *= decay
    this.wy *= decay
    this.time += dt / 1000
    if (Math.hypot(this.wx, this.wy) < 0.05) return
    const { cols, n, cw, tx, ty } = r
    const t = this.time
    const k = this.intensity * cw * 0.5
    for (let i = 0; i < n; i++) {
      const col = i % cols
      const row = (i - col) / cols
      const turb = 1 + 0.45 * Math.sin(col * 0.25 + row * 0.18 + t * 2)
      tx[i] += this.wx * turb * k
      ty[i] += this.wy * turb * k
    }
  }
}
