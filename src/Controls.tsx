import { forwardRef, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowDown, ArrowRight, ArrowRightLeft, Bold, Check, ChevronDown, ChevronUp, CircleHelp, Copy, CornerDownRight,
  FileImage, FileJson, FilePlus2, FileUp, Grid2X2, Hand, Keyboard, Minus, MousePointer2,
  PanelLeftClose, PanelLeftOpen, PencilLine, Plus, Redo2, Route, Scan, Search, Shapes, StickyNote,
  Trash2, Type, Undo2, Workflow, X, Spline, MoveUpRight, AlignHorizontalJustifyCenter, AlignVerticalJustifyCenter,
  type LucideIcon, type LucideProps,
} from 'lucide-react'
import { Artwork, ShapeBody } from './Drawing'
import { defaultBend } from './arc'
import { bounds } from './geometry'
import { colors, library, templates, type NodeType, type Sheet, type Color, type Point, type FlowNode, type FlowEdge } from './model'

export type Tool = 'select' | 'hand' | 'connect' | 'arc' | NodeType
export type Menu = 'document' | 'export' | 'layout' | 'shape' | 'zoom' | null
export type Dialog = 'templates' | 'shortcuts' | null
export type Popup = { menu: Menu; toggle: (name: Menu) => void }
export function Divider() {
  return <span className="divider" />
}
export function IconButton({ icon: Icon, label, action, active, disabled, className = '', children }: {
  icon: LucideIcon; label: string; action: () => void; active?: boolean; disabled?: boolean; className?: string; children?: ReactNode
}) {
  return <button className={'icon-button ' + (active ? 'active ' : '') + className} type="button" title={label} aria-label={label}
    aria-pressed={active} onClick={action} disabled={disabled}><Icon size={19} />{children}</button>
}
export function MenuItem({ icon: Icon, label, action, hint, disabled }: {
  icon: LucideIcon; label: string; action: () => void; hint?: string; disabled?: boolean
}) {
  return <button className="menu-item" disabled={disabled} onClick={action}>
    <Icon size={17} />{label}{hint && <small>{hint}</small>}
  </button>
}
export function Logo() {
  return <div className="logo" aria-label="FlowKit">
    <svg viewBox="0 0 32 32" width="32" height="32" fill="white">
      <rect width="32" height="32" rx="9" fill="#3465f5" />
      <path fill="none" stroke="white" strokeWidth="2.5" d="M9 8v16m0-7h8q5 0 5-7" />
      <rect x="5" y="5" width="9" height="8" rx="2.3" />
      <rect x="18" y="5" width="9" height="8" rx="2.3" />
      <rect x="5" y="20" width="9" height="8" rx="2.3" />
    </svg>
    <span>FlowKit</span>
  </div>
}

