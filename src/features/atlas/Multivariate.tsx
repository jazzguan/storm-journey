// M2 多变量实验室：平行坐标（轴刷选）+ 相关热图 + 散点联动。
// 选择集 S 经共享状态驱动其它模块。每轴显示有效/缺失数与单位。
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore, useActiveSids } from '../../app/store'
import { FEATURE_DEFS, pearson, type StormFeatures } from '../../data/features'
import { catColor } from '../../data/types'
import { useSize } from '../../components/ui'

const PAD = { l: 56, r: 24, t: 30, b: 46 }

export function Multivariate({ features }: { features: StormFeatures[] }) {
  const { state, dispatch, filtered, bySid } = useStore()
  const active = useActiveSids()
  const [ref, size] = useSize<HTMLDivElement>()
  const [brushes, setBrushes] = useState<Record<string, [number, number] | null>>({})
  const [pair, setPair] = useState<[number, number]>([2, 1]) // peak vs length
  const dragAxis = useRef<{ key: string; startY: number } | null>(null)

  const featBySid = useMemo(() => new Map(features.map((f) => [f.sid, f])), [features])
  const rows = useMemo(() => filtered.map((m) => featBySid.get(m.sid)).filter(Boolean) as StormFeatures[], [filtered, featBySid])

  // 每轴范围（基于筛选集）
  const axes = useMemo(() => FEATURE_DEFS.map((def, j) => {
    const vals = rows.map((r) => r.values[j]).filter((v): v is number => v !== null)
    const lo = vals.length ? Math.min(...vals) : 0
    const hi = vals.length ? Math.max(...vals) : 1
    return { def, j, lo, hi: hi === lo ? lo + 1 : hi, valid: vals.length, missing: rows.length - vals.length }
  }), [rows])

  const W = size.w
  const H = 320
  const innerW = Math.max(10, W - PAD.l - PAD.r)
  const innerH = H - PAD.t - PAD.b
  const axisX = (j: number) => PAD.l + (innerW * j) / (FEATURE_DEFS.length - 1)
  const yOf = (j: number, v: number) => {
    const a = axes[j]
    return PAD.t + innerH - ((v - a.lo) / (a.hi - a.lo)) * innerH
  }

  // 刷选 → 选择集
  useEffect(() => {
    const activeBrushes = Object.entries(brushes).filter(([, b]) => b) as [string, [number, number]][]
    if (!activeBrushes.length) return
    const sids = rows.filter((r) => activeBrushes.every(([key, [lo, hi]]) => {
      const j = FEATURE_DEFS.findIndex((f) => f.key === key)
      const v = r.values[j]
      return v !== null && v >= lo && v <= hi
    })).map((r) => r.sid)
    dispatch({ type: 'select', sids, mode: 'set' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brushes])

  // 绘制平行坐标
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = canvasRef.current
    if (!cv || !W) return
    const dpr = Math.min(2, devicePixelRatio || 1)
    cv.width = W * dpr
    cv.height = H * dpr
    const ctx = cv.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)
    const draw = (r: StormFeatures, highlight: boolean) => {
      const m = bySid.get(r.sid)
      ctx.beginPath()
      let started = false
      for (let j = 0; j < FEATURE_DEFS.length; j++) {
        const v = r.values[j]
        if (v === null) { started = false; continue }
        const x = axisX(j)
        const y = yOf(j, v)
        if (!started) { ctx.moveTo(x, y); started = true } else ctx.lineTo(x, y)
      }
      ctx.strokeStyle = highlight ? (m ? catColor(m.maxCat) : '#8fe3d8') : 'rgba(120,150,170,0.10)'
      ctx.lineWidth = highlight ? 1.3 : 0.6
      ctx.globalAlpha = highlight ? 0.85 : 1
      ctx.stroke()
    }
    // 背景：非活跃
    for (const r of rows) if (!active.has(r.sid)) draw(r, false)
    // 前景：活跃
    ctx.globalAlpha = 1
    for (const r of rows) if (active.has(r.sid)) draw(r, true)
    // 主角加粗
    const pro = featBySid.get(state.H)
    if (pro) {
      ctx.beginPath()
      let started = false
      for (let j = 0; j < FEATURE_DEFS.length; j++) {
        const v = pro.values[j]
        if (v === null) { started = false; continue }
        const x = axisX(j); const y = yOf(j, v)
        if (!started) { ctx.moveTo(x, y); started = true } else ctx.lineTo(x, y)
      }
      ctx.strokeStyle = '#f2c97d'; ctx.lineWidth = 2.2; ctx.stroke()
    }
  }, [rows, active, W, axes, bySid, state.H, featBySid])

  const onPointerDown = (e: React.PointerEvent, key: string) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const y = e.clientY - rect.top
    const j = FEATURE_DEFS.findIndex((f) => f.key === key)
    const a = axes[j]
    const val = a.lo + (1 - (y - PAD.t) / innerH) * (a.hi - a.lo)
    dragAxis.current = { key, startY: val }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    setBrushes((b) => ({ ...b, [key]: [val, val] }))
  }
  const onPointerMove = (e: React.PointerEvent, key: string) => {
    if (!dragAxis.current || dragAxis.current.key !== key) return
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const y = e.clientY - rect.top
    const j = FEATURE_DEFS.findIndex((f) => f.key === key)
    const a = axes[j]
    const val = a.lo + (1 - (y - PAD.t) / innerH) * (a.hi - a.lo)
    const lo = Math.min(dragAxis.current.startY, val)
    const hi = Math.max(dragAxis.current.startY, val)
    setBrushes((b) => ({ ...b, [key]: [lo, hi] }))
  }
  const onPointerUp = () => { dragAxis.current = null }

  // 相关热图
  const corr = useMemo(() => {
    const cols = FEATURE_DEFS.map((_, j) => rows.map((r) => r.values[j]))
    return FEATURE_DEFS.map((_, i) => FEATURE_DEFS.map((_, j) => pearson(cols[i], cols[j])))
  }, [rows])

  const selCount = state.S.length
  const clearBrush = () => { setBrushes({}); dispatch({ type: 'clearSelection' }) }

  return (
    <div className="mv">
      <div className="mv-head">
        <div>
          <h3>多变量实验室 <span className="mv-en">PARALLEL COORDINATES</span></h3>
          <p className="mv-sub">在任意轴上纵向拖动刷选区间，多轴取交集 → 选择集 S 联动全部模块。当前筛选 {rows.length} 场，选中 {selCount} 场。</p>
        </div>
        <div className="mv-actions">
          {selCount > 0 && <button className="btn btn-ghost btn-sm" onClick={clearBrush}>清除刷选</button>}
          <button className="btn btn-ghost btn-sm" onClick={() => dispatch({ type: 'undo' })}>撤销</button>
        </div>
      </div>

      <div className="mv-pc" ref={ref} style={{ position: 'relative', height: H }}>
        <canvas ref={canvasRef} style={{ width: W, height: H, display: 'block' }} />
        <svg width={W} height={H} style={{ position: 'absolute', inset: 0 }}>
          {axes.map((a, j) => {
            const x = axisX(j)
            const b = brushes[a.def.key]
            return (
              <g key={a.def.key}>
                <line x1={x} y1={PAD.t} x2={x} y2={PAD.t + innerH} stroke="rgba(150,180,200,0.35)" strokeWidth={1} />
                <text x={x} y={PAD.t - 14} textAnchor="middle" className="pc-axis-label">{a.def.label}</text>
                <text x={x} y={PAD.t - 3} textAnchor="middle" className="pc-axis-unit">{a.def.unit} · 缺{a.missing}</text>
                <text x={x} y={PAD.t + innerH + 14} textAnchor="middle" className="pc-tick">{a.hi.toFixed(a.def.key === 'coverage' ? 0 : 1)}</text>
                <text x={x} y={PAD.t + innerH + 26} textAnchor="middle" className="pc-tick">{a.lo.toFixed(a.def.key === 'coverage' ? 0 : 1)}</text>
                {b && (
                  <rect x={x - 9} y={yOf(j, b[1])} width={18} height={Math.max(2, yOf(j, b[0]) - yOf(j, b[1]))}
                    fill="rgba(143,227,216,0.22)" stroke="#8fe3d8" strokeWidth={1} rx={2} />
                )}
                <rect x={x - 11} y={PAD.t} width={22} height={innerH} fill="transparent" style={{ cursor: 'ns-resize' }}
                  onPointerDown={(e) => onPointerDown(e, a.def.key)}
                  onPointerMove={(e) => onPointerMove(e, a.def.key)}
                  onPointerUp={onPointerUp} />
              </g>
            )
          })}
        </svg>
      </div>

      <div className="mv-grid">
        <div className="mv-corr">
          <h4>相关热图 <span className="mv-en">PEARSON r</span></h4>
          <CorrHeatmap corr={corr} onPick={(i, j) => setPair([i, j])} pair={pair} />
          <p className="mv-note">点击单元格切换右侧散点变量对；r 基于成对完整样本，样本量见 tooltip。相关≠因果。</p>
        </div>
        <div className="mv-scatter">
          <h4>{FEATURE_DEFS[pair[0]].label} × {FEATURE_DEFS[pair[1]].label}</h4>
          <ScatterPair rows={rows} pair={pair} active={active} bySid={bySid} protagonist={state.H} />
        </div>
      </div>
    </div>
  )
}

