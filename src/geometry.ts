import dagre from '@dagrejs/dagre'
import type { Diagram, FlowEdge, FlowNode, Point, Side, Size, View } from './model'
import { sides } from './model'

export const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))
export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)
export const world = (point: Point, view: View) => ({ x: (point.x - view.x) / view.zoom, y: (point.y - view.y) / view.zoom })
export const screen = (point: Point, view: View) => ({ x: point.x * view.zoom + view.x, y: point.y * view.zoom + view.y })
export const center = (size: Size) => ({ x: size.width / 2, y: size.height / 2 })
export const origin = { x: 0, y: 0 }
export const directions: Record<Side, Point> = {
  left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 },
}
export function anchor(n: FlowNode, side: Side): Point {
  const dir = directions[side]
  const w = n.type === 'data' ? n.width * 0.86 : n.width
  const h = n.type === 'document' && side === 'bottom' ? n.height * 0.82 : n.height
  return { x: n.x + dir.x * w / 2, y: n.y + dir.y * h / 2 }
}
export function nearest(n: FlowNode, p: Point) {
  return sides.reduce((best, side) => distance(anchor(n, side), p) < distance(anchor(n, best), p) ? side : best)
}
export function facing(n: FlowNode, target: Point): Side {
  const dx = target.x - n.x
  const dy = target.y - n.y
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left'
  return dy > 0 ? 'bottom' : 'top'
}
export function destination(n: FlowNode, cursor: Point, source: Point): Side {
  const side = nearest(n, cursor)
  if (distance(anchor(n, side), cursor) < Math.min(18, n.height * 0.36, n.width * 0.36)) return side
  return facing(n, source)
}
export function contains(n: FlowNode, p: Point, margin = 0) {
  return Math.abs(n.x - p.x) <= n.width / 2 + margin && Math.abs(n.y - p.y) <= n.height / 2 + margin
}
export function bounds(nodes: FlowNode[], padding = 0) {
  if (!nodes.length) return { x: 0, y: 0, width: 1, height: 1 }
  const left = Math.min(...nodes.map(n => n.x - n.width / 2)) - padding
  const top = Math.min(...nodes.map(n => n.y - n.height / 2)) - padding
  const width = Math.max(...nodes.map(n => n.x + n.width / 2)) + padding - left
  const height = Math.max(...nodes.map(n => n.y + n.height / 2)) + padding - top
  return { x: left, y: top, width, height }
}
export function fit(size: Size, nodes: FlowNode[], max = 1): View {
  const box = bounds(nodes)
  const top = size.height < 520 ? 76 : 96
  const bottom = size.width < 650 ? 80 : 50
  const zoom = clamp(Math.min((size.width - 72) / box.width, (size.height - top - bottom) / box.height), 0.05, max)
  return {
    zoom,
    x: Math.round(size.width / 2 - (box.x + box.width / 2) * zoom),
    y: Math.round((size.height + top - bottom) / 2 - (box.y + box.height / 2) * zoom),
  }
}