const basic: NodeType[] = ['rect', 'rounded', 'diamond', 'ellipse', 'data', 'cylinder', 'document', 'process', 'hexagon']
const workflow: NodeType[] = ['start', 'task', 'review', 'condition', 'notification', 'end', 'auto', 'delay', 'archive', 'reject', 'approve', 'group', 'email', 'trigger', 'send', 'storage']
export function ShapeIcon({ type, compact = false }: { type: NodeType; compact?: boolean }) {
  const { shape, icon: Icon, color } = library[type]
  if (Icon) return <span className="flow-symbol" style={{ color: colors[color].accent, background: colors[color].fill }}>
    <Icon size={18} fill={type === 'start' || type === 'end' ? 'currentColor' : 'none'} />
  </span>
  const tall = type === 'diamond' || type === 'cylinder'
  return <svg viewBox="-20 -16 40 32" width={compact ? 25 : 40} height={compact ? 20 : 32}>
    <ShapeBody shape={shape} w={type === 'cylinder' ? 24 : 32} h={tall ? 26 : 21} fill={compact ? 'none' : '#fff'}
      stroke="currentColor" strokeWidth={compact ? 2.75 : 1.55} />
  </svg>
}
const ArcIcon: LucideIcon = forwardRef<SVGSVGElement, Omit<LucideProps, 'ref'>>(function ArcIcon({ size = 24, ...props }, ref) {
  return <svg ref={ref} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85"
    strokeLinecap="round" strokeLinejoin="round" className="lucide arc-icon" aria-hidden="true" {...props}>
    <path d="M4 18.5C4.8 5.5 19.2 5.5 20 18.5" />
    <circle cx="4" cy="18.5" r="1.5" fill="currentColor" stroke="none" />
    <circle cx="20" cy="18.5" r="1.5" fill="currentColor" stroke="none" />
  </svg>
})
export function Sidebar({ hidden, collapse, openHelp, add, dragStart, tool }: {
  hidden: boolean; collapse: () => void; openHelp: () => void; add: (type: NodeType) => void; tool: Tool
  dragStart: (e: React.DragEvent, type: NodeType) => void
}) {
  const [query, setQuery] = useState('')
  const [closed, setClosed] = useState<string[]>([])
  const [more, setMore] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const match = (type: NodeType) => (library[type].name + ' ' + type).toLowerCase().includes(query.toLowerCase().trim())
  const groups: [string, NodeType[]][] = [['基础图形', basic.filter(match)], ['工作流节点', workflow.filter(match)]]
  if (hidden) return <IconButton icon={PanelLeftOpen} className="sidebar-trigger float" label="展开图形库" action={collapse} />
  return <aside className="sidebar">
    <div className="library-header"><h2>图形库</h2><IconButton icon={PanelLeftClose} label="收起图形库" action={collapse} /></div>
    <div className="search">
      <Search size={16} />
      <input id="shape-search" ref={search} placeholder="搜索图形" value={query} aria-label="搜索图形"
        onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { setQuery(''); search.current?.blur() } }} />
      {query ? <IconButton icon={X} label="清空搜索" action={() => { setQuery(''); search.current?.focus() }} /> : <kbd>/</kbd>}
    </div>
    <div className="library-content">
      {groups.map(([key, items]) => {
        if (!items.length) return null
        const isOpen = !!query || !closed.includes(key)
        const expandable = key === '工作流节点' && !query
        const shown = expandable && !more ? items.slice(0, 6) : items
        return <section className="group" key={key}>
          <button className="group-header" aria-expanded={isOpen} onClick={() => {
            setQuery('')
            setClosed(isOpen ? [...closed, key] : closed.filter(x => x !== key))
          }}>{key}<ChevronDown size={16} style={{ transform: isOpen ? 'none' : 'rotate(-90deg)' }} /></button>
          {isOpen && <>
            <div className="palette">
              {shown.map(type => <button className={'tile ' + (tool === type ? 'chosen' : '')} key={type} draggable
                onDragStart={e => dragStart(e, type)} onClick={() => add(type)} title={'拖入或点击添加' + library[type].name}>
                <ShapeIcon type={type} /><span>{library[type].name}</span>
              </button>)}
            </div>
            {expandable && <button className="expand" onClick={() => setMore(!more)}>
              {more ? '收起' : '更多节点'}{more ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>}
          </>}
        </section>
      })}
      {!groups.some(([, items]) => items.length) && <div className="empty-search">没有匹配的图形</div>}
    </div>
    <button className="help-link" onClick={openHelp}><Keyboard size={18} />快捷键<CircleHelp size={16} /></button>
  </aside>
}