function CorrHeatmap({ corr, onPick, pair }: { corr: { r: number | null; n: number }[][]; onPick: (i: number, j: number) => void; pair: [number, number] }) {
  const n = FEATURE_DEFS.length
  const cell = 34
  const lab = 92
  const W = lab + n * cell
  const H = lab + n * cell
  const color = (r: number | null) => {
    if (r === null) return 'rgba(120,140,160,0.15)'
    // 发散：负=蓝 正=暖
    const t = Math.abs(r)
    return r >= 0 ? `rgba(239,154,109,${0.15 + t * 0.8})` : `rgba(127,182,217,${0.15 + t * 0.8})`
  }
  return (
    <svg width={W} height={H} className="corr-svg">
      {FEATURE_DEFS.map((f, i) => (
        <text key={'r' + i} x={lab - 6} y={lab + i * cell + cell / 2 + 3} textAnchor="end" className="corr-label">{f.label}</text>
      ))}
      {FEATURE_DEFS.map((f, j) => (
        <text key={'c' + j} x={lab + j * cell + cell / 2} y={lab - 8} textAnchor="middle" className="corr-label" transform={`rotate(-35 ${lab + j * cell + cell / 2} ${lab - 8})`}>{f.label}</text>
      ))}
      {corr.map((row, i) => row.map((c, j) => {
        const sel = (pair[0] === i && pair[1] === j) || (pair[0] === j && pair[1] === i)
        return (
          <g key={`${i}-${j}`} onClick={() => i !== j && onPick(i, j)} style={{ cursor: i !== j ? 'pointer' : 'default' }}>
            <rect x={lab + j * cell} y={lab + i * cell} width={cell - 2} height={cell - 2} fill={color(c.r)} rx={3}
              stroke={sel ? '#8fe3d8' : 'transparent'} strokeWidth={1.5} />
            <text x={lab + j * cell + cell / 2 - 1} y={lab + i * cell + cell / 2 + 3} textAnchor="middle" className="corr-val">
              {c.r === null ? '·' : c.r.toFixed(2)}
            </text>
            <title>{FEATURE_DEFS[i].label} × {FEATURE_DEFS[j].label}: r={c.r?.toFixed(3) ?? '—'}, n={c.n}</title>
          </g>
        )
      }))}
    </svg>
  )
}