const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const str = (p: Point) => p.x + ' ' + p.y
function advance(a: Point, direction: Point, amount: number) {
  return { x: a.x + direction.x * amount, y: a.y + direction.y * amount }
}
function elbowPoints(a: Point, b: Point, s: Point, t: Point) {
  const horizontal = s.x !== 0
  const dx = b.x - a.x
  const dy = b.y - a.y
  const forward = s.x * dx + s.y * dy
  const backward = -t.x * dx - t.y * dy
  if (horizontal !== (t.x !== 0)) {
    if (forward >= 12 && backward >= 12) {
      return [a, horizontal ? { x: b.x, y: a.y } : { x: a.x, y: b.y }, b]
    }
    const start = advance(a, s, 26)
    const end = advance(b, t, 26)
    return [a, start, horizontal ? { x: start.x, y: end.y } : { x: end.x, y: start.y }, end, b]
  }
  if (forward <= 0 && (s.x !== t.x || s.y !== t.y)) {
    const start = advance(a, s, 26)
    const end = advance(b, t, 26)
    const mid = midpoint(start, end)
    if (horizontal) {
      const y = Math.abs(dy) < 64 ? Math.min(a.y, b.y) - 70 : mid.y
      return [a, start, { x: start.x, y }, { x: end.x, y }, end, b]
    }
    const x = Math.abs(dx) < 110 ? Math.min(a.x, b.x) - 130 : mid.x
    return [a, start, { x, y: start.y }, { x, y: end.y }, end, b]
  }
  const mid = midpoint(a, b)
  if (s.x === t.x && s.y === t.y) {
    Object.assign(mid, advance(forward > 0 ? b : a, s, 32))
  }
  if (horizontal) return [a, { x: mid.x, y: a.y }, { x: mid.x, y: b.y }, b]
  return [a, { x: a.x, y: mid.y }, { x: b.x, y: mid.y }, b]
}
function toward(a: Point, b: Point, amount: number) {
  const fraction = amount / (distance(a, b) || 1)
  return { x: a.x + (b.x - a.x) * fraction, y: a.y + (b.y - a.y) * fraction }
}
export function route(edge: FlowEdge, source: FlowNode, target: FlowNode) {
  const a = anchor(source, edge.from.side)
  const b = anchor(target, edge.to.side)
  const s = directions[edge.from.side]
  const t = directions[edge.to.side]
  const start = 'M' + str(a)
  const end = ' L' + str(b)
  if (edge.route === 'line') return { path: start + end, label: midpoint(a, b), before: a, tip: b }
  if (edge.route === 'curve') {
    const offset = Math.max(30, distance(a, b) * 0.43)
    const c = advance(a, s, offset)
    const d = advance(b, t, offset)
    const label = midpoint(midpoint(midpoint(a, b), midpoint(c, d)), midpoint(c, d))
    return { path: start + ' C' + str(c) + ' ' + str(d) + ' ' + str(b), label, before: d, tip: b }
  }
  const points = elbowPoints(a, b, s, t).filter((p, i, list) => i === 0 || distance(p, list[i - 1]) > 0.01)
  let path = start
  let label = midpoint(a, b)
  let longest = 0
  for (let i = 1; i < points.length; i++) {
    const previous = points[i - 1]
    const p = points[i]
    const next = points[i + 1]
    const length = distance(previous, p)
    if (length > longest) {
      longest = length
      label = midpoint(previous, p)
    }
    if (next) {
      const r = Math.min(12, length / 2, distance(p, next) / 2)
      path += ' L' + str(toward(p, previous, r)) + ' Q' + str(p) + ' ' + str(toward(p, next, r))
    }
  }
  if (points.length === 3 && (a.x === b.x || a.y === b.y)) label = midpoint(a, b)
  return { path: path + end, label, before: points.at(-2) ?? a, tip: b }
}

export function arrange(graph: Diagram, direction: 'TB' | 'LR'): Diagram {
  const layout = new dagre.graphlib.Graph().setGraph({ rankdir: direction, ranksep: 66, nodesep: 90 })
  layout.setDefaultEdgeLabel(() => ({}))
  graph.nodes.forEach(n => layout.setNode(n.id, { width: n.width, height: n.height }))
  graph.edges.forEach(e => layout.setEdge(e.from.node, e.to.node))
  dagre.layout(layout)
  const nodes = graph.nodes.map(n => {
    const { x, y } = layout.node(n.id)
    return { ...n, x, y }
  })
  const edges = graph.edges.map(e => {
    const source = layout.node(e.from.node)
    const target = layout.node(e.to.node)
    let start: Side = 'bottom'
    let end: Side = 'top'
    if (direction === 'LR') {
      start = 'right'
      end = 'left'
      if (source.x > target.x) {
        start = source.y < target.y ? 'top' : 'bottom'
        end = start
      }
    } else if (source.y > target.y) {
      start = source.x < target.x ? 'left' : 'right'
      end = start
    }
    return { ...e, from: { ...e.from, side: start }, to: { ...e.to, side: end } }
  })
  return { nodes, edges }
}
