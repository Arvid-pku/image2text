import { forEachInRadius, artSize } from './util.js'

// Characters near the pointer are pushed outward like water; faster pointer
// movement makes a wider, stronger ripple.
export class RippleEffect {
  constructor() {
    this.active = false
    this.intensity = 1
  }

  update(r, dt, p) {
    if (!this.active || !p.inside) return
    const speed = Math.min(p.speed, 40)
    const radius = (artSize(r) * 0.1 + speed * 2) * this.intensity
    const amp = (0.5 + speed * 0.06) * this.intensity * r.cw * 1.6
    forEachInRadius(r, p.x, p.y, radius, (i, dx, dy, d, fall) => {
      if (d < 0.001) return
      const push = fall * fall * amp
      r.tx[i] += (dx / d) * push
      r.ty[i] += (dy / d) * push
    })
  }
}
