import type { Point } from './model'

export const defaultBend = 0.25
const fullTurn = Math.PI * 2

type HitTest = (point: Point) => boolean

// Walk back from the port until the arrow clears the node, then refine the
// crossing to subpixel accuracy. The port itself remains the editing anchor.
function placeArrow(end: Point, tangent: number, curvature: number, length: number, inside?: HitTest) {
  function at(back: number) {
    const angle = tangent - back * curvature
    const halfTurn = back * curvature / 2
    const chord = halfTurn ? back * Math.sin(halfTurn) / halfTurn : back
    const tip = {
      x: end.x - chord * Math.cos(tangent - halfTurn),
      y: end.y - chord * Math.sin(tangent - halfTurn),
    }
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    return { tip, before: { x: tip.x - dx, y: tip.y - dy }, dx, dy }
  }
  function covered(back: number, hit: HitTest) {
    const { tip, dx, dy } = at(back)
    const behind = (along: number, across: number) => ({
      x: tip.x - along * dx - across * dy,
      y: tip.y - along * dy + across * dx,
    })
    if (hit(behind(0.1, 0))) return true
    // Check both sides of the triangle, including where a corner of the node
    // can cross the arrow between its tip and base.
    for (let i = 1; i <= 5; i++) {
      const width = 4.6 * i / 5
      if (hit(behind(2 * i, width)) || hit(behind(2 * i, -width))) return true
    }
    return false
  }
  let back = 0
  if (inside && Number.isFinite(length) && covered(0, inside)) {
    let low = 0
    let high = Math.min(1, length)
    while (high < length && covered(high, inside)) {
      low = high
      high = Math.min(length, high * 1.5)
    }
    if (!covered(high, inside)) {
      for (let i = 0; i < 24 && high - low > 0.05; i++) {
        const mid = (low + high) / 2
        if (covered(mid, inside)) low = mid
        else high = mid
      }
      back = high
    }
  }
  const { tip, before } = at(back)
  return { tip, before }
}

// Bend is the signed rise at the midpoint, measured in chord lengths.
export function arcGeometry(a: Point, b: Point, bend = defaultBend, inside?: HitTest) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const chord = Math.hypot(dx, dy)
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  const start = 'M' + a.x + ' ' + a.y
  const end = b.x + ' ' + b.y
  const extrema = [a, b]
  const rise = Math.abs(bend)
  if (!chord || rise < 1e-7 || !Number.isFinite(rise)) {
    const arrow = placeArrow(b, Math.atan2(dy, dx), 0, chord, inside)
    return { path: start + ' L' + end, label: mid, ...arrow, extrema }
  }

  const radius = chord * (1 / (8 * rise) + rise / 2)
  const label = { x: mid.x + dy * bend, y: mid.y - dx * bend }
  const large = rise > 0.5 ? 1 : 0
  const sweep = bend > 0 ? 1 : 0
  const path = start + ' A' + [radius, radius, 0, large, sweep].join(' ') + ' ' + end
  const chordAngle = Math.atan2(dy, dx)
  const halfAngle = 2 * Math.atan(2 * bend)
  const tangent = chordAngle + halfAngle
  const arrow = placeArrow(b, tangent, Math.sign(bend) / radius, 2 * Math.abs(halfAngle) * radius, inside)

  // Only the cardinal points crossed by this sweep contribute to its bounds.
  const sign = Math.sign(bend)
  const centerOffset = bend - sign * radius / chord
  const center = { x: mid.x + dy * centerOffset, y: mid.y - dx * centerOffset }
  const startAngle = chordAngle - halfAngle - sign * Math.PI / 2
  for (let i = 0; i < 4; i++) {
    const angle = i * Math.PI / 2
    const travel = (sign * (angle - startAngle) % fullTurn + fullTurn) % fullTurn
    if (travel < 2 * Math.abs(halfAngle)) {
      extrema.push({ x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) })
    }
  }
  return { path, label, ...arrow, extrema }
}

export function arcBend(a: Point, b: Point, p: Point) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const chord = Math.hypot(dx, dy)
  if (!chord) return 0
  const projection = (p.x - a.x) * (dy / chord) - (p.y - a.y) * (dx / chord)
  return Math.max(-2, Math.min(2, projection / chord))
}
