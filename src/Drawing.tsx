import { memo, type SVGProps } from 'react'
import { anchor, route } from './geometry'
import { colors, library, sides, type FlowNode, type FlowEdge, type Shape, type Diagram, type Selection } from './model'

export function ShapeBody({ shape, w, h, ...props }: { shape: Shape; w: number; h: number } & SVGProps<SVGGElement>) {
  const x = w / 2
  const y = h / 2
  const cut = Math.min(w * 0.14, h * 0.42)
  const rim = Math.min(h * 0.13, w * 0.16)
  const fold = Math.min(w, h) * 0.2
  const round = shape === 'pill' ? y : shape === 'rounded' ? Math.min(12, h * 0.22) : Math.min(3, h * 0.04)
  function shapeBody() {
    switch (shape) {
      case 'text': return <rect x={-x} y={-y} width={w} height={h} fill="transparent" stroke="none" />
      case 'ellipse': return <ellipse rx={x} ry={y} />
      case 'diamond': {
        const rx = w * 0.043
        const ry = h * 0.043
        return <path d={
          'M' + [-rx, -y + ry] + ' Q0,' + (-y - 1) + ' ' + [rx, -y + ry] +
          ' L' + [x - rx, -ry] + ' Q' + [x + 1, 0] + ' ' + [x - rx, ry] +
          ' L' + [rx, y - ry] + ' Q0,' + (y + 1) + ' ' + [-rx, y - ry] +
          ' L' + [-x + rx, ry] + ' Q' + [-x - 1, 0] + ' ' + [-x + rx, -ry] + ' Z'
        } />
      }
      case 'data': return <polygon points={[-x + w * 0.14, -y, x, -y, x - w * 0.14, y, -x, y].join(' ')} />
      case 'hexagon': return <polygon points={[-x + cut, -y, x - cut, -y, x, 0, x - cut, y, -x + cut, y, -x, 0].join(' ')} />
      case 'cylinder': return <>
        <path d={'M' + [-x, -y + rim] + ' A' + [x, rim, 0, 0, 1, x, -y + rim] + ' V' + (y - rim) + ' A' + [x, rim, 0, 0, 1, -x, y - rim] + ' Z'} />
        <path d={'M' + [-x, -y + rim] + ' A' + [x, rim, 0, 0, 0, x, -y + rim]} fill="none" />
      </>
      case 'document': return <path d={'M' + [-x, -y] + ' H' + x + ' V' + (y * 0.82) + ' C' + [0, y * 0.2, 0, y * 1.44, -x, y * 0.82] + ' Z'} />
      case 'process': return <>
        <rect x={-x} y={-y} width={w} height={h} rx={round} />
        <path d={'M' + [-x * 0.73, -y] + ' v' + h + ' M' + [x * 0.73, -y] + ' v' + h} />
      </>
      case 'note': return <>
        <path d={'M' + [-x, -y] + ' H' + x + ' V' + (y - fold) + ' l' + [-fold, fold] + ' H' + (-x) + ' Z'} />
        <path d={'M' + [x - fold, y] + ' v' + (-fold) + ' h' + fold} fill="none" />
      </>
      default: return <rect x={-x} y={-y} width={w} height={h} rx={round} />
    }
  }
  return <g strokeLinejoin="round" {...props}>{shapeBody()}</g>
}

const measure = document.createElement('canvas').getContext('2d')!
const font = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif'
function wrap(text: string, width: number, fontSize: number, weight: number) {
  measure.font = weight + ' ' + fontSize + 'px ' + font
  const lines: string[] = []
  for (const part of text.split('\n')) {
    let line = ''
    for (const char of part) {
      if (line && measure.measureText(line + char).width > width) {
        lines.push(line)
        line = ''
      }
      line += char
    }
    lines.push(line)
  }
  return { lines, width: Math.max(...lines.map(line => measure.measureText(line).width)) }
}
export function textLayout(n: FlowNode) {
  const { shape, icon } = library[n.type]
  const factor = { diamond: 0.61, data: 0.69, hexagon: 0.7, process: 0.68, ellipse: 0.78, pill: 0.86 }
  const textWidth = n.width * (Object.hasOwn(factor, shape) ? factor[shape as keyof typeof factor] : 0.94)
  const iconSize = n.type === 'start' || n.type === 'end' ? n.fontSize : n.fontSize + 4
  const withIcon = icon && shape !== 'diamond'
  const indent = withIcon ? iconSize + (n.label ? 9 : 0) : 0
  const weight = n.bold ? 700 : 500
  const { lines, width } = wrap(n.label, textWidth - indent - 6, n.fontSize, weight)
  const leading = n.fontSize * 1.38
  const verticalPadding = shape === 'diamond' ? lines.length * leading * 1.55 : shape === 'cylinder' || shape === 'document' ? 32 : 12
  return { lines, width, leading, indent, weight, iconSize, minHeight: Math.ceil(lines.length * leading + verticalPadding) }
}
export function withTextSize(n: FlowNode) {
  const minWidth = (library[n.type].icon ? 4.3 : 2.4) * n.fontSize + 12
  const resized = { ...n, width: Math.max(n.width, minWidth) }
  return { ...resized, height: Math.max(n.height, textLayout(resized).minHeight) }
}
export const NodeBody = memo(function NodeBody({ node, editing = false }: { node: FlowNode; editing?: boolean }) {
  const { shape, icon: Icon } = library[node.type]
  const c = colors[node.color]
  const { indent, lines, leading, width, iconSize, weight } = textLayout(node)
  const y = shape === 'document' ? -node.height * 0.065 : shape === 'cylinder' ? node.height * 0.065 : 0
  const solid = node.type === 'start' || node.type === 'end'
  return <>
    <ShapeBody shape={shape} w={node.width} h={node.height} fill={c.fill} stroke={c.border} strokeWidth={1.65} />
    {!editing && <g transform={'translate(0 ' + y + ')'} pointerEvents="none">
      {Icon && indent > 0 && <Icon x={-(width + indent) / 2} y={-iconSize / 2} size={iconSize} color={c.accent}
        strokeWidth={solid ? 1.3 : 2} fill={solid ? c.accent : 'none'} />}
      <text fontFamily={font} fill={c.ink} fontSize={node.fontSize} fontWeight={weight} textAnchor="middle" xmlSpace="preserve">
        {lines.map((line, i) => <tspan key={i} x={indent / 2} y={(i - (lines.length - 1) / 2) * leading + node.fontSize * 0.36}>{line}</tspan>)}
      </text>
    </g>}
  </>
})

export const EdgeBody = memo(function EdgeBody({ edge, source, target, selected = false, editing = false, interactive = true }: {
  edge: FlowEdge; source: FlowNode; target: FlowNode; selected?: boolean; editing?: boolean; interactive?: boolean
}) {
  const { path, label, before, tip } = route(edge, source, target)
  const color = edge.color === 'gray' ? '#78869e' : colors[edge.color].accent
  const angle = Math.atan2(tip.y - before.y, tip.x - before.x) * 180 / Math.PI
  const text = wrap(edge.label, 175, 14, 500)
  const height = text.lines.length * 20 + 4
  return <g data-edge={edge.id} className={interactive ? 'edge' : ''} data-selected={selected || undefined}>
    {interactive && <path d={path} stroke="transparent" fill="none" strokeWidth={16} vectorEffect="non-scaling-stroke" />}
    <path d={path} stroke={color} strokeWidth={1.8} strokeDasharray={edge.dashed ? '6 5' : undefined} fill="none" />
    {edge.arrow && <path transform={'translate(' + tip.x + ' ' + tip.y + ') rotate(' + angle + ')'} d="M0 0 L-10 -4.6 L-10 4.6 Z" fill={color} />}
    {edge.label && !editing && <g transform={'translate(' + label.x + ' ' + label.y + ')'}>
      <rect x={-text.width / 2 - 8} y={-height / 2} rx={6} width={text.width + 16} height={height} fill="#fff" stroke="#e3e8f0" />
      <text textAnchor="middle" fill="#475569" fontFamily={font} fontSize={14} fontWeight={500}>
        {text.lines.map((line, i) => <tspan key={i} x={0} y={(i - (text.lines.length - 1) / 2) * 20 + 5}>{line}</tspan>)}
      </text>
    </g>}
  </g>
})

export function Artwork({ graph, selection, editing }: { graph: Diagram; selection?: Selection; editing?: string }) {
  const nodes = new Map(graph.nodes.map(n => [n.id, n]))
  return <>
    {graph.edges.map(edge => <EdgeBody key={edge.id} edge={edge} source={nodes.get(edge.from.node)!} target={nodes.get(edge.to.node)!}
      interactive={!!selection} editing={editing === edge.id} selected={edge.id === selection?.edge} />)}
    {graph.nodes.map(node => <g key={node.id} data-node={node.id} className={selection ? 'node' : ''} transform={'translate(' + node.x + ' ' + node.y + ')'}>
      <NodeBody node={node} editing={editing === node.id} />
    </g>)}
  </>
}

export function Handles({ node, selected, zoom, connecting }: { node: FlowNode; selected: boolean; zoom: number; connecting: boolean }) {
  const zoomScale = Math.max(0.42, zoom)
  const halfW = node.width / 2 + 4 / zoomScale
  const halfH = node.height / 2 + 4 / zoomScale
  return <g data-node={node.id} fill="white" stroke="#3566fa" strokeWidth={1.6 / zoomScale}>
    {selected && !connecting && <g transform={'translate(' + node.x + ' ' + node.y + ')'}>
      <rect x={-halfW} y={-halfH} width={halfW * 2} height={halfH * 2} rx={4} fill="none" pointerEvents="none" />
      {[-1, 1].flatMap(x => [-1, 1].map(y => <g key={x + ',' + y} data-resize={x + ',' + y}
        style={{ cursor: x === y ? 'nwse-resize' : 'nesw-resize' }} transform={'translate(' + halfW * x + ' ' + halfH * y + ') scale(' + 1 / zoomScale + ')'}>
        <rect x={-10} y={-10} width={20} height={20} fill="transparent" stroke="none" />
        <rect x={-4} y={-4} width={8} height={8} rx={1.5} strokeWidth={1.6} />
      </g>))}
    </g>}
    {sides.map(side => {
      const point = anchor(node, side)
      return <g key={side} data-port={side} className="port" transform={'translate(' + point.x + ' ' + point.y + ') scale(' + 1 / zoomScale + ')'}>
        <circle r={Math.min(12, Math.min(node.width, node.height) * zoomScale * 0.28)} fill="transparent" stroke="none" />
        <circle r={4.7} strokeWidth={1.7} />
      </g>
    })}
  </g>
}
