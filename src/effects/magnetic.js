import { forEachInRadius, artSize } from './util.js'

// Characters are pulled toward the pointer; while the pointer is pressed they
// are pushed away instead.
export class MagneticEffect {
  constructor() {
    this.active = false
    this.intensity = 1
  }

  update(r, dt, p) {
    if (!this.active || !p.inside) return
    const radius = artSize(r) * 0.18 * this.intensity
    const sign = p.down ? 1 : -1
    forEachInRadius(r, p.x, p.y, radius, (i, dx, dy, d, fall) => {
      const pull = Math.min(d * 0.6, radius * 0.25) * fall * fall * this.intensity
      if (d < 0.001) return
      r.tx[i] += sign * (dx / d) * pull
      r.ty[i] += sign * (dy / d) * pull
    })
  }
}