export function Toolbar({ tool, setTool, canUndo, canRedo, undo, redo, layout, menu, toggle, hasNodes }: Popup & {
  tool: Tool; setTool: (t: Tool) => void; canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void
  layout: (direction: 'TB' | 'LR') => void; hasNodes: boolean
}) {
  const [lastShape, setLastShape] = useState<NodeType>('rect')
  const shape = tool === 'rect' ? 'rect' : lastShape
  const pick = (type: NodeType) => { setLastShape(type); setTool(type) }
  return <div className="toolbar float" role="toolbar" aria-label="绘图工具">
    <IconButton icon={MousePointer2} active={tool === 'select'} action={() => setTool('select')} label="选择 (V)" className="select-tool" />
    <IconButton icon={Hand} active={tool === 'hand'} action={() => setTool('hand')} label="移动画布 (H)" />
    <Divider />
    <div className="popup-anchor tool-shape">
      <button className={'icon-button ' + (tool === shape ? 'active' : '')} title="绘制图形 (R)" aria-label="绘制图形" onClick={() => setTool(shape)}>
        <ShapeIcon type={shape} compact />
      </button>
      <button className="dropdown-arrow" onClick={() => toggle('shape')} title="选择图形" aria-label="选择图形"><ChevronDown size={13} /></button>
      {menu === 'shape' && <div className="menu mini-shapes">{basic.map(type => <button key={type} title={library[type].name}
        aria-label={library[type].name} onClick={() => pick(type)}><ShapeIcon type={type} /></button>)}</div>}
    </div>
    <IconButton icon={CornerDownRight} active={tool === 'connect'} action={() => setTool('connect')} label="连接线 (L)" />
    <IconButton icon={ArcIcon} active={tool === 'arc'} action={() => setTool('arc')} label="弧线 (A)" />
    <IconButton icon={Type} active={tool === 'text'} action={() => setTool('text')} label="文本 (T)" />
    <IconButton icon={StickyNote} active={tool === 'note'} action={() => setTool('note')} label="便签 (N)" />
    <Divider />
    <IconButton icon={Undo2} action={undo} disabled={!canUndo} label="撤销 (Ctrl+Z)" />
    <IconButton icon={Redo2} action={redo} disabled={!canRedo} label="重做 (Ctrl+Shift+Z)" />
    <Divider />
    <div className="popup-anchor">
      <button disabled={!hasNodes} className="layout-button" title="自动布局" aria-label="自动布局" onClick={() => toggle('layout')}>
        <Workflow size={18} /><span>自动布局</span><ChevronDown size={13} />
      </button>
      {menu === 'layout' && <div className="menu right">
        <MenuItem icon={ArrowDown} label="从上到下" action={() => layout('TB')} />
        <MenuItem icon={ArrowRight} label="从左到右" action={() => layout('LR')} />
      </div>}
    </div>
  </div>
}

export function ZoomBar({ zoom, zoomTo, fitAll, grid, toggleGrid, menu, toggle }: Popup & {
  zoom: number; zoomTo: (z: number) => void; fitAll: () => void; grid: boolean; toggleGrid: () => void
}) {
  return <div className="zoom-bar float">
    <IconButton icon={Minus} label="缩小 (-)" disabled={zoom <= 0.05} action={() => zoomTo(zoom / 1.2)} />
    <div className="popup-anchor">
      <button className="zoom-value" onClick={() => toggle('zoom')}>{Math.round(zoom * 100)}%<ChevronDown size={12} /></button>
      {menu === 'zoom' && <div className="menu zoom-menu">
        {[2, 1.5, 1, 0.75, 0.5, 0.25].map(z => <button className="menu-item" key={z} onClick={() => zoomTo(z)}>{z * 100}%</button>)}
      </div>}
    </div>
    <IconButton icon={Plus} label="放大 (+)" disabled={zoom >= 4} action={() => zoomTo(zoom * 1.2)} />
    <Divider />
    <IconButton icon={Scan} label="适应画布 (F)" action={fitAll} />
    <IconButton icon={Grid2X2} label="显示网格" active={grid} action={toggleGrid} />
  </div>
}
export function ExportMenu({ run, blank }: { run: (format: 'json' | 'png' | 'svg') => void; blank: boolean }) {
  return <div className="menu right export-menu">
    <MenuItem icon={FileImage} label="PNG 图片" hint="白色背景" action={() => run('png')} disabled={blank} />
    <MenuItem icon={Shapes} label="SVG 矢量图" hint="透明背景" action={() => run('svg')} disabled={blank} />
    <div className="rule" />
    <MenuItem icon={FileJson} label="JSON 源文件" hint="可再编辑" action={() => run('json')} />
  </div>
}
export function DocumentMenu({ sheet, sheets, create, pick, rename, remove, duplicate, upload }: {
  sheet: Sheet; sheets: Sheet[]; create: () => void; pick: (s: Sheet) => void; rename: () => void
  remove: (s: Sheet) => void; duplicate: () => void; upload: () => void
}) {
  return <div className="menu doc-menu">
    <MenuItem icon={FilePlus2} label="新建空白流程图" action={create} />
    <MenuItem icon={PencilLine} label="重命名" action={rename} />
    <MenuItem icon={Copy} label="创建副本" action={duplicate} />
    <MenuItem icon={FileUp} label="导入 JSON 文件" action={upload} />
    <div className="rule" /><div className="menu-heading">本地流程图</div>
    <div className="sheet-list">{sheets.map(s => <div key={s.id} className="sheet-row">
      <button className={'menu-item ' + (s.id === sheet.id ? 'current' : '')} onClick={() => pick(s)}>
        <Workflow size={16} /><span>{s.name}</span>{s.id === sheet.id && <Check size={16} />}
      </button>
      {sheets.length > 1 && <IconButton icon={Trash2} action={() => remove(s)} label={'删除 ' + s.name} />}
    </div>)}</div>
  </div>
}
export function ContextTools({ position, node, edge, multiple, canAlign, color, paint, updateNode, updateEdge, edit, duplicate, remove, align }: {
  position: Point; node?: FlowNode; edge?: FlowEdge; multiple: boolean; canAlign: boolean; color: Color; paint: (c: Color) => void
  updateNode: (value: Partial<FlowNode>) => void; updateEdge: (value: Partial<FlowEdge>) => void; edit: () => void
  duplicate: () => void; remove: () => void; align: (axis: 'x' | 'y') => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [])
  const reverseEdge = () => {
    if (!edge) return
    const bend = edge.route === 'arc' || edge.bend !== undefined ? -(edge.bend ?? defaultBend) : undefined
    updateEdge({ from: edge.to, to: edge.from, bend })
  }
  return <div className="context-tools float" style={{ left: position.x, top: position.y }} onPointerDown={e => e.stopPropagation()}>
    <div ref={ref} className="popup-anchor">
      <button title="颜色" aria-label="颜色" onClick={() => setOpen(!open)} className="color-button">
        <span style={{ background: colors[color].fill, borderColor: colors[color].border }} /><ChevronDown size={12} />
      </button>
      {open && <div className="menu swatches" style={position.y < 180 ? { top: 'calc(100% + 8px)' } : { bottom: 'calc(100% + 8px)', top: 'auto' }}>
        {(Object.keys(colors) as Color[]).map(key => <button key={key} onClick={() => { paint(key); setOpen(false) }} title={colors[key].name}
          style={{ background: colors[key].fill, borderColor: colors[key].border, color: colors[key].accent }}>
          {key === color && <Check size={15} />}
        </button>)}
      </div>}
    </div>
    <Divider />
    {node && <>
      <select title="字号" aria-label="字号" value={node.fontSize} onChange={e => updateNode({ fontSize: Number(e.target.value) })}>
        {[12, 14, 16, 18, 20, 24, 28, 32, 40, 48].map(size => <option key={size}>{size}</option>)}
      </select>
      <IconButton icon={Bold} label="加粗" active={node.bold} action={() => updateNode({ bold: !node.bold })} />
    </>}
    {canAlign && <>
      <Divider />
      <IconButton icon={AlignHorizontalJustifyCenter} label="水平居中对齐" action={() => align('x')} />
      <IconButton icon={AlignVerticalJustifyCenter} label="垂直居中对齐" action={() => align('y')} />
    </>}
    {edge && <>
      <IconButton icon={Route} label="折线" active={edge.route === 'elbow'} action={() => updateEdge({ route: 'elbow' })} />
      <IconButton icon={MoveUpRight} label="直线" active={edge.route === 'line'} action={() => updateEdge({ route: 'line' })} />
      <IconButton icon={Spline} label="曲线" active={edge.route === 'curve'} action={() => updateEdge({ route: 'curve' })} />
      <IconButton icon={ArcIcon} label="弧线" active={edge.route === 'arc'} action={() => updateEdge({ route: 'arc' })} />
      <button className={'icon-button ' + (edge.dashed ? 'active' : '')} onClick={() => updateEdge({ dashed: !edge.dashed })} aria-label="虚线" title="虚线">
        <svg width="18" height="14"><path d="M0 7H18" stroke="currentColor" strokeWidth="2" strokeDasharray="4 3" /></svg>
      </button>
      <IconButton icon={ArrowRight} label="箭头" active={edge.arrow} action={() => updateEdge({ arrow: !edge.arrow })} />
      <IconButton icon={ArrowRightLeft} label="反转方向" action={reverseEdge} />
    </>}
    {(node || edge) && <Divider />}
    {!multiple && <IconButton icon={PencilLine} label="编辑文字" action={edit} />}
    {!edge && <IconButton icon={Copy} label="创建副本 (Ctrl+D)" action={duplicate} />}
    <IconButton icon={Trash2} label="删除 (Delete)" className="danger" action={remove} />
  </div>
}