function ScatterPair({ rows, pair, active, bySid, protagonist }: {
  rows: StormFeatures[]; pair: [number, number]; active: Set<string>
  bySid: Map<string, import('../../data/types').StormMeta>; protagonist: string
}) {
  const [ref, size] = useSize<HTMLDivElement>()
  const cv = useRef<HTMLCanvasElement>(null)
  const W = size.w
  const H = 260
  const P = { l: 48, r: 16, t: 12, b: 34 }
  useEffect(() => {
    const c = cv.current
    if (!c || !W) return
    const dpr = Math.min(2, devicePixelRatio || 1)
    c.width = W * dpr; c.height = H * dpr
    const ctx = c.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)
    const [ix, iy] = pair
    const pts = rows.map((r) => ({ sid: r.sid, x: r.values[ix], y: r.values[iy] })).filter((p) => p.x !== null && p.y !== null) as { sid: string; x: number; y: number }[]
    if (!pts.length) return
    const xs = pts.map((p) => p.x); const ys = pts.map((p) => p.y)
    const xlo = Math.min(...xs); const xhi = Math.max(...xs); const ylo = Math.min(...ys); const yhi = Math.max(...ys)
    const sx = (v: number) => P.l + ((v - xlo) / (xhi - xlo || 1)) * (W - P.l - P.r)
    const sy = (v: number) => P.t + (1 - (v - ylo) / (yhi - ylo || 1)) * (H - P.t - P.b)
    ctx.strokeStyle = 'rgba(150,180,200,0.25)'
    ctx.strokeRect(P.l, P.t, W - P.l - P.r, H - P.t - P.b)
    for (const p of pts) {
      const on = active.has(p.sid)
      const m = bySid.get(p.sid)
      ctx.beginPath()
      ctx.arc(sx(p.x), sy(p.y), p.sid === protagonist ? 5 : on ? 3 : 2, 0, Math.PI * 2)
      ctx.fillStyle = p.sid === protagonist ? '#f2c97d' : on ? (m ? catColor(m.maxCat) : '#8fe3d8') : 'rgba(120,150,170,0.18)'
      ctx.fill()
    }
    ctx.fillStyle = 'rgba(180,200,215,0.7)'
    ctx.font = '10px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(`${FEATURE_DEFS[ix].label} (${FEATURE_DEFS[ix].unit})`, (P.l + W - P.r) / 2, H - 8)
    ctx.save(); ctx.translate(12, (P.t + H - P.b) / 2); ctx.rotate(-Math.PI / 2)
    ctx.fillText(`${FEATURE_DEFS[iy].label} (${FEATURE_DEFS[iy].unit})`, 0, 0); ctx.restore()
  }, [rows, pair, active, W, bySid, protagonist])
  return <div ref={ref} style={{ height: H }}><canvas ref={cv} style={{ width: W, height: H }} /></div>
}