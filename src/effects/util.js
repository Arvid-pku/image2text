// Shared helpers for effects. Effects work in CSS pixels on the renderer's
// typed arrays and only visit cells inside the bounding box of their radius.

// Calls fn(i, dx, dy, d, fall) for every cell whose centre lies within
// `radius` of (x, y). fall goes from 1 at the centre to 0 at the edge.
export function forEachInRadius(r, x, y, radius, fn) {
  const { cols, rows, cw, ch } = r
  if (!cols || radius <= 0) return
  const c0 = Math.max(0, Math.floor((x - radius) / cw))
  const c1 = Math.min(cols - 1, Math.ceil((x + radius) / cw))
  const r0 = Math.max(0, Math.floor((y - radius) / ch))
  const r1 = Math.min(rows - 1, Math.ceil((y + radius) / ch))
  const r2 = radius * radius
  for (let row = r0; row <= r1; row++) {
    const cy = row * ch + ch / 2
    for (let col = c0; col <= c1; col++) {
      const cx = col * cw + cw / 2
      const dx = cx - x
      const dy = cy - y
      const d2 = dx * dx + dy * dy
      if (d2 >= r2) continue
      const d = Math.sqrt(d2)
      fn(row * cols + col, dx, dy, d, 1 - d / radius)
    }
  }
}

// Size of the art's shorter side; effect radii scale with it so the effect
// looks the same on a phone and on a large screen.
export function artSize(r) {
  return Math.min(r.cssW, r.cssH)
}