const shortcuts = [
  ['选择 / 框选', 'V'], ['移动画布', 'H / 按住空格拖动'], ['绘制图形', 'R'], ['连接节点', 'L / 拖动节点圆点'], ['绘制弧线', 'A'],
  ['添加文本 / 便签', 'T / N'], ['编辑文字', '双击 / Enter'], ['换行', 'Shift + Enter'], ['多选', 'Shift + 单击'],
  ['撤销 / 重做', 'Ctrl + Z / Ctrl + Y'], ['复制 / 粘贴', 'Ctrl + C / Ctrl + V'], ['创建副本', 'Ctrl + D'], ['全选', 'Ctrl + A'],
  ['删除', 'Delete'], ['移动选中节点', '方向键'], ['放大 / 缩小', '滚轮 / + / -'], ['适应画布', 'F'],
  ['导出源文件', 'Ctrl + S'], ['退出当前操作', 'Esc'],
]
export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog className="dialog" ref={ref} onCancel={close} onClick={e => { if (e.target === ref.current) close() }}>
    <div className="dialog-inner">
      <div className="dialog-title"><h2>{title}</h2><IconButton icon={X} label="关闭" action={close} /></div>
      {children}
    </div>
  </dialog>
}
export function DialogContent({ dialog, close, create }: { dialog: Dialog; close: () => void; create: (sheet?: Sheet) => void }) {
  if (dialog === 'shortcuts') return <Modal title="快捷键" close={close}>
    <div className="shortcuts">{shortcuts.map(([name, keys]) => <div key={name}><span>{name}</span><kbd>{keys}</kbd></div>)}</div>
  </Modal>
  if (dialog === 'templates') return <Modal title="新建流程图" close={close}>
    <div className="template-list">
      <button className="template" onClick={() => create()}><span><Plus size={28} /></span>空白流程图</button>
      {templates.map(sheet => {
        const box = bounds(sheet.nodes, 36)
        return <button className="template" key={sheet.id} onClick={() => create(sheet)}>
          <span><svg viewBox={[box.x, box.y, box.width, box.height].join(' ')}><Artwork graph={sheet} /></svg></span>
          {sheet.name}
        </button>
      })}
    </div>
  </Modal>
  return null
}
