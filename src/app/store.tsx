// 全局共享状态：F 筛选 / S 选择 / H 主角 / C 对照 / hover / t 时间 / 场参数
// 见 docs/interaction_contract.md。所有分析模块经此联动。
import { createContext, useCallback, useContext, useMemo, useReducer, type ReactNode } from 'react'
import { applyFilter, DEFAULT_FILTER, type FilterState } from '../data/filters'
import type { StormDataset, StormMeta } from '../data/types'

export interface FieldState {
  variable: 'rh' | 'wind' | 't' | 'u' | 'v'
  level: number // hPa
  timestep: number // index into field manifest
  vectors: boolean
}

export interface AppState {
  F: FilterState
  S: string[] // 选择集（SID）
  H: string // 主角
  C: string // 对照
  hover: string | null
  t: number | null // 事件时间（相对主角起点小时；null=未启用）
  field: FieldState
  past: { F: FilterState; S: string[] }[]
}

export type Action =
  | { type: 'filter'; patch: Partial<FilterState> }
  | { type: 'select'; sids: string[]; mode: 'set' | 'add' | 'toggle' }
  | { type: 'clearSelection' }
  | { type: 'focus'; sid: string }
  | { type: 'compare'; sid: string }
  | { type: 'hover'; sid: string | null }
  | { type: 'time'; t: number | null }
  | { type: 'field'; patch: Partial<FieldState> }
  | { type: 'undo' }
  | { type: 'resetFilters' }
  | { type: 'resetAll'; protagonist: string }

function pushPast(state: AppState): AppState['past'] {
  const snap = { F: state.F, S: state.S }
  return [...state.past.slice(-19), snap]
}

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'filter':
      return { ...state, past: pushPast(state), F: { ...state.F, ...action.patch } }
    case 'select': {
      let S: string[]
      if (action.mode === 'set') S = action.sids
      else if (action.mode === 'add') S = [...new Set([...state.S, ...action.sids])]
      else {
        const set = new Set(state.S)
        for (const s of action.sids) set.has(s) ? set.delete(s) : set.add(s)
        S = [...set]
      }
      return { ...state, past: pushPast(state), S }
    }
    case 'clearSelection':
      return { ...state, past: pushPast(state), S: [] }
    case 'focus':
      return { ...state, H: action.sid }
    case 'compare':
      return { ...state, C: action.sid }
    case 'hover':
      return { ...state, hover: action.sid }
    case 'time':
      return { ...state, t: action.t }
    case 'field':
      return { ...state, field: { ...state.field, ...action.patch } }
    case 'undo': {
      const prev = state.past[state.past.length - 1]
      if (!prev) return state
      return { ...state, F: prev.F, S: prev.S, past: state.past.slice(0, -1) }
    }
    case 'resetFilters':
      return { ...state, past: pushPast(state), F: { ...DEFAULT_FILTER } }
    case 'resetAll':
      return {
        ...state,
        past: pushPast(state),
        F: { ...DEFAULT_FILTER },
        S: [],
        H: action.protagonist,
        t: null,
        hover: null,
      }
    default:
      return state
  }
}

interface StoreValue {
  state: AppState
  dispatch: React.Dispatch<Action>
  filtered: StormMeta[]
  bySid: Map<string, StormMeta>
  selectionActive: boolean
}

const StoreCtx = createContext<StoreValue | null>(null)

export function StoreProvider({ data, children }: { data: StormDataset; children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, {
    F: { ...DEFAULT_FILTER },
    S: [],
    H: data.protagonist.sid ?? data.storms[0]?.sid ?? '',
    C: data.storms.find((m) => m.sid !== data.protagonist.sid)?.sid ?? data.protagonist.sid ?? '',
    hover: null,
    t: null,
    field: { variable: 'wind', level: 850, timestep: 0, vectors: false },
    past: [],
  })
  const bySid = useMemo(() => new Map(data.storms.map((m) => [m.sid, m])), [data])
  const filtered = useMemo(() => applyFilter(data.storms, state.F), [data, state.F])
  const value = useMemo<StoreValue>(
    () => ({ state, dispatch, filtered, bySid, selectionActive: state.S.length > 0 }),
    [state, filtered, bySid],
  )
  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>
}

export function useStore(): StoreValue {
  const v = useContext(StoreCtx)
  if (!v) throw new Error('useStore must be inside StoreProvider')
  return v
}

/** 当前应高亮的集合：有选择集用 S，否则用筛选集 F。 */
export function useActiveSids(): Set<string> {
  const { state, filtered } = useStore()
  return useMemo(() => new Set(state.S.length ? state.S : filtered.map((m) => m.sid)), [state.S, filtered])
}

export function useDispatch() {
  return useStore().dispatch
}

export function useStableDispatch() {
  const { dispatch } = useStore()
  return useCallback(dispatch, [dispatch])
}