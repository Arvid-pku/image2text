// The images opened in this session, newest last. Each entry keeps the
// downscaled source canvas so that the grid can be rebuilt at any density.
export class Gallery {
  constructor(max = 8) {
    this.items = []
    this.index = -1
    this.max = max
  }

  get count() {
    return this.items.length
  }

  get current() {
    return this.items[this.index] || null
  }

  add(source, name) {
    if (this.items.length >= this.max) this.items.shift()
    this.items.push({ source, name })
    this.index = this.items.length - 1
    return this.current
  }

  // Move by +1 / -1 with wrap-around. Returns the new item or null.
  step(delta) {
    if (this.items.length < 2) return null
    this.index = (this.index + delta + this.items.length) % this.items.length
    return this.current
  }
}
