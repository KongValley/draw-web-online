import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointer, type DragEvent } from 'react'
import { CircleHelp, Map as MapIcon, X } from 'lucide-react'
import { Artwork, Handles, edgeTextLayout, withTextSize } from './Drawing'
import { arcBend, arcGeometry } from './arc'
import { ContextTools, IconButton, Toolbar, ZoomBar, type Popup, type Tool } from './Controls'
import {
  anchor, arrange, bounds, center, clamp, contains, destination, diagramBounds, distance, endpointPoint, facing, fit, origin, route, screen, world,
  pasteOffset, sameConnection, selectedDiagram,
} from './geometry'
import {
  colors, copyDiagram, library, makeEdge, makeNode, none, selectAll, translate,
  type Diagram, type Endpoint, type FlowEdge, type FlowNode, type NodeType, type Point, type Port, type Selection, type Side, type Size, type View,
} from './model'

type Connection = { node: string; side?: Side }
type Gesture =
  | { type: 'pan'; initial: View }
  | { type: 'move'; selection: Selection }
  | { type: 'connect'; from: Connection; endpoint?: 'from' | 'to' }
  | { type: 'arc'; source?: FlowNode; side?: Side }
  | { type: 'endpoint'; edge: FlowEdge; end: 'from' | 'to' }
  | { type: 'bend'; edge: FlowEdge }
  | { type: 'resize'; node: FlowNode; corner: Point }
  | { type: 'box'; existing: Selection }
  | { type: 'draw'; node: FlowNode }

type Drag = Gesture & { start: Point; pointer: number }
type Edit = { id: string; value: string; isNode: boolean }
type Props = Popup & {
  graph: Diagram; change: (diagram: Diagram) => void; tool: Tool; setTool: (tool: Tool) => void
  canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void; help: () => void
  notify: (message: string) => void; save: () => void; clipboard: React.RefObject<Diagram | null>
  addRef: React.RefObject<((type: NodeType) => void) | null>; modal: boolean
}
function offset(e: { clientX: number; clientY: number }, element: Element): Point {
  const rect = element.getBoundingClientRect()
  return { x: e.clientX - rect.left, y: e.clientY - rect.top }
}
function snap(nodes: FlowNode[], selected: string[], delta: Point, zoom: number) {
  const result = { ...delta }
  const guides: Partial<Point> = {}
  const active = nodes.find(n => n.id === selected[0])!
  for (const axis of ['x', 'y'] as const) {
    let threshold = 5 / zoom
    for (const other of nodes) {
      if (selected.includes(other.id)) continue
      const gap = other[axis] - (active[axis] + delta[axis])
      if (Math.abs(gap) < threshold) {
        result[axis] = other[axis] - active[axis]
        threshold = Math.abs(gap)
        guides[axis] = other[axis]
      }
    }
  }
  return { result, guides }
}
function moveSelection(graph: Diagram, selection: Selection, delta: Point): Diagram {
  const shift = (end: Endpoint) => 'node' in end ? end : translate(end, delta)
  return {
    nodes: graph.nodes.map(n => selection.nodes.includes(n.id) ? { ...n, ...translate(n, delta) } : n),
    edges: graph.edges.map(e => selection.edges.includes(e.id) ? { ...e, from: shift(e.from), to: shift(e.to) } : e),
  }
}
function boxEdges(surface: SVGSVGElement, start: Point, end: Point) {
  const rect = surface.createSVGRect()
  rect.x = Math.min(start.x, end.x)
  rect.y = Math.min(start.y, end.y)
  rect.width = Math.max(1, Math.abs(end.x - start.x))
  rect.height = Math.max(1, Math.abs(end.y - start.y))
  const ids = new Set<string>()
  if (typeof surface.getIntersectionList !== 'function') {
    const canvas = surface.getBoundingClientRect()
    for (const edge of surface.querySelectorAll<SVGGElement>('[data-edge]')) {
      const box = edge.getBoundingClientRect()
      if (box.left <= canvas.left + rect.right && box.right >= canvas.left + rect.left &&
          box.top <= canvas.top + rect.bottom && box.bottom >= canvas.top + rect.top) ids.add(edge.dataset.edge!)
    }
    return ids
  }
  for (const item of surface.getIntersectionList(rect, null)) {
    const id = item.closest('[data-edge]')?.getAttribute('data-edge')
    if (id) ids.add(id)
  }
  return ids
}
function replaceEdge(graph: Diagram, edge: FlowEdge): Diagram {
  return { ...graph, edges: graph.edges.map(e => e.id === edge.id ? edge : e) }
}
function resize(node: FlowNode, corner: Point, delta: Point) {
  const width = Math.max(54, node.width + delta.x * corner.x)
  const height = Math.max(34, node.height + delta.y * corner.y)
  const changed = withTextSize({ ...node, width, height })
  changed.x += (changed.width - node.width) / 2 * corner.x
  changed.y += (changed.height - node.height) / 2 * corner.y
  return changed
}

