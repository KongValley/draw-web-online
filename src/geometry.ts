import dagre from '@dagrejs/dagre'
import { arcGeometry, defaultBend } from './arc'
import type { Diagram, Endpoint, FlowEdge, FlowNode, Point, Selection, Side, Size, View } from './model'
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
export function facing(n: Point, target: Point): Side {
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
export function bounds(nodes: (Point & Size)[], padding = 0) {
  if (!nodes.length) return { x: 0, y: 0, width: 1, height: 1 }
  const left = Math.min(...nodes.map(n => n.x - n.width / 2)) - padding
  const top = Math.min(...nodes.map(n => n.y - n.height / 2)) - padding
  const width = Math.max(...nodes.map(n => n.x + n.width / 2)) + padding - left
  const height = Math.max(...nodes.map(n => n.y + n.height / 2)) + padding - top
  return { x: left, y: top, width, height }
}
export function endpointPoint(end: Endpoint, nodes: Map<string, FlowNode>): Point {
  return 'node' in end ? anchor(nodes.get(end.node)!, end.side) : end
}

export function selectedDiagram(graph: Diagram, selection: Selection): Diagram {
  const ids = new Set(selection.nodes)
  const lines = new Set(selection.edges)
  const nodes = new Map(graph.nodes.map(n => [n.id, n]))
  // A copied line keeps its position when its attached node is outside the selection.
  function selectedEnd(end: Endpoint) {
    return 'node' in end && !ids.has(end.node) ? endpointPoint(end, nodes) : end
  }
  const edges = graph.edges.filter(e => {
    if (lines.has(e.id)) return true
    if (!('node' in e.from) && !('node' in e.to)) return false
    return (!('node' in e.from) || ids.has(e.from.node)) && (!('node' in e.to) || ids.has(e.to.node))
  }).map(e => ({ ...e, from: selectedEnd(e.from), to: selectedEnd(e.to) }))
  return { nodes: graph.nodes.filter(n => ids.has(n.id)), edges }
}

export function sameConnection(a: FlowEdge, b: FlowEdge) {
  function matches(p: Endpoint, q: Endpoint) {
    if ('node' in p) return 'node' in q && p.node === q.node && p.side === q.side
    return !('node' in q) && distance(p, q) < 1e-6
  }
  const sameDirection = matches(a.from, b.from) && matches(a.to, b.to)
  if (a.route !== 'arc' && b.route !== 'arc') return sameDirection
  const bend = (e: FlowEdge) => e.route === 'arc' ? e.bend ?? defaultBend : 0
  if (sameDirection) return Math.abs(bend(a) - bend(b)) < 1e-6
  return a.route === 'arc' && b.route === 'arc' && matches(a.from, b.to) && matches(a.to, b.from)
    && Math.abs(bend(a) + bend(b)) < 1e-6
}

export function pasteOffset(graph: Diagram, source: Diagram): Point {
  const occupied = new Set<number>()
  function mark(p: Point, other: Point) {
    const step = Math.round((other.x - p.x) / 28)
    if (step > 0 && Math.abs(other.x - p.x - step * 28) < 1e-6 && Math.abs(other.y - p.y - step * 28) < 1e-6) {
      occupied.add(step)
    }
  }
  for (const node of source.nodes) {
    for (const other of graph.nodes) mark(node, other)
  }
  for (const edge of source.edges) {
    if ('node' in edge.from || 'node' in edge.to) continue
    for (const other of graph.edges) {
      if (!('node' in other.from) && !('node' in other.to)) mark(edge.from, other.from)
    }
  }
  let step = 1
  while (occupied.has(step)) step++
  return { x: step * 28, y: step * 28 }
}

export function diagramBounds(graph: Diagram, padding = 0) {
  const nodes = new Map(graph.nodes.map(node => [node.id, node]))
  const points = graph.edges.flatMap(edge => {
    const a = endpointPoint(edge.from, nodes)
    const b = endpointPoint(edge.to, nodes)
    return edge.route === 'arc' ? arcGeometry(a, b, edge.bend).extrema : [a, b]
  })
  return bounds([...graph.nodes, ...points.map(p => ({ ...p, width: 0, height: 0 }))], padding)
}

export function fit(size: Size, graph: Diagram, max = 1): View {
  const box = diagramBounds(graph)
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
export function route(edge: FlowEdge, a: Point, b: Point, inside?: (p: Point) => boolean) {
  if (edge.route === 'arc') return arcGeometry(a, b, edge.bend, inside)
  const s = directions['node' in edge.from ? edge.from.side : facing(a, b)]
  const t = directions['node' in edge.to ? edge.to.side : facing(b, a)]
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
  graph.edges.forEach(e => {
    if ('node' in e.from && 'node' in e.to) layout.setEdge(e.from.node, e.to.node)
  })
  dagre.layout(layout)
  const nodes = graph.nodes.map(n => {
    const { x, y } = layout.node(n.id)
    return { ...n, x, y }
  })
  const edges = graph.edges.map(e => {
    if (!('node' in e.from && 'node' in e.to)) return e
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
