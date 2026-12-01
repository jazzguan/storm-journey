import { useEffect, useState } from 'react'
import type { StormDataset } from './types'

export type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: StormDataset }

const DATA_URL = `${import.meta.env.BASE_URL}data/storms.json`
const COAST_URL = `${import.meta.env.BASE_URL}data/ne_50m_land.geojson`

function validate(d: StormDataset): string | null {
  if (!d || typeof d !== 'object') return '数据文件格式不正确'
  if (!Array.isArray(d.storms) || d.storms.length === 0) return '数据文件中没有风暴记录'
  if (!d.tracks || typeof d.tracks !== 'object') return '数据文件缺少轨迹（tracks）'
  for (const s of d.storms.slice(0, 50)) {
    const tr = d.tracks[s.sid]
    if (!tr) return `风暴 ${s.sid} 缺少轨迹数据`
    const n = s.n
    if (tr.lat.length !== n || tr.lon.length !== n || tr.t.length !== n || tr.cma.length !== n) {
      return `风暴 ${s.sid} 的轨迹数组长度不一致`
    }
  }
  return null
}

export function useStormData(): LoadState {
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        const res = await fetch(DATA_URL)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const json = (await res.json()) as StormDataset
        const err = validate(json)
        if (err) throw new Error(err)
        if (!cancelled) setState({ status: 'ready', data: json })
      } catch (e) {
        if (!cancelled) setState({ status: 'error', message: e instanceof Error ? e.message : String(e) })
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [])
  return state
}

export interface GeoFeature {
  type: 'Feature'
  properties: Record<string, unknown>
  geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: number[][][] | number[][][][] }
}

export function useCoastline(): { status: 'loading' | 'error' | 'ready'; features: GeoFeature[] } {
  const [state, setState] = useState<{ status: 'loading' | 'error' | 'ready'; features: GeoFeature[] }>({
    status: 'loading',
    features: [],
  })
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        const res = await fetch(COAST_URL)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const json = (await res.json()) as { features?: GeoFeature[] }
        if (!cancelled) setState({ status: 'ready', features: json.features ?? [] })
      } catch {
        if (!cancelled) setState({ status: 'error', features: [] })
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [])
  return state
}