function MiniMap({ graph, view, size, navigate }: { graph: Diagram; view: View; size: Size; navigate: (p: Point) => void }) {
  const [hidden, setHidden] = useState(false)
  if (hidden) return <IconButton label="显示缩略图" icon={MapIcon} action={() => setHidden(false)} className="mini-trigger float" />
  const viewport = { ...world(origin, view), width: size.width / view.zoom, height: size.height / view.zoom }
  const nodes = new Map(graph.nodes.map(n => [n.id, n]))
  const area = diagramBounds(graph, 48)
  const x = Math.min(area.x, viewport.x)
  const y = Math.min(area.y, viewport.y)
  const w = Math.max(area.x + area.width, viewport.x + viewport.width) - x
  const h = Math.max(area.y + area.height, viewport.y + viewport.height) - y
  const scale = Math.min(148 / w, 90 / h)
  const map = { x: 82 - (x + w / 2) * scale, y: 53 - (y + h / 2) * scale, zoom: scale }
  function go(e: ReactPointer<SVGSVGElement>) {
    navigate(world(offset(e, e.currentTarget), map))
  }
  return <div className="minimap float">
    <svg width="164" height="106" onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); go(e) }}
      onPointerMove={e => { if (e.buttons) go(e) }} aria-label="缩略图">
      <rect x={viewport.x * scale + map.x} y={viewport.y * scale + map.y} rx={4} width={viewport.width * scale} height={viewport.height * scale}
        fill="#f3f7ff" stroke="#b4c9fb" />
      <g transform={'translate(' + map.x + ' ' + map.y + ') scale(' + scale + ')'} fill="none">
        {graph.edges.map(edge => <path key={edge.id} stroke={colors[edge.color].border} vectorEffect="non-scaling-stroke"
          d={route(edge, endpointPoint(edge.from, nodes), endpointPoint(edge.to, nodes)).path} />)}
      </g>
      {graph.nodes.map(n => <rect key={n.id} x={map.x + (n.x - n.width / 2) * scale} y={map.y + (n.y - n.height / 2) * scale}
        width={n.width * scale} height={n.height * scale} rx={2} fill={colors[n.color].border} opacity={0.85} />)}
    </svg>
    <IconButton label="隐藏缩略图" icon={X} action={() => setHidden(true)} />
  </div>
}

export function Canvas(props: Props) {
  const { graph, change, tool, setTool, notify, menu, toggle, clipboard } = props
  const wrapper = useRef<HTMLDivElement>(null)
  const surface = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  const [view, setView] = useState<View>({ ...origin, zoom: 1 })
  const [grid, setGrid] = useState(true)
  const [selection, select] = useState<Selection>(none)
  const [edit, setEdit] = useState<Edit>()
  const [hover, setHover] = useState<string>()
  const [drag, setDrag] = useState<Drag>()
  const [preview, setPreview] = useState<Diagram>()
  const [cursor, setCursor] = useState<Point>(origin)
  const [guides, setGuides] = useState<Partial<Point>>({})
  const [pending, setPending] = useState<Connection>()
  const [space, setSpace] = useState(false)
  const touchPoints = useRef(new Map<number, Point>())
  const pinch = useRef<{ center: Point; distance: number; zoom: number } | null>(null)
  const latestGraph = useRef(graph)
  const fitOnResize = useRef(true)
  const refitHistory = useRef(false)
  const textBox = useRef<HTMLTextAreaElement>(null)
  const activeEdit = useRef<Edit | undefined>(undefined)
  const displayed = preview ?? graph
  const selectedNodes = displayed.nodes.filter(n => selection.nodes.includes(n.id))
  const selectedEdges = displayed.edges.filter(e => selection.edges.includes(e.id))
  const count = selectedNodes.length + selectedEdges.length
  const selectedEdge = count === 1 ? selectedEdges[0] : undefined
  const movable = selectedNodes.length > 0 || selectedEdges.some(e => !('node' in e.from) && !('node' in e.to))
  const pan = space || tool === 'hand'
  const zoom = view.zoom
  const first = selectedNodes[0]
  const nodes = new Map(displayed.nodes.map(n => [n.id, n]))
  const edgeSource = selectedEdge && endpointPoint(selectedEdge.from, nodes)
  const edgeTarget = selectedEdge && endpointPoint(selectedEdge.to, nodes)
  const edgePosition = selectedEdge && edgeSource && edgeTarget ? route(selectedEdge, edgeSource, edgeTarget).label : undefined

  useLayoutEffect(() => {
    let previous: Size = { width: 0, height: 0 }
    function resizeCanvas({ width, height }: Size) {
      if (!width || !height || (width === previous.width && height === previous.height)) return
      const next = { width, height }
      const old = previous
      previous = next
      setSize(next)
      setView(current => fitOnResize.current ? fit(next, latestGraph.current) : {
        ...current, x: current.x + (width - old.width) / 2, y: current.y + (height - old.height) / 2,
      })
    }
    resizeCanvas(wrapper.current!.getBoundingClientRect())
    const observer = new ResizeObserver(([entry]) => resizeCanvas(entry.contentRect))
    observer.observe(wrapper.current!)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    latestGraph.current = graph
    if (refitHistory.current) {
      refitHistory.current = false
      setView(fit(size, graph))
    }
  }, [graph, size])
  useEffect(() => {
    setPending(undefined)
    if (tool !== 'select') select(none)
  }, [tool])
  useEffect(() => {
    if (props.modal) { select(none); setPending(undefined) }
  }, [props.modal])
  useLayoutEffect(() => {
    if (edit) { textBox.current?.focus(); textBox.current?.select() }
  }, [edit?.id])

  function cancelDrag() {
    setDrag(undefined)
    setGuides({})
    setPreview(undefined)
  }
  function reset() {
    cancelDrag()
    select(none)
    setHover(undefined)
    setPending(undefined)
    setTool('select')
  }
  function history(undo: boolean) {
    if (undo ? !props.canUndo : !props.canRedo) return
    reset()
    refitHistory.current = fitOnResize.current
    if (undo) props.undo()
    else props.redo()
  }
  function zoomAt(factor: number, p: Point = center(size)) {
    fitOnResize.current = false
    setView(old => {
      const point = world(p, old)
      const next = clamp(factor, 0.05, 4)
      return { zoom: next, x: p.x - point.x * next, y: p.y - point.y * next }
    })
    toggle(null)
  }
  function fitAll(diagram = graph) {
    fitOnResize.current = true
    setView(fit(size, diagram))
    toggle(null)
  }
  function layout(direction: 'LR' | 'TB') {
    const arranged = arrange(graph, direction)
    change(arranged)
    reset()
    fitAll(arranged)
  }
  useEffect(() => {
    const element = surface.current!
    function wheel(e: WheelEvent) {
      e.preventDefault()
      if (drag) return
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        fitOnResize.current = false
        setView(v => ({ ...v, x: v.x - (e.deltaX || e.deltaY) }))
      } else {
        const amount = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY
        zoomAt(zoom * Math.exp(-clamp(amount, -200, 200) * (e.ctrlKey ? 0.01 : 0.0018)), offset(e, element))
      }
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  })

  function updateNode(patch: Partial<FlowNode>) {
    change({ ...graph, nodes: graph.nodes.map(n => selection.nodes.includes(n.id) ? withTextSize({ ...n, ...patch }) : n) })
  }
  function duplicateConnection(edge: FlowEdge) {
    if (!graph.edges.some(other => edge.id !== other.id && sameConnection(edge, other))) return false
    notify('这条连线已存在')
    return true
  }
  function updateEdge(patch: Partial<FlowEdge>) {
    if (!selectedEdge) return
    const next = { ...selectedEdge, ...patch }
    if ((patch.route || patch.from || patch.to || patch.bend !== undefined) && duplicateConnection(next)) return
    change(replaceEdge(graph, next))
  }
  function paint(color: FlowNode['color']) {
    change({
      nodes: graph.nodes.map(n => selection.nodes.includes(n.id) ? { ...n, color } : n),
      edges: graph.edges.map(e => selection.edges.includes(e.id) ? { ...e, color } : e),
    })
  }
  function align(axis: 'x' | 'y') {
    const box = bounds(selectedNodes)
    updateNode({ [axis]: box[axis] + (axis === 'x' ? box.width : box.height) / 2 })
  }
  function remove() {
    if (!count) return
    const ids = new Set(selection.nodes)
    change({ nodes: graph.nodes.filter(n => !ids.has(n.id)), edges: graph.edges.filter(e =>
      !selection.edges.includes(e.id) && !('node' in e.from && ids.has(e.from.node)) && !('node' in e.to && ids.has(e.to.node))) })
    reset()
  }
  function paste(source = selectedDiagram(graph, selection)) {
    if (!source.nodes.length && !source.edges.length) return
    const added = copyDiagram(source, pasteOffset(graph, source))
    const next = { nodes: [...graph.nodes, ...added.nodes], edges: [...graph.edges, ...added.edges] }
    change(next)
    setTool('select')
    select(selectAll(added))
    const box = diagramBounds(added)
    const topLeft = screen(box, view)
    if (topLeft.x > size.width || topLeft.y > size.height || topLeft.x + box.width * zoom < 0 || topLeft.y + box.height * zoom < 0) fitAll(next)
  }
  function beginEdit(item: FlowNode | FlowEdge) {
    const isNode = 'width' in item
    select(isNode ? { nodes: [item.id], edges: [] } : { nodes: [], edges: [item.id] })
    const next = { id: item.id, value: item.label, isNode }
    activeEdit.current = next
    setEdit(next)
  }
  function finishEdit(save = true) {
    const editing = activeEdit.current
    if (!editing) return
    activeEdit.current = undefined
    setEdit(undefined)
    if (!save) return
    const label = editing.value.trim()
    if (editing.isNode && graph.nodes.some(n => n.id === editing.id && n.label !== label)) {
      change({ ...graph, nodes: graph.nodes.map(n => n.id === editing.id ? withTextSize({ ...n, label }) : n) })
    } else if (!editing.isNode && graph.edges.some(e => e.id === editing.id && e.label !== label)) {
      change({ ...graph, edges: graph.edges.map(e => e.id === editing.id ? { ...e, label } : e) })
    }
  }
  function add(node: FlowNode) {
    setPending(undefined)
    surface.current?.focus({ preventScroll: true })
    change({ nodes: [...graph.nodes, node], edges: graph.edges })
    setTool('select')
    select({ nodes: [node.id], edges: [] })
    if (node.type === 'text' || node.type === 'note') beginEdit(node)
  }
  props.addRef.current = (type: NodeType) => {
    const p = world(center(size), view)
    const node = makeNode(type, p.x, p.y)
    const step = 30
    const spaceX = (size.width / 2 - 16) / zoom - node.width / 2
    const spaceY = (size.height / 2 - 85) / zoom - node.height / 2
    let best = Infinity
    for (let i = -24; i <= 24; i++) {
      for (let j = 24; j >= -24; j--) {
        const score = i * i + j * j
        if (score >= best || Math.abs(i * step) > spaceX || Math.abs(j * step) > spaceY) continue
        const x = p.x + i * step
        const y = p.y + j * step
        if (graph.nodes.some(n => Math.abs(n.x - x) <= (n.width + node.width) / 2 + 16 && Math.abs(n.y - y) <= (n.height + node.height) / 2 + 16)) continue
        best = score
        node.x = x
        node.y = y
      }
    }
    add(node)
  }
  function drop(e: DragEvent) {
    e.preventDefault()
    const type = e.dataTransfer.getData('application/x-flowkit') as NodeType
    if (!Object.hasOwn(library, type)) return
    const p = world(offset(e, surface.current!), view)
    add(makeNode(type, p.x, p.y))
  }
  function connect(start: Connection, target: FlowNode, p: Point, side?: Side, endpoint?: 'from' | 'to') {
    setPending(undefined)
    const source = graph.nodes.find(n => n.id === start.node)
    if (!source || source.id === target.id) return
    const fixed: Port = { node: source.id, side: start.side ?? facing(source, target) }
    const dropped: Port = { node: target.id, side: side ?? destination(target, p, source) }
    const [from, to] = endpoint === 'from' ? [dropped, fixed] : [fixed, dropped]
    if (endpoint) return updateEdge({ from, to })
    addEdge(makeEdge(from, to))
  }
  function addEdge(edge: FlowEdge) {
    if (duplicateConnection(edge)) return
    change({ ...graph, edges: [...graph.edges, edge] })
    setTool('select')
    select({ nodes: [], edges: [edge.id] })
  }
  function nodeAt(p: Point, exclude?: string) {
    return graph.nodes.findLast(n => n.id !== exclude && contains(n, p, 11 / zoom))
  }
  function arcEnds(gesture: Extract<Drag, { type: 'arc' }>, p: Point) {
    const { source, side } = gesture
    if (source && contains(source, p)) return
    const start = world(gesture.start, view)
    const target = nodeAt(p, source?.id)
    const from = source ? { node: source.id, side: side ?? destination(source, start, target ?? p) } : start
    const to = target ? { node: target.id, side: destination(target, p, source ?? start) } : p
    return { from, to }
  }
  function reposition(gesture: Extract<Drag, { type: 'endpoint' }>, p: Point) {
    const { edge, end } = gesture
    const fixed = end === 'from' ? edge.to : edge.from
    if ('node' in fixed && contains(nodes.get(fixed.node)!, p)) return
    const target = nodeAt(p, 'node' in fixed ? fixed.node : undefined)
    if (target && !('node' in fixed) && contains(target, fixed)) return
    const point = target ? { node: target.id, side: destination(target, p, endpointPoint(fixed, nodes)) } : p
    return { ...edge, [end]: point }
  }
  function pointerDown(e: ReactPointer<SVGSVGElement>) {
    if (e.button !== 0 && e.button !== 1) return
    const point = offset(e, e.currentTarget)
    const p = world(point, view)
    if (e.pointerType === 'touch') {
      touchPoints.current.set(e.pointerId, point)
      if (touchPoints.current.size >= 2) {
        e.currentTarget.setPointerCapture(e.pointerId)
        const [a, b] = touchPoints.current.values()
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
        pinch.current = { center: world(mid, view), distance: distance(a, b) || 1, zoom }
        cancelDrag()
        return
      }
    }
    if (drag) return
    if (edit) return finishEdit()
    e.preventDefault()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    toggle(null)
    const target = e.target as Element
    const nodeId = target.closest('[data-node]')?.getAttribute('data-node')
    const edgeId = target.closest('[data-edge]')?.getAttribute('data-edge')
    const node = graph.nodes.find(n => n.id === nodeId)
    const edge = graph.edges.find(line => line.id === edgeId)
    const side = target.closest('[data-port]')?.getAttribute('data-port') as Side | undefined
    const endpoint = target.closest('[data-endpoint]')?.getAttribute('data-endpoint')
    const resizeHandle = target.closest('[data-resize]')?.getAttribute('data-resize')
    const start = (gesture: Gesture) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      setCursor(p)
      setDrag({ ...gesture, start: point, pointer: e.pointerId })
    }
    if (pan || e.button === 1) return start({ type: 'pan', initial: view })
    if (tool === 'arc') return start({ type: 'arc', source: node, side })
    if (selectedEdge && target.closest('[data-bend]')) return start({ type: 'bend', edge: selectedEdge })
    if (selectedEdge && (endpoint === 'from' || endpoint === 'to')) {
      if (selectedEdge.route === 'arc' || !('node' in selectedEdge.from) || !('node' in selectedEdge.to)) {
        return start({ type: 'endpoint', edge: selectedEdge, end: endpoint })
      }
      const fixed = endpoint === 'from' ? selectedEdge.to : selectedEdge.from
      return start({ type: 'connect', from: fixed, endpoint })
    }
    if (pending) {
      if (node) connect(pending, node, p, side)
      else setPending(undefined)
      return
    }
    if (node && (side || tool === 'connect')) {
      select(none)
      return start({ type: 'connect', from: { node: node.id, side } })
    }
    if (tool === 'connect') {
      notify('从一个节点拖到另一个节点即可连线')
      return
    }
    if (tool !== 'select') return start({ type: 'draw', node: makeNode(tool, p.x, p.y) })
    if (node && resizeHandle) {
      const [x, y] = resizeHandle.split(',').map(Number)
      return start({ type: 'resize', node, corner: { x, y } })
    }
    const multi = e.shiftKey || e.ctrlKey || e.metaKey
    if (node || edge) {
      const key = node ? 'nodes' : 'edges'
      const id = node?.id ?? edge!.id
      const already = selection[key].includes(id)
      if (multi && already) {
        select({ ...selection, [key]: selection[key].filter(item => item !== id) })
        return
      }
      const base = multi ? selection : none
      const next = already ? selection : { ...base, [key]: [...base[key], id] }
      select(next)
      if (node || (edge && !('node' in edge.from) && !('node' in edge.to)) || (already && movable)) {
        start({ type: 'move', selection: next })
      }
      return
    }
    if (!multi) select(none)
    start({ type: 'box', existing: multi ? selection : none })
  }
  function pointerMove(e: ReactPointer<SVGSVGElement>) {
    const point = offset(e, e.currentTarget)
    if (touchPoints.current.has(e.pointerId)) touchPoints.current.set(e.pointerId, point)
    if (pinch.current && touchPoints.current.size >= 2) {
      const [a, b] = touchPoints.current.values()
      const start = pinch.current
      const next = clamp(start.zoom * distance(a, b) / start.distance, 0.05, 4)
      fitOnResize.current = false
      setView({ zoom: next, x: (a.x + b.x) / 2 - start.center.x * next, y: (a.y + b.y) / 2 - start.center.y * next })
      return
    }
    const p = world(point, view)
    if (!drag) {
      if (pending) setCursor(p)
      const id = (e.target as Element).closest('[data-node]')?.getAttribute('data-node') ?? undefined
      setHover(id)
      return
    }
    if (drag.pointer !== e.pointerId) return
    setCursor(p)
    if (distance(point, drag.start) < 3 && !preview) return
    const start = world(drag.start, view)
    const delta = { x: p.x - start.x, y: p.y - start.y }
    switch (drag.type) {
      case 'arc':
        setHover(nodeAt(p, drag.source?.id)?.id)
        break
      case 'endpoint': {
        const edge = reposition(drag, p)
        setPreview(edge && replaceEdge(graph, edge))
        break
      }
      case 'bend': {
        const a = endpointPoint(drag.edge.from, nodes)
        const b = endpointPoint(drag.edge.to, nodes)
        const mid = route(drag.edge, a, b).label
        setPreview(replaceEdge(graph, { ...drag.edge, bend: arcBend(a, b, translate(mid, delta)) }))
        break
      }
      case 'pan':
        fitOnResize.current = false
        setView({ zoom, x: drag.initial.x + point.x - drag.start.x, y: drag.initial.y + point.y - drag.start.y })
        break
      case 'move': {
        const ids = drag.selection.nodes
        const moved = e.altKey || !ids.length ? { result: delta, guides: {} } : snap(graph.nodes, ids, delta, zoom)
        setPreview(moveSelection(graph, drag.selection, moved.result))
        setGuides(moved.guides)
        break
      }
      case 'resize': {
        const resized = resize(drag.node, drag.corner, delta)
        setPreview({ ...graph, nodes: graph.nodes.map(n => n.id === resized.id ? resized : n) })
        break
      }
      case 'draw': {
        const node = withTextSize({ ...drag.node, x: (p.x + start.x) / 2, y: (p.y + start.y) / 2,
          width: Math.max(60, Math.abs(delta.x)), height: Math.max(36, Math.abs(delta.y)) })
        setPreview({ ...graph, nodes: [...graph.nodes, node] })
        break
      }
      case 'box': {
        const inside = graph.nodes.filter(n => Math.abs(n.x - (p.x + start.x) / 2) * 2 <= n.width + Math.abs(delta.x)
          && Math.abs(n.y - (p.y + start.y) / 2) * 2 <= n.height + Math.abs(delta.y))
        const lines = boxEdges(e.currentTarget, drag.start, point)
        select({
          nodes: Array.from(new Set([...drag.existing.nodes, ...inside.map(n => n.id)])),
          edges: Array.from(new Set([...drag.existing.edges, ...lines])),
        })
        break
      }
      case 'connect': setHover(nodeAt(p, drag.from.node)?.id); break
    }
  }
  function pointerEnd(e: ReactPointer<SVGSVGElement>) {
    touchPoints.current.delete(e.pointerId)
    if (touchPoints.current.size < 2) pinch.current = null
    if (!drag || e.pointerId !== drag.pointer) return
    cancelDrag()
    if (e.type === 'pointercancel') return
    const point = offset(e, e.currentTarget)
    const p = world(point, view)
    if (drag.type === 'arc') {
      if (distance(point, drag.start) < 5) return
      const ends = arcEnds(drag, p)
      if (!ends) return
      const { from, to } = ends
      if (distance(endpointPoint(from, nodes), endpointPoint(to, nodes)) * zoom >= 5) addEdge(makeEdge(from, to, '', 'arc'))
    } else if (drag.type === 'endpoint') {
      const edge = reposition(drag, p)
      if (edge && distance(point, drag.start) >= 3 && distance(endpointPoint(edge.from, nodes), endpointPoint(edge.to, nodes)) * zoom >= 5) {
        updateEdge(edge)
      }
    } else if (drag.type === 'bend') {
      if (preview && selectedEdge) updateEdge({ bend: selectedEdge.bend })
    } else if (drag.type === 'draw') add(preview?.nodes.at(-1) ?? drag.node)
    else if (drag.type === 'connect') {
      const target = nodeAt(p, drag.from.node)
      if (drag.endpoint) {
        if (target && distance(point, drag.start) >= 3) connect(drag.from, target, p, undefined, drag.endpoint)
        return
      }
      if (target) connect(drag.from, target, p)
      else if (distance(point, drag.start) < 5) setPending(drag.from)
      else notify('请在目标节点上松开鼠标')
    } else if (preview) change(preview)
  }

  useEffect(() => {
    function keyDown(e: KeyboardEvent) {
      if (props.modal || e.isComposing || (e.target as Element)?.closest('input, textarea, select, [contenteditable]')) return
      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      if (key === 'escape') { reset(); toggle(null); return }
      if (drag || e.altKey) return
      if (mod) {
        if (!['a', 'c', 'x', 'v', 'd', 'z', 'y', 's', '=', '+', '-', '0'].includes(key)) return
        e.preventDefault()
        if (key === 'z') history(!e.shiftKey)
        if (key === 'y') history(false)
        if (key === 's') props.save()
        if (key === 'a') { setTool('select'); select(selectAll(graph)) }
        if ((key === 'c' || key === 'x') && count) {
          clipboard.current = selectedDiagram(graph, selection)
          if (key === 'x') remove()
        }
        if (key === 'v' && clipboard.current) paste(clipboard.current)
        if (key === 'd') paste()
        if (!['=', '+', '-', '0'].includes(key)) return
      }
      if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible'))) {
        e.preventDefault()
        setSpace(true)
      }
      if (key === 'delete' || key === 'backspace') { e.preventDefault(); remove() }
      if (key === 'enter' && (first || selectedEdge) && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault(); beginEdit(first ?? selectedEdge!)
      }
      if (movable && key.startsWith('arrow')) {
        e.preventDefault()
        const step = e.shiftKey ? 10 : 1
        const x = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0
        const y = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0
        change(moveSelection(graph, selection, { x, y }))
      }
      const keys: Record<string, Tool> = { v: 'select', h: 'hand', l: 'connect', a: 'arc', r: 'rect', t: 'text', n: 'note' }
      if (keys[key]) setTool(keys[key])
      if (key === 'f') fitAll()
      if (key === '0') zoomAt(1)
      if (key === '+' || key === '=') zoomAt(zoom * 1.2)
      if (key === '-') zoomAt(zoom / 1.2)
      if (key === '?') props.help()
      if (key === '/') { e.preventDefault(); document.getElementById('shape-search')?.focus() }
    }
    function keyUp(e: KeyboardEvent) { if (e.code === 'Space') setSpace(false) }
    function loseFocus() { setSpace(false); cancelDrag(); touchPoints.current.clear(); pinch.current = null }
    window.addEventListener('keydown', keyDown)
    window.addEventListener('keyup', keyUp)
    window.addEventListener('blur', loseFocus)
    return () => {
      window.removeEventListener('keydown', keyDown)
      window.removeEventListener('keyup', keyUp)
      window.removeEventListener('blur', loseFocus)
    }
  })

  const startPort = drag?.type === 'connect' ? drag.from : pending
  const startNode = graph.nodes.find(n => n.id === startPort?.node)
  const target = startNode && nodeAt(cursor, startNode.id)
  const wire = startNode && startPort ? anchor(startNode, startPort.side ?? facing(startNode, target ?? cursor)) : undefined
  const wireTip = target && startNode ? anchor(target, destination(target, cursor, startNode)) : cursor
  const arc = drag?.type === 'arc' && arcEnds(drag, cursor)
  const arcPath = arc && arcGeometry(endpointPoint(arc.from, nodes), endpointPoint(arc.to, nodes)).path
  const blank = !graph.nodes.length && !graph.edges.length
  const arcLabelHeight = selectedEdge?.route === 'arc' && selectedEdge.label ? edgeTextLayout(selectedEdge.label).height : 0
  const bendOffset = arcLabelHeight ? arcLabelHeight / 2 + 10 / zoom : 0
  const box = count > 1 && selectedEdges.length ? diagramBounds(selectedDiagram(displayed, selection)) : bounds(selectedNodes)
  const above = screen(edgePosition ?? { x: box.x + box.width / 2, y: box.y }, view)
  const below = screen(edgePosition ?? { x: box.x + box.width / 2, y: box.y + box.height }, view)
  if (selectedEdge?.route === 'arc' && edgeSource && edgeTarget) {
    const { extrema } = arcGeometry(edgeSource, edgeTarget, selectedEdge.bend)
    above.y = Math.min(above.y - arcLabelHeight * zoom / 2, ...extrema.map(p => screen(p, view).y))
    below.y = Math.max(below.y + bendOffset * zoom, ...extrema.map(p => screen(p, view).y))
  }
  const toolsWidth = Math.min(size.width - 12, selectedEdge ? 392 : selection.nodes.length > 1 ? 336 : 278)
  const toolPoint = {
    x: clamp(above.x, toolsWidth / 2 + 6, size.width - toolsWidth / 2 - 6),
    y: clamp(above.y > 150 ? above.y - 68 : below.y + 20, 75, size.height - 54),
  }
  const editCenter = screen(edgePosition ?? first ?? origin, view)
  const textWidth = Math.min(size.width - 24, Math.max(150, (first?.width ?? 185) * zoom))
  const fontSize = clamp((first?.fontSize ?? 14) * zoom, 14, 48)
  const step = zoom < 0.45 ? 80 * zoom : zoom < 0.7 ? 40 * zoom : 20 * zoom
  const cursorClass = pan ? (drag ? 'grabbing' : 'grab') : tool === 'select' && !startPort ? 'pointer-mode' : 'drawing-mode'
  return <main className="canvas" ref={wrapper}>
    <svg className={'surface ' + cursorClass} ref={surface} tabIndex={-1} aria-label="流程图画布" role="application"
      style={grid ? { backgroundSize: step + 'px ' + step + 'px', backgroundPosition: (view.x % step) + 'px ' + (view.y % step) + 'px' } : { backgroundImage: 'none' }}
      onDragOver={e => { if (e.dataTransfer.types.includes('application/x-flowkit')) e.preventDefault() }} onDrop={drop}
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerEnd} onPointerCancel={pointerEnd}
      onPointerLeave={() => { if (!drag) setHover(undefined) }}
      onDoubleClick={e => {
        if (tool !== 'select' || space || pending || edit) return
        const p = world(offset(e, e.currentTarget), view)
        const node = selectedNodes.find(n => contains(n, p))
        if (node) beginEdit(node)
        else if (selectedEdge) beginEdit(selectedEdge)
      }}>
      <g transform={'translate(' + view.x + ' ' + view.y + ') scale(' + zoom + ')'}>
        <g data-artwork><Artwork graph={displayed} selection={selection} editing={edit?.id} /></g>
        {guides.x !== undefined && <path className="guide" d={'M' + guides.x + ' ' + (-view.y / zoom) + 'v' + size.height / zoom} />}
        {guides.y !== undefined && <path className="guide" d={'M' + (-view.x / zoom) + ' ' + guides.y + 'h' + size.width / zoom} />}
        {wire && <path className="wire" d={'M' + wire.x + ' ' + wire.y + ' L' + wireTip.x + ' ' + wireTip.y} />}
        {arcPath && <path className="wire" d={arcPath} />}
        {!pan && !edit && (tool === 'select' || tool === 'connect' || tool === 'arc') && displayed.nodes.map(n => {
          const selected = selection.nodes.includes(n.id)
          if (!selected && n.id !== hover && n.id !== startNode?.id && tool !== 'connect') return null
          return <Handles key={n.id} node={n} selected={selected} zoom={zoom} connecting={!!wire || !!arc} />
        })}
        {selectedEdge?.route === 'arc' && edgePosition && !pan && !edit && !wire &&
          <g data-bend="" transform={'translate(' + edgePosition.x + ' ' + (edgePosition.y + bendOffset) + ') scale(' + 1 / zoom + ')'}
            style={{ cursor: 'grab' }}>
            <title>拖动调整弧度</title>
            <circle r={10} fill="transparent" />
            <path d="M0 -6L6 0L0 6L-6 0Z" fill="#3463f4" stroke="white" strokeWidth={1.5} />
          </g>}
        {selectedEdge && edgeSource && edgeTarget && !wire && !pan && !edit && (['from', 'to'] as const).map(endpoint => {
          const point = endpoint === 'from' ? edgeSource : edgeTarget
          return <g key={endpoint} data-endpoint={endpoint} className="port" fill="white" stroke="#3463f4"
            transform={'translate(' + point.x + ' ' + point.y + ') scale(' + 1 / Math.max(zoom, 0.5) + ')'}>
            <title>拖动更换连接点</title>
            <circle r={9} fill="transparent" stroke="none" />
            <circle r={4.7} strokeWidth={1.7} />
          </g>
        })}
      </g>
      {drag?.type === 'box' && <rect x={Math.min(drag.start.x, screen(cursor, view).x)} y={Math.min(drag.start.y, screen(cursor, view).y)}
        width={Math.abs(screen(cursor, view).x - drag.start.x)} height={Math.abs(screen(cursor, view).y - drag.start.y)}
        fill="#3266ff15" stroke="#3266ff" strokeWidth={1} />}
    </svg>
    {edit && <textarea className="text-editor" aria-label="编辑文字" ref={textBox} value={edit.value} rows={Math.min(6, Math.max(1, Math.ceil(edit.value.length * fontSize / (textWidth - 20)), edit.value.split('\n').length))}
      style={{ left: clamp(editCenter.x, textWidth / 2 + 8, size.width - textWidth / 2 - 8), top: clamp(editCenter.y, 54, size.height - 54), width: textWidth, fontSize }}
      onChange={e => { const next = { ...edit, value: e.target.value }; activeEdit.current = next; setEdit(next) }}
      onBlur={() => finishEdit()} onKeyDown={e => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') { e.stopPropagation(); finishEdit(false) }
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finishEdit() }
      }} />}
    <Toolbar {...props} setTool={next => { setPending(undefined); setTool(next) }} hasNodes={graph.nodes.length > 0}
      undo={() => history(true)} redo={() => history(false)} layout={layout} />
    {!drag && !edit && !pending && !pan && count > 0 && <ContextTools key={[...selection.nodes, ...selection.edges].join('-')}
      position={toolPoint} node={first} edge={selectedEdge} multiple={count > 1} canAlign={selectedNodes.length > 1}
      color={first?.color ?? selectedEdges[0].color} paint={paint}
      edit={() => beginEdit(first ?? selectedEdge!)} updateNode={updateNode} updateEdge={updateEdge}
      duplicate={() => paste()} remove={remove} align={align} />}
    <ZoomBar zoom={zoom} zoomTo={zoomAt} fitAll={() => fitAll()} menu={menu} toggle={toggle} grid={grid} toggleGrid={() => setGrid(!grid)} />
    {!blank && <MiniMap size={size} view={view} graph={displayed} navigate={p => {
      fitOnResize.current = false
      setView({ zoom, x: size.width / 2 - p.x * zoom, y: size.height / 2 - p.y * zoom })
    }} />}
    <IconButton icon={CircleHelp} className="canvas-help float" label="快捷键与帮助" action={props.help} />
    {pending && <div className="hint">点击目标节点完成连线 · Esc 取消</div>}
    {tool === 'arc' && !pan && <div className="hint">拖动绘制弧线，松开后拖动菱形调整弧度</div>}
    {blank && tool === 'select' && !preview && <div className="empty-canvas">从图形库拖入节点，或选择上方工具开始绘制</div>}
  </main>
}
