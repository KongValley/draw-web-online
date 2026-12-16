import { useEffect, useReducer, useRef, useState } from 'react'
import { loadWorkspace, storageKey, type Workspace } from './files'
import { uid, type Sheet, type Diagram } from './model'

type History = { past: Sheet[]; future: Sheet[] }
type State = Workspace & { history: Record<string, History>; readable: boolean }
type Action =
  | { type: 'change'; graph: Diagram | { name: string } }
  | { type: 'create'; sheet: Sheet }
  | { type: 'delete' | 'open'; id: string }
  | { type: 'undo' | 'redo' }

const blankHistory: History = { past: [], future: [] }
function current(state: State) {
  return state.sheets.find(s => s.id === state.active)!
}
function reduce(state: State, action: Action): State {
  const { sheets, active, history } = state
  if (action.type === 'create') {
    const sheet = { ...action.sheet, id: uid() }
    return { ...state, sheets: [sheet, ...sheets], active: sheet.id }
  }
  if (action.type === 'open') return { ...state, active: action.id }
  if (action.type === 'delete') {
    const rest = sheets.filter(s => s.id !== action.id)
    if (!rest.length) return state
    const next = { ...history }
    delete next[action.id]
    return { ...state, sheets: rest, active: active === action.id ? rest[0].id : active, history: next }
  }
  const { past, future } = history[active] || blankHistory
  const sheet = current(state)
  let next: Sheet
  let stack: History
  if (action.type === 'undo') {
    if (!past.length) return state
    next = past.at(-1)!
    stack = { past: past.slice(0, -1), future: [...future, sheet] }
  } else if (action.type === 'redo') {
    if (!future.length) return state
    next = future.at(-1)!
    stack = { past: [...past, sheet], future: future.slice(0, -1) }
  } else if (action.type === 'change') {
    next = { ...sheet, ...action.graph, id: sheet.id }
    stack = { past: [...past.slice(-99), sheet], future: [] }
  } else return state
  return { ...state, sheets: sheets.map(s => s.id === active ? next : s), history: { ...history, [active]: stack } }
}
export function useWorkspace() {
  const [state, dispatch] = useReducer(reduce, null, () => {
    const { workspace, readable } = loadWorkspace()
    return { ...workspace, history: {}, readable } as State
  })
  const [saved, setSaved] = useState(state.readable)
  const { sheets, active, readable } = state
  const previous = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (!readable) return
    try {
      const disk = localStorage.getItem(storageKey)
      if (previous.current !== undefined && previous.current !== disk) {
        setSaved(false)
        return
      }
      const value = JSON.stringify({ sheets, active })
      localStorage.setItem(storageKey, value)
      previous.current = value
      setSaved(true)
    } catch {
      setSaved(false)
    }
  }, [sheets, active, readable])
  useEffect(() => {
    const changed = (e: StorageEvent) => {
      if ((e.key === storageKey || e.key === null) && e.newValue !== previous.current) setSaved(false)
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
  const sheet = current(state)
  const history = state.history[active] || blankHistory
  return { sheet, sheets, saved, canUndo: !!history.past.length, canRedo: !!history.future.length, dispatch }
}
