// M6 二维场实验室：真实 ERA5 标量场填色 + 探针回查 + 矢量箭头 + 时间/气压层/变量控制。
// 色带为顺序感知色带（见 docs/methods.md）；缺测(NaN)透明；地下层已掩膜。
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../../app/store'
import { loadFieldManifest, loadFieldTimestep, slice2D, type FieldManifest, type FieldData } from '../../data/fields'
import { useSize } from '../../components/ui'
import { fitBounds, lonLatToPixel, pixelToLonLat, type Bounds } from '../map/projection'
import type { GeoFeature } from '../../data/load'

const BOUNDS: Bounds = { minLon: 108, maxLon: 140, minLat: 10, maxLat: 48 }
const LEVELS = [1000, 925, 850, 700, 600, 500, 400, 300, 250, 200]
const VARS: { id: 'wind' | 'rh' | 't'; label: string; unit: string }[] = [
  { id: 'wind', label: '风速', unit: 'm/s' },
  { id: 'rh', label: '相对湿度', unit: '%' },
  { id: 't', label: '温度', unit: 'K' },
]

// 顺序色带（深→亮），分段线性；RH 0–100，wind 0–50，t 200–310
function ramp(stops: [number, number, number][], t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(x))
  const f = x - i
  const a = stops[i]
  const b = stops[i + 1]
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]
}
// 感知均匀色带（OKLCH 亮度单调递增，色盲安全）：风速=inferno，温度=cividis，相对湿度=单调暖→冷
const WIND_STOPS: [number, number, number][] = [[8, 8, 20], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]]
const RH_STOPS: [number, number, number][] = [[40, 30, 24], [96, 78, 48], [120, 120, 70], [70, 140, 110], [40, 130, 170], [90, 170, 220], [200, 230, 250]]
const T_STOPS: [number, number, number][] = [[0, 32, 76], [0, 52, 110], [68, 75, 106], [121, 99, 106], [176, 126, 99], [232, 158, 82], [253, 199, 60], [253, 243, 93]]

