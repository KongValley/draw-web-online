import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AlertCircle, ChevronDown, CloudCheck, Download, FileUp, LayoutTemplate } from 'lucide-react'
import { Canvas } from './Canvas'
import { DialogContent, DocumentMenu, ExportMenu, Logo, Modal, Sidebar, type Dialog, type Menu, type Tool } from './Controls'
import { exportFile, readSheet } from './files'
import { empty, uid, type Diagram, type NodeType, type Sheet } from './model'
import { useWorkspace } from './useWorkspace'
import './style.css'

function App() {
  const { sheet, sheets, saved, canUndo, canRedo, dispatch } = useWorkspace()
  const [tool, setTool] = useState<Tool>('select')
  const [menu, setMenu] = useState<Menu>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [deleting, setDeleting] = useState<Sheet>()
  const [renaming, setRenaming] = useState(false)
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 900)
  const [toast, setToast] = useState('')
  const timeout = useRef<number>(undefined)
  const input = useRef<HTMLInputElement>(null)
  const addRef = useRef<((type: NodeType) => void) | null>(null)
  const clipboard = useRef<Diagram | null>(null)
  const title = useRef<HTMLInputElement>(null)
  const cancelName = useRef(false)

  function notify(message: string) {
    window.clearTimeout(timeout.current)
    setToast(message)
    timeout.current = window.setTimeout(() => setToast(''), 2800)
  }
  function toggle(name: Menu) { setMenu(current => current === name ? null : name) }
  function chooseTool(next: Tool) { setTool(next); setMenu(null) }
  function closeMobile() { if (window.innerWidth < 900) setCollapsed(true) }
  function openDialog(name: Dialog) { setDialog(name); setMenu(null); closeMobile() }
  function blankName() {
    let i = 1
    const names = new Set(sheets.map(s => s.name))
    while (names.has('未命名流程图 ' + i)) i++
    return '未命名流程图 ' + i
  }
  function create(source?: Sheet) {
    const next = source ?? { ...empty, id: uid(), name: blankName() }
    dispatch({ type: 'create', sheet: next })
    chooseTool('select')
    openDialog(null)
  }
  function rename() {
    setMenu(null)
    cancelName.current = false
    setRenaming(true)
  }
  function upload() { setMenu(null); input.current?.click() }
  async function importSheet(file: File) {
    try {
      const next = readSheet(JSON.parse(await file.text()))
      create(next)
      notify('已导入「' + next.name + '」')
    } catch {
      notify('导入失败，请选择 FlowKit 导出的 JSON 源文件')
    }
  }
  async function runExport(format: 'png' | 'svg' | 'json') {
    setMenu(null)
    try {
      await exportFile(sheet, format)
      notify('已导出 ' + format.toUpperCase() + ' 文件')
    } catch {
      notify('导出失败，请重试或选择其他格式')
    }
  }
  useEffect(() => { document.title = sheet.name + ' · FlowKit' }, [sheet.name])
  useEffect(() => { if (renaming) title.current?.select() }, [renaming])
  useEffect(() => {
    function outside(e: PointerEvent) {
      const target = e.target as Element
      if (!target.closest('.popup-anchor')) setMenu(null)
      if (!target.closest('.sidebar, .sidebar-trigger')) closeMobile()
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') { setMenu(null); closeMobile() }
    }
    const small = window.matchMedia('(max-width: 899px)')
    const resize = () => setCollapsed(small.matches)
    small.addEventListener('change', resize)
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', escape)
    return () => {
      small.removeEventListener('change', resize)
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', escape)
    }
  }, [])
  return <div className="app">
    <header className="topbar">
      <Logo />
      <div className="header-divider" />
      <div className="popup-anchor document">
        {renaming ? <input className="title-input" aria-label="流程图名称" ref={title} defaultValue={sheet.name} maxLength={100}
          onBlur={e => {
            const name = e.target.value.trim()
            if (name && name !== sheet.name && !cancelName.current) dispatch({ type: 'change', graph: { name } })
            setRenaming(false)
          }}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Escape') { cancelName.current = true; e.currentTarget.blur() }
            if (e.key === 'Enter') e.currentTarget.blur()
          }} /> : <button className="doc-title" title="文件菜单 · 双击重命名" onDoubleClick={rename} onClick={() => toggle('document')}>
            <span>{sheet.name}</span><ChevronDown size={16} />
          </button>}
        {menu === 'document' && <DocumentMenu sheet={sheet} sheets={sheets} create={() => create()} rename={rename}
          pick={s => { dispatch({ type: 'open', id: s.id }); chooseTool('select') }}
          remove={s => { setDeleting(s); setMenu(null) }} duplicate={() => create({ ...sheet, name: sheet.name + ' 副本' })} upload={upload} />}
      </div>
      {saved ? <div className="save-state" title="流程图已自动保存在当前浏览器中"><CloudCheck size={17} /><span>已保存到本地</span></div>
        : <button className="save-state warning" onClick={() => runExport('json')} title="本地保存不可用，点击导出 JSON 源文件备份">
          <AlertCircle size={17} />未保存，点击备份</button>}
      <div className="header-actions">
        <button className="btn templates-button" title="模板库" aria-label="模板库" onClick={() => openDialog('templates')}>
          <LayoutTemplate size={17} /><span>模板库</span>
        </button>
        <button className="btn outlined" onClick={upload} aria-label="导入" title="导入 JSON 源文件"><FileUp size={17} /><span>导入</span></button>
        <input type="file" accept=".json,application/json" hidden ref={input} onChange={e => {
          const file = e.currentTarget.files?.[0]
          if (file) void importSheet(file)
          e.currentTarget.value = ''
        }} />
        <div className="popup-anchor">
          <button className="btn primary" onClick={() => toggle('export')} aria-label="导出" title="导出">
            <Download size={17} /><span>导出</span><ChevronDown size={14} />
          </button>
          {menu === 'export' && <ExportMenu run={runExport} blank={!sheet.nodes.length && !sheet.edges.length} />}
        </div>
      </div>
    </header>
    <div className="workspace">
      <Sidebar hidden={collapsed} collapse={() => setCollapsed(!collapsed)} openHelp={() => openDialog('shortcuts')} tool={tool}
        add={type => { addRef.current?.(type); closeMobile() }}
        dragStart={(e, type) => { e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData('application/x-flowkit', type) }} />
      <Canvas key={sheet.id} graph={sheet} change={graph => dispatch({ type: 'change', graph })}
        tool={tool} setTool={chooseTool} menu={menu} toggle={toggle} canUndo={canUndo} canRedo={canRedo}
        undo={() => dispatch({ type: 'undo' })} redo={() => dispatch({ type: 'redo' })} notify={notify}
        help={() => openDialog('shortcuts')} save={() => runExport('json')} addRef={addRef} clipboard={clipboard} modal={!!dialog || !!deleting} />
    </div>
    <DialogContent dialog={dialog} close={() => setDialog(null)} create={create} />
    {deleting && <Modal title="删除流程图" close={() => setDeleting(undefined)}>
      <p className="confirm-text">确定删除「{deleting.name}」吗？删除后将无法恢复。</p>
      <div className="confirm-actions">
        <button className="btn outlined" onClick={() => setDeleting(undefined)}>取消</button>
        <button className="btn destructive" onClick={() => { dispatch({ type: 'delete', id: deleting.id }); setDeleting(undefined) }}>删除</button>
      </div>
    </Modal>}
    {toast && <div className="toast" role="status">{toast}</div>}
  </div>
}

createRoot(document.getElementById('root')!).render(<App />)
