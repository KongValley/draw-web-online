import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointer, type DragEvent } from 'react'
import { CircleHelp, Map as MapIcon, X } from 'lucide-react'
import { Artwork, Handles, withTextSize } from './Drawing'
import { ContextTools, IconButton, Toolbar, ZoomBar, type Popup, type Tool } from './Controls'
import {
  anchor, arrange, bounds, center, clamp, contains, destination, distance, facing, fit, origin, route, screen, world,
} from './geometry'
import {
  colors, copySelection, library, makeEdge, makeNode, none,
  type Diagram, type FlowEdge, type FlowNode, type NodeType, type Point, type Port, type Selection, type Side, type Size, type View,
} from './model'

type Connection = { node: string; side?: Side }
type Gesture =
  | { type: 'pan'; initial: View }
  | { type: 'move'; ids: string[] }
  | { type: 'connect'; from: Connection; endpoint?: 'from' | 'to' }
  | { type: 'resize'; node: FlowNode; corner: Point }
  | { type: 'box'; existing: string[] }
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
function moveNodes(graph: Diagram, ids: string[], delta: Point) {
  return { ...graph, nodes: graph.nodes.map(n => ids.includes(n.id) ? { ...n, x: n.x + delta.x, y: n.y + delta.y } : n) }
}
function resize(node: FlowNode, corner: Point, delta: Point) {
  const width = Math.max(54, node.width + delta.x * corner.x)
  const height = Math.max(34, node.height + delta.y * corner.y)
  const changed = withTextSize({ ...node, width, height })
  changed.x += (changed.width - node.width) / 2 * corner.x
  changed.y += (changed.height - node.height) / 2 * corner.y
  return changed
}

function MiniMap({ nodes, view, size, navigate }: { nodes: FlowNode[]; view: View; size: Size; navigate: (p: Point) => void }) {
  const [hidden, setHidden] = useState(false)
  if (hidden) return <IconButton label="显示缩略图" icon={MapIcon} action={() => setHidden(false)} className="mini-trigger float" />
  const viewport = { ...world(origin, view), width: size.width / view.zoom, height: size.height / view.zoom }
  const area = bounds(nodes, 48)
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
      {nodes.map(n => <rect key={n.id} x={map.x + (n.x - n.width / 2) * scale} y={map.y + (n.y - n.height / 2) * scale}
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
  const latestNodes = useRef(graph.nodes)
  const fitOnResize = useRef(true)
  const refitHistory = useRef(false)
  const textBox = useRef<HTMLTextAreaElement>(null)
  const activeEdit = useRef<Edit | undefined>(undefined)
  const displayed = preview ?? graph
  const selectedNodes = displayed.nodes.filter(n => selection.nodes.includes(n.id))
  const selectedEdge = displayed.edges.find(e => e.id === selection.edge)
  const pan = space || tool === 'hand'
  const zoom = view.zoom
  const first = selectedNodes[0]
  const edgeSource = selectedEdge && displayed.nodes.find(n => n.id === selectedEdge.from.node)
  const edgeTarget = selectedEdge && displayed.nodes.find(n => n.id === selectedEdge.to.node)
  const edgePosition = selectedEdge && edgeSource && edgeTarget ? route(selectedEdge, edgeSource, edgeTarget).label : undefined

  useLayoutEffect(() => {
    let previous: Size = { width: 0, height: 0 }
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (!width || !height) return
      const next = { width, height }
      const old = previous
      previous = next
      setSize(next)
      setView(current => fitOnResize.current ? fit(next, latestNodes.current) : {
        ...current, x: current.x + (width - old.width) / 2, y: current.y + (height - old.height) / 2,
      })
    })
    observer.observe(wrapper.current!)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    latestNodes.current = graph.nodes
    if (refitHistory.current) {
      refitHistory.current = false
      setView(fit(size, graph.nodes))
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
  function fitAll(nodes = graph.nodes) {
    fitOnResize.current = true
    setView(fit(size, nodes))
    toggle(null)
  }
  function layout(direction: 'LR' | 'TB') {
    const arranged = arrange(graph, direction)
    change(arranged)
    reset()
    fitAll(arranged.nodes)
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
  function updateEdge(patch: Partial<FlowEdge>) {
    change({ ...graph, edges: graph.edges.map(e => e.id === selection.edge ? { ...e, ...patch } : e) })
  }
  function align(axis: 'x' | 'y') {
    const box = bounds(selectedNodes)
    updateNode({ [axis]: box[axis] + (axis === 'x' ? box.width : box.height) / 2 })
  }
  function remove() {
    if (!(selection.nodes.length || selection.edge)) return
    const ids = new Set(selection.nodes)
    change({ nodes: graph.nodes.filter(n => !ids.has(n.id)), edges: graph.edges.filter(e =>
      e.id !== selection.edge && !ids.has(e.from.node) && !ids.has(e.to.node)) })
    reset()
  }
  function paste(source: Diagram, ids = source.nodes.map(n => n.id)) {
    if (!ids.length) return
    let amount = 28
    const start = source.nodes.find(n => n.id === ids[0])!
    while (graph.nodes.some(n => n.x === start.x + amount && n.y === start.y + amount)) amount += 28
    const added = copySelection(source, ids, { x: amount, y: amount })
    change({ nodes: [...graph.nodes, ...added.nodes], edges: [...graph.edges, ...added.edges] })
    setTool('select')
    select({ nodes: added.nodes.map(n => n.id) })
    if (!added.nodes.some(n => {
      const p = screen(n, view)
      return p.x > 0 && p.y > 0 && p.x < size.width && p.y < size.height
    })) fitAll([...graph.nodes, ...added.nodes])
  }
  function beginEdit(item: FlowNode | FlowEdge) {
    const isNode = 'width' in item
    select(isNode ? { nodes: [item.id] } : { nodes: [], edge: item.id })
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
    select({ nodes: [node.id] })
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
    if (graph.edges.some(e => e.from.node === from.node && e.from.side === from.side && e.to.node === to.node && e.to.side === to.side)) {
      notify('这两个连接点已经相连')
      return
    }
    if (endpoint) return updateEdge({ from, to })
    const edge = makeEdge(from, to)
    change({ ...graph, edges: [...graph.edges, edge] })
    setTool('select')
    select({ nodes: [], edge: edge.id })
  }
  function nodeAt(p: Point, exclude?: string) {
    return graph.nodes.findLast(n => n.id !== exclude && contains(n, p, 11 / zoom))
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
    if (selectedEdge && (endpoint === 'from' || endpoint === 'to')) {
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
    if (node) {
      const already = selection.nodes.includes(node.id)
      if (multi && already) {
        select({ nodes: selection.nodes.filter(id => id !== node.id) })
        return
      }
      const ids = already ? selection.nodes : multi ? [...selection.nodes, node.id] : [node.id]
      select({ nodes: ids })
      return start({ type: 'move', ids })
    }
    if (edge) {
      select({ nodes: [], edge: edge.id })
      return
    }
    if (!multi) select(none)
    start({ type: 'box', existing: multi ? selection.nodes : [] })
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
      case 'pan':
        fitOnResize.current = false
        setView({ zoom, x: drag.initial.x + point.x - drag.start.x, y: drag.initial.y + point.y - drag.start.y })
        break
      case 'move': {
        const moved = e.altKey ? { result: delta, guides: {} } : snap(graph.nodes, drag.ids, delta, zoom)
        setPreview(moveNodes(graph, drag.ids, moved.result))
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
        select({ nodes: Array.from(new Set([...drag.existing, ...inside.map(n => n.id)])) })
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
    if (drag.type === 'draw') add(preview?.nodes.at(-1) ?? drag.node)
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
        if (key === 'a') { setTool('select'); select({ nodes: graph.nodes.map(n => n.id) }) }
        if ((key === 'c' || key === 'x') && first) {
          clipboard.current = copySelection(graph, selection.nodes, origin)
          if (key === 'x') remove()
        }
        if (key === 'v' && clipboard.current) paste(clipboard.current)
        if (key === 'd') paste(graph, selection.nodes)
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
      if (first && key.startsWith('arrow')) {
        e.preventDefault()
        const step = e.shiftKey ? 10 : 1
        const x = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0
        const y = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0
        change(moveNodes(graph, selection.nodes, { x, y }))
      }
      const keys: Record<string, Tool> = { v: 'select', h: 'hand', l: 'connect', r: 'rect', t: 'text', n: 'note' }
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
  const box = bounds(selectedNodes)
  const above = screen(edgePosition ?? { x: box.x + box.width / 2, y: box.y }, view)
  const below = screen(edgePosition ?? { x: box.x + box.width / 2, y: box.y + box.height }, view)
  const toolsWidth = Math.min(size.width - 12, selectedEdge ? 359 : selection.nodes.length > 1 ? 336 : 278)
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
        {!pan && !edit && (tool === 'select' || tool === 'connect') && displayed.nodes.map(n => {
          const selected = selection.nodes.includes(n.id)
          if (!selected && n.id !== hover && n.id !== startNode?.id && tool !== 'connect') return null
          return <Handles key={n.id} node={n} selected={selected} zoom={zoom} connecting={!!wire} />
        })}
        {selectedEdge && edgeSource && edgeTarget && !wire && !pan && !edit && (['from', 'to'] as const).map(endpoint => {
          const point = anchor(endpoint === 'from' ? edgeSource : edgeTarget, selectedEdge[endpoint].side)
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
    {!drag && !edit && !pending && !pan && (first || selectedEdge) && <ContextTools key={selectedEdge?.id ?? selection.nodes.join('-')}
      position={toolPoint} node={first} edge={selectedEdge} multiple={selectedNodes.length > 1}
      paint={color => selectedEdge ? updateEdge({ color }) : updateNode({ color })}
      edit={() => beginEdit(first ?? selectedEdge!)} updateNode={updateNode} updateEdge={updateEdge}
      duplicate={() => paste(graph, selection.nodes)} remove={remove} align={align} />}
    <ZoomBar zoom={zoom} zoomTo={zoomAt} fitAll={() => fitAll()} menu={menu} toggle={toggle} grid={grid} toggleGrid={() => setGrid(!grid)} />
    {graph.nodes.length > 0 && <MiniMap size={size} view={view} nodes={displayed.nodes} navigate={p => {
      fitOnResize.current = false
      setView({ zoom, x: size.width / 2 - p.x * zoom, y: size.height / 2 - p.y * zoom })
    }} />}
    <IconButton icon={CircleHelp} className="canvas-help float" label="快捷键与帮助" action={props.help} />
    {pending && <div className="hint">点击目标节点完成连线 · Esc 取消</div>}
    {!graph.nodes.length && tool === 'select' && !preview && <div className="empty-canvas">从图形库拖入节点，或选择上方工具开始绘制</div>}
  </main>
}