export function Field2d({ features }: { features: GeoFeature[] }) {
  const { state, dispatch } = useStore()
  const [man, setMan] = useState<FieldManifest | null>(null)
  const [data, setData] = useState<FieldData | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [probe, setProbe] = useState<{ i: number; j: number; val: number } | null>(null)
  const [ref, size] = useSize<HTMLDivElement>()
  const cv = useRef<HTMLCanvasElement>(null)
  const W = size.w || 700
  const H = 460

  useEffect(() => {
    loadFieldManifest().then(setMan).catch((e) => setErr(String(e)))
  }, [])
  useEffect(() => {
    if (!man) return
    const ts = man.timesteps[state.field.timestep] ?? man.timesteps[0]
    loadFieldTimestep(man, ts.tag).then(setData).catch((e) => setErr(String(e)))
  }, [man, state.field.timestep])

  const view = useMemo(() => fitBounds(BOUNDS, { width: W, height: H }, 16, 16), [W])
  const variable = state.field.variable
  const level = state.field.level

  const slice = useMemo(() => {
    if (!man || !data) return null
    if (variable === 'rh') {
      // rh 用全部 37 层中匹配 level（若不在 37 层则取最近）
      const li = man.axes.level_hPa.indexOf(level)
      const useLevel = li >= 0 ? level : man.axes.level_hPa.reduce((best, p) => Math.abs(p - level) < Math.abs(best - level) ? p : best, 1000)
      return slice2D(man, data, 'rh', useLevel)
    }
    return slice2D(man, data, variable, level)
  }, [man, data, variable, level])

  const range = variable === 'wind' ? [0, 50] : variable === 'rh' ? [0, 100] : [200, 310]
  const stops = variable === 'wind' ? WIND_STOPS : variable === 'rh' ? RH_STOPS : T_STOPS

  // 绘制
  useEffect(() => {
    const c = cv.current
    if (!c || !man || !slice) return
    const dpr = Math.min(2, devicePixelRatio || 1)
    c.width = W * dpr
    c.height = H * dpr
    const ctx = c.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#071525'
    ctx.fillRect(0, 0, W, H)
    const { grid, nlat, nlon } = slice
    const lat = man.axes.lat
    const lon = man.axes.lon
    // 每个格点画矩形（lat 降序）
    for (let i = 0; i < nlat; i++) {
      for (let j = 0; j < nlon; j++) {
        const v = grid[i * nlon + j]
        if (Number.isNaN(v)) continue
        const [x0, y0] = lonLatToPixel(view, { width: W, height: H }, lon[j] - 0.125, lat[i] + 0.125)
        const [x1, y1] = lonLatToPixel(view, { width: W, height: H }, lon[j] + 0.125, lat[i] - 0.125)
        const t = (v - range[0]) / (range[1] - range[0])
        const [r, g, b] = ramp(stops, t)
        ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`
        ctx.fillRect(x0, y0, Math.max(1, x1 - x0 + 0.5), Math.max(1, y1 - y0 + 0.5))
      }
    }
    // 海岸线
    ctx.strokeStyle = 'rgba(233,241,248,0.55)'
    ctx.lineWidth = 0.8
    for (const f of features) {
      const g = f.geometry
      const rings = g.type === 'Polygon' ? [g.coordinates as number[][][]] : (g.coordinates as number[][][][])
      for (const poly of rings) for (const ring of poly) {
        ctx.beginPath()
        ring.forEach(([lo, la], k) => {
          const [x, y] = lonLatToPixel(view, { width: W, height: H }, lo, la)
          k === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)
        })
        ctx.stroke()
      }
    }
    // 矢量箭头（u/v 选定层）
    if (state.field.vectors && data && variable !== 't') {
      const sel = man.axes.selectedLevels_hPa.indexOf(level)
      if (sel >= 0) {
        const u = data.u
        const v = data.v
        const off = sel * nlat * nlon
        ctx.strokeStyle = 'rgba(255,255,255,0.7)'
        ctx.lineWidth = 0.8
        for (let i = 2; i < nlat; i += 5) {
          for (let j = 2; j < nlon; j += 5) {
            const uu = u[off + i * nlon + j]
            const vv = v[off + i * nlon + j]
            if (Number.isNaN(uu) || Number.isNaN(vv)) continue
            const [x, y] = lonLatToPixel(view, { width: W, height: H }, lon[j], lat[i])
            const sp = Math.hypot(uu, vv)
            const len = Math.min(14, 2 + sp * 0.4)
            const dx = (uu / (sp || 1)) * len
            const dy = (-vv / (sp || 1)) * len
            ctx.beginPath()
            ctx.moveTo(x - dx / 2, y - dy / 2)
            ctx.lineTo(x + dx / 2, y + dy / 2)
            ctx.stroke()
          }
        }
      }
    }
    // 探针
    if (probe) {
      const [x, y] = lonLatToPixel(view, { width: W, height: H }, lon[probe.j], lat[probe.i])
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 1
      ctx.beginPath(); ctx.moveTo(x - 7, y); ctx.lineTo(x + 7, y); ctx.moveTo(x, y - 7); ctx.lineTo(x, y + 7); ctx.stroke()
    }
  }, [man, slice, W, features, view, state.field.vectors, data, level, variable, probe, range, stops])

  const onMove = (e: React.MouseEvent) => {
    if (!man || !slice) return
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const mx = e.clientX - rect.left
    const my = e.clientY - rect.top
    const { lon, lat } = pixelToLonLat(view, { width: W, height: H }, mx, my)
    const lat0 = man.axes.lat[0]
    const lon0 = man.axes.lon[0]
    const j = Math.round((lon - lon0) / 0.25)
    const i = Math.round((lat0 - lat) / 0.25)
    if (i >= 0 && i < slice.nlat && j >= 0 && j < slice.nlon) {
      setProbe({ i, j, val: slice.grid[i * slice.nlon + j] })
    } else setProbe(null)
  }

  const ts = man?.timesteps[state.field.timestep] ?? man?.timesteps[0]
  const unit = VARS.find((v) => v.id === variable)?.unit ?? ''

  return (
    <div className="field2d">
      <div className="mv-head">
        <div>
          <h3>二维场实验室 <span className="mv-en">ERA5 · 0.25°</span></h3>
          <p className="mv-sub">真实 ERA5 压力层格点场（相对湿度由 q/T/p 按 ECMWF 公式计算）。移动鼠标探针回查格点值；切换变量、气压层与时间。缺测与地下层透明。</p>
        </div>
      </div>
      {err && <p className="mv-note" style={{ color: 'var(--danger)' }}>场数据加载失败：{err}</p>}
      <div className="field-controls">
        <div className="field-ctrl">
          {VARS.map((v) => (
            <button key={v.id} className={`chip ${variable === v.id ? 'on' : ''}`} onClick={() => dispatch({ type: 'field', patch: { variable: v.id } })}>{v.label}</button>
          ))}
        </div>
        <label className="field-ctrl">
          <span>气压层</span>
          <select className="atlas-num" value={level} onChange={(e) => dispatch({ type: 'field', patch: { level: +e.target.value } })}>
            {LEVELS.map((p) => <option key={p} value={p}>{p} hPa</option>)}
          </select>
        </label>
        <label className="field-ctrl atlas-check">
          <input type="checkbox" checked={state.field.vectors} onChange={(e) => dispatch({ type: 'field', patch: { vectors: e.target.checked } })} />
          <span>风矢量</span>
        </label>
        {ts && <span className="field-time num">{ts.time.replace('T', ' ').replace(':00:00Z', ' UTC')}</span>}
      </div>
      <div ref={ref} className="field-map" style={{ height: H }}>
        <canvas ref={cv} style={{ width: W, height: H, cursor: 'crosshair' }} onMouseMove={onMove} onMouseLeave={() => setProbe(null)} />
        {probe && man && (
          <div className="field-probe">
            <b className="num">{Number.isNaN(probe.val) ? '缺测/地下' : `${probe.val.toFixed(1)} ${unit}`}</b>
            <span>{man.axes.lat[probe.i].toFixed(2)}°N, {man.axes.lon[probe.j].toFixed(2)}°E · {level} hPa</span>
          </div>
        )}
        <div className="field-legend">
          <span>{range[0]}</span>
          <div className="field-legend-bar" style={{ background: `linear-gradient(90deg, ${stops.map((s) => `rgb(${s[0]},${s[1]},${s[2]})`).join(',')})` }} />
          <span>{range[1]} {unit}</span>
        </div>
      </div>
      {man && (
        <div className="field-time-slider">
          <span className="mv-note">时间（6h 间隔，{man.timesteps.length} 时次）</span>
          <input type="range" min={0} max={man.timesteps.length - 1} value={state.field.timestep}
            onChange={(e) => dispatch({ type: 'field', patch: { timestep: +e.target.value } })} />
          <div className="field-time-ticks">
            {man.timesteps.map((t, i) => (
              <button key={t.tag} className={`field-tick ${i === state.field.timestep ? 'on' : ''} ${t.demo ? 'demo' : ''}`}
                onClick={() => dispatch({ type: 'field', patch: { timestep: i } })} title={t.time}>
                {t.time.slice(5, 10).replace('-', '/')}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}