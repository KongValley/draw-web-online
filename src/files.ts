import { colors, library, sides, templates, uid, type Endpoint, type FlowEdge, type FlowNode, type Sheet } from './model'

export const storageKey = 'flowkit.workspace.v1'
export type Workspace = { active: string; sheets: Sheet[] }

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error('文件格式有误，请选择 FlowKit 导出的 JSON 文件')
}

export function readSheet(value: unknown): Sheet {
  const sheet = value as Sheet
  check(sheet && typeof sheet.name === 'string' && Array.isArray(sheet.nodes) && Array.isArray(sheet.edges))
  const ids = new Set<string>()
  function checkId(id: string) {
    check(typeof id === 'string' && /^f[a-z0-9]+$/i.test(id) && !ids.has(id))
    ids.add(id)
  }
  const nodes = sheet.nodes.map((n): FlowNode => {
    check(n && Object.hasOwn(library, n.type) && Object.hasOwn(colors, n.color))
    check(typeof n.label === 'string' && typeof n.bold === 'boolean')
    check([n.x, n.y, n.width, n.height, n.fontSize].every(Number.isFinite))
    check(n.width > 0 && n.height > 0 && n.fontSize >= 10 && n.fontSize <= 64)
    checkId(n.id)
    const { id, type, x, y, width, height, fontSize, label, color, bold } = n
    return { id, type, x, y, width, height, fontSize, label, color, bold }
  })
  const nodeIds = new Set(ids)
  function readEndpoint(end: Endpoint): Endpoint {
    check(end && typeof end === 'object')
    if ('node' in end) {
      check(nodeIds.has(end.node) && sides.includes(end.side))
      return { node: end.node, side: end.side }
    }
    check(Number.isFinite(end.x) && Number.isFinite(end.y))
    return { x: end.x, y: end.y }
  }
  const edges = sheet.edges.map((e): FlowEdge => {
    check(e && typeof e.label === 'string' && typeof e.arrow === 'boolean' && typeof e.dashed === 'boolean')
    check(['line', 'curve', 'elbow', 'arc'].includes(e.route) && Object.hasOwn(colors, e.color))
    check(e.bend === undefined || (Number.isFinite(e.bend) && Math.abs(e.bend) <= 2))
    checkId(e.id)
    const { id, from, to, label, color, arrow, dashed, route, bend } = e
    return { id, from: readEndpoint(from), to: readEndpoint(to), label, color, arrow, dashed, route, bend }
  })
  return { id: uid(), name: sheet.name.trim() || '未命名流程图', nodes, edges }
}

export function loadWorkspace(): { workspace: Workspace; readable: boolean } {
  const sample = templates[0]
  const fallback = { sheets: [sample], active: sample.id }
  try {
    const saved = localStorage.getItem(storageKey)
    if (!saved) return { workspace: fallback, readable: true }
    const data = JSON.parse(saved) as Workspace
    check(Array.isArray(data.sheets) && data.sheets.length)
    const sheets = data.sheets.map(s => ({ ...readSheet(s), id: s.id }))
    check(sheets.every(s => typeof s.id === 'string') && sheets.some(s => s.id === data.active))
    return { workspace: { active: data.active, sheets }, readable: true }
  } catch {
    return { workspace: fallback, readable: false }
  }
}

function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name.replace(/[<>:"/\\|?*]/g, '_')
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
export async function exportFile(sheet: Sheet, format: 'json' | 'svg' | 'png') {
  if (format === 'json') {
    download(new Blob([JSON.stringify(sheet, null, 2)], { type: 'application/json' }), sheet.name + '.json')
    return
  }
  const drawing = document.querySelector<SVGGElement>('[data-artwork]')!
  const box = drawing.getBBox()
  const width = Math.ceil(box.width) + 96
  const height = Math.ceil(box.height) + 96
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('width', String(width))
  svg.setAttribute('height', String(height))
  svg.setAttribute('viewBox', [box.x - 48, box.y - 48, width, height].join(' '))
  const copy = drawing.cloneNode(true) as SVGGElement
  copy.querySelectorAll('[stroke="transparent"]').forEach(hit => hit.remove())
  copy.querySelectorAll('[data-selected]').forEach(item => item.removeAttribute('data-selected'))
  svg.append(copy)
  const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml;charset=utf-8' })
  if (format === 'svg') {
    download(blob, sheet.name + '.svg')
    return
  }
  const image = new Image()
  const url = URL.createObjectURL(blob)
  try {
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    const scale = Math.min(2, 12000 / Math.max(width, height), Math.sqrt(48000000 / (width * height)))
    canvas.width = Math.ceil(width * scale)
    canvas.height = Math.ceil(height * scale)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    if (!png) throw new Error('无法生成 PNG')
    download(png, sheet.name + '.png')
  } finally {
    URL.revokeObjectURL(url)
  }
}
