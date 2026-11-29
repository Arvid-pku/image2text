import { forEachInRadius, artSize } from './util.js'

// Dragging smears the characters like wet paint; a spring in the renderer
// slowly pulls them back into place.
export class SmearEffect {
  constructor() {
    this.active = false
    this.intensity = 1
  }

  update(r, dt, p) {
    if (!this.active || !p.down || !p.inside) return
    if (Math.abs(p.dx) + Math.abs(p.dy) < 0.5) return
    const radius = artSize(r) * 0.08 * this.intensity
    forEachInRadius(r, p.x, p.y, radius, (i, dx, dy, d, fall) => {
      r.vx[i] += p.dx * fall * 0.45 * this.intensity
      r.vy[i] += p.dy * fall * 0.45 * this.intensity
    })
  }
}
