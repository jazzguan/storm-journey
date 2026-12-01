import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CATEGORY_DEFS, KT2MS, catColor, catLabel, type StormTrack } from '../../data/types'

interface Props {
  track: StormTrack
  /** 已播放到的分数索引；null 表示全部 */
  upto?: number | null
  /** 当前高亮索引 */
  current?: number | null
  /** 关键节点索引 */
  marks?: { idx: number; label?: string; color?: string }[]
  onHover?: (idx: number | null) => void
  onSeek?: (idx: number) => void
  /** 是否绘制气压虚线 */
  showPressure?: boolean
  height?: number
  compact?: boolean
  ariaLabel?: string
  /** 对齐模式（比较视图）：hours=距首条记录小时数；absolute=绝对时间（ms） */
  xMode?: 'hours' | 'absolute'
  /** 绝对模式下 x 轴范围（ms） */
  xDomain?: [number, number]
  /** 绝对模式下的时间起点（ms） */
  startMs?: number
  /** 曲线颜色覆盖（比较视图区分 A/B） */
  lineColor?: string
  /** 线型：实线 / 虚线（比较视图区分，不只依赖颜色） */
  dashed?: boolean
  className?: string
}

const PAD = { left: 44, right: 58, top: 24, bottom: 30 }

export default function IntensityChart(p: Props) {
  const {
    track,
    upto = null,
    current = null,
    marks = [],
    onHover,
    onSeek,
    showPressure = true,
    height = 200,
    compact = false,
    ariaLabel,
    xMode = 'hours',
    xDomain,
    startMs,
    lineColor,
    dashed = false,
    className,
  } = p
  const wrapRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  useLayoutEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      const w = entries[0].contentRect.width
      if (w > 10) setWidth(w)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const n = track.t.length
  const t = track.t
  const tEnd = t[n - 1] ?? 1

  // x 轴
  let x0 = 0
  let x1 = tEnd
  if (xMode === 'absolute' && xDomain) {
    const s = startMs ?? 0
    x0 = (xDomain[0] - s) / 3600000
    x1 = (xDomain[1] - s) / 3600000
  }
  const xScale = (hours: number) => PAD.left + ((hours - x0) / Math.max(1e-9, x1 - x0)) * (width - PAD.left - PAD.right)

  // y 轴（风速 m/s）
  const msVals = track.cma.map((v) => (v === null ? null : v * KT2MS))
  const maxMs = msVals.reduce<number>((m, v) => (v !== null && v > m ? v : m), 0)
  const yMax = Math.max(20, Math.ceil((maxMs * 1.15) / 10) * 10)
  const yScale = (ms: number) => PAD.top + (1 - ms / yMax) * (height - PAD.top - PAD.bottom)
  const presVals = track.cmaPres.filter((v): v is number => v !== null)
  const pMin = presVals.length ? Math.floor(Math.min(...presVals) / 10) * 10 - 10 : 880
  const pMax = presVals.length ? Math.ceil(Math.max(...presVals) / 10) * 10 + 10 : 1020
  const pScale = (hpa: number) => PAD.top + ((hpa - pMin) / Math.max(1, pMax - pMin)) * (height - PAD.top - PAD.bottom)

  const uptoIdx = upto === null ? n - 1 : Math.max(0, Math.min(n - 1, upto))

  const buildPath = (vals: (number | null)[], scale: (v: number) => number, limit: number): string => {
    let d = ''
    let pen = false
    for (let i = 0; i < n; i++) {
      if (i > limit) break
      const v = vals[i]
      if (v === null) {
        pen = false
        continue
      }
      const x = xScale(t[i])
      const y = scale(v)
      if (!pen) {
        d += `M${x.toFixed(1)},${y.toFixed(1)}`
        pen = true
      } else d += `L${x.toFixed(1)},${y.toFixed(1)}`
      // 末尾若为分数索引，补插值点
      if (i === Math.floor(limit) && limit > i && i + 1 < n) {
        const f = limit - i
        const nv = vals[i + 1]
        if (nv !== null) {
          const iv = v + (nv - v) * f
          d += `L${xScale(t[i] + (t[i + 1] - t[i]) * f).toFixed(1)},${scale(iv).toFixed(1)}`
        }
      }
    }
    return d
  }

  const windPathAll = buildPath(msVals, yScale, n - 1)
  const windPathPlayed = buildPath(msVals, yScale, uptoIdx)
  const presPath = buildPath(track.cmaPres, pScale, n - 1)

  const ticksY: number[] = []
  for (let v = 0; v <= yMax; v += yMax > 60 ? 20 : 10) ticksY.push(v)

  const ticksX: number[] = []
  const span = x1 - x0
  const step = span > 24 * 20 ? 24 * 5 : span > 24 * 10 ? 24 * 2 : span > 24 * 4 ? 24 : span > 48 ? 12 : span > 24 ? 6 : 3
  for (let h = Math.ceil(x0 / step) * step; h <= x1 + 1e-6; h += step) ticksX.push(h)

  const hoverEffective = hoverIdx ?? current
  const hoverVal = hoverEffective !== null ? msVals[hoverEffective] : null

  const idxFromX = (clientX: number): number | null => {
    const rect = wrapRef.current?.getBoundingClientRect()
    if (!rect) return null
    const px = clientX - rect.left
    const hours = x0 + ((px - PAD.left) / Math.max(1, width - PAD.left - PAD.right)) * (x1 - x0)
    if (hours < x0 || hours > x1) return null
    let best = 0
    let bestD = Infinity
    for (let i = 0; i < n; i++) {
      const d = Math.abs(t[i] - hours)
      if (d < bestD) {
        bestD = d
        best = i
      }
    }
    return best
  }

  const stroke = lineColor ?? '#4fd1e8'

  const label = ariaLabel ?? `风速与气压时间序列，共 ${n} 个记录点，最大风速 ${maxMs.toFixed(1)} 米每秒`

  const onKey = (e: React.KeyboardEvent) => {
    if (!onSeek) return
    const base = current ?? hoverEffective ?? 0
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      onSeek(Math.min(n - 1, base + 1))
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      onSeek(Math.max(0, base - 1))
    } else if (e.key === 'Home') {
      e.preventDefault()
      onSeek(0)
    } else if (e.key === 'End') {
      e.preventDefault()
      onSeek(n - 1)
    }
  }

  return (
    <div
      ref={wrapRef}
      className={`chart-wrap ${className ?? ''}`}
      tabIndex={0}
      role="img"
      aria-label={label}
      onKeyDown={onKey}
      onPointerMove={(e) => {
        const idx = idxFromX(e.clientX)
        setHoverIdx(idx)
        onHover?.(idx)
        if (e.buttons === 1 && idx !== null && onSeek) onSeek(idx)
      }}
      onPointerLeave={() => {
        setHoverIdx(null)
        onHover?.(null)
      }}
      onPointerDown={(e) => {
        const idx = idxFromX(e.clientX)
        if (idx !== null && onSeek) onSeek(idx)
      }}
    >
      <svg width={width} height={height} style={{ display: 'block', overflow: 'visible' }}>
        {/* 等级色带 */}
        {CATEGORY_DEFS.filter((c) => c.cat >= 2 && c.cat <= 6).map((c) => {
          const lo = { 2: 17.2, 3: 24.5, 4: 32.7, 5: 41.5, 6: 51 }[c.cat as 2 | 3 | 4 | 5 | 6]
          const hi = { 2: 24.5, 3: 32.7, 4: 41.5, 5: 51, 6: yMax }[c.cat as 2 | 3 | 4 | 5 | 6]
          const yTop = yScale(Math.min(hi, yMax))
          const yBot = yScale(lo)
          if (yBot <= PAD.top) return null
          return <rect key={c.cat} x={PAD.left} y={yTop} width={width - PAD.left - PAD.right} height={Math.max(0, yBot - yTop)} fill={c.color} opacity={0.07} />
        })}
        {/* 网格 */}
        {ticksY.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={width - PAD.right} y1={yScale(v)} y2={yScale(v)} stroke="rgba(120,170,220,0.14)" strokeDasharray="2 4" />
            <text x={PAD.left - 8} y={yScale(v)} textAnchor="end" dominantBaseline="middle" fontSize={11} fill="#8fa9c2">
              {v}
            </text>
          </g>
        ))}
        {ticksX.map((h) => (
          <text key={h} x={xScale(h)} y={height - PAD.bottom + 18} textAnchor="middle" fontSize={11} fill="#8fa9c2">
            {xMode === 'absolute' ? absTickLabel(h, startMs ?? 0) : `${h}h`}
          </text>
        ))}
        {/* 轴标题 */}
        <text x={PAD.left - 34} y={10} fontSize={11} fill="#a9bfd4">
          m/s
        </text>
        {showPressure && (
          <text x={width - PAD.right + 34} y={10} fontSize={11} fill="#a9bfd4" textAnchor="end">
            hPa
          </text>
        )}
        {/* 轴标题（末尾刻度与标题相撞时省略标题，刻度单位 h / 日期本身已可读） */}
        {!compact && (ticksX.length === 0 || xScale(ticksX[ticksX.length - 1]) + 24 < width - PAD.right - 62) && (
          <text x={width - PAD.right} y={height - PAD.bottom + 18} fontSize={11} fill="#8fa9c2" textAnchor="end">
            {xMode === 'absolute' ? '北京时间' : '距首条记录'}
          </text>
        )}
        {/* 未来部分（虚线淡色） */}
        {upto !== null && uptoIdx < n - 1 && <path d={windPathAll} fill="none" stroke="rgba(169,191,212,0.35)" strokeWidth={1.2} strokeDasharray="3 4" />}
        {/* 气压 */}
        {showPressure && presPath && <path d={presPath} fill="none" stroke="rgba(220,190,120,0.55)" strokeWidth={1.2} strokeDasharray="5 3" />}
        {/* 风速主线 */}
        <path d={windPathPlayed} fill="none" stroke={stroke} strokeWidth={2.6} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={dashed ? '7 5' : undefined} />
        {/* 原始记录点 */}
        {msVals.map((v, i) => {
          if (v === null || i > uptoIdx) return null
          const isMark = marks.some((m) => m.idx === i)
          const isInterp = track.interp[i]
          return <circle key={i} cx={xScale(t[i])} cy={yScale(v)} r={isMark ? 3.4 : isInterp ? 1.9 : 2.3} fill={isInterp ? 'rgba(8,17,32,0.9)' : stroke} stroke={isInterp ? stroke : 'rgba(4,8,15,0.9)'} strokeWidth={isInterp ? 1.4 : 1} />
        })}
        {/* 缺测点标记 */}
        {msVals.map((v, i) =>
          v === null && i <= uptoIdx ? (
            <g key={`m${i}`}>
              <line x1={xScale(t[i])} x2={xScale(t[i])} y1={height - PAD.bottom - 6} y2={height - PAD.bottom} stroke="#ffcf8a" strokeWidth={2} />
            </g>
          ) : null,
        )}
        {/* 关键节点 */}
        {marks.map((m) => {
          const v = msVals[m.idx]
          if (v === null) return null
          return (
            <g key={`k${m.idx}`}>
              <circle cx={xScale(t[m.idx])} cy={yScale(v)} r={6} fill="none" stroke={m.color ?? '#f2b35b'} strokeWidth={1.6} />
              <circle cx={xScale(t[m.idx])} cy={yScale(v)} r={2.4} fill={m.color ?? '#f2b35b'} />
            </g>
          )
        })}
        {/* 当前游标 */}
        {hoverEffective !== null && hoverEffective <= uptoIdx && (
          <g pointerEvents="none">
            <line x1={xScale(t[hoverEffective])} x2={xScale(t[hoverEffective])} y1={PAD.top} y2={height - PAD.bottom} stroke="rgba(233,241,248,0.55)" strokeWidth={1} />
            {hoverVal !== null && (
              <g>
                <rect x={Math.min(width - 112, xScale(t[hoverEffective]) + 8)} y={PAD.top + 2} width={104} height={36} rx={5} fill="rgba(6,14,26,0.92)" stroke="rgba(120,170,220,0.35)" />
                <text x={Math.min(width - 104, xScale(t[hoverEffective]) + 16)} y={PAD.top + 16} fontSize={11} fill="#a9bfd4">
                  {hoverVal.toFixed(1)} m/s · {catLabel(track.cat[hoverEffective])}{track.interp[hoverEffective] ? '（插值点）' : ''}
                </text>
                <text x={Math.min(width - 104, xScale(t[hoverEffective]) + 16)} y={PAD.top + 31} fontSize={10.5} fill="#7a93aa">
                  {track.pres[hoverEffective] !== null ? `${track.pres[hoverEffective]} hPa (JMA)` : '气压缺测'}
                </text>
              </g>
            )}
          </g>
        )}
      </svg>
    </div>
  )
}

function absTickLabel(hours: number, startMs: number): string {
  const d = new Date(startMs + hours * 3600000 + 8 * 3600000)
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`
}

/** 等级图例 */
export function CategoryLegend({ small = false }: { small?: boolean }) {
  return (
    <div className={`legend ${small ? 'legend-sm' : ''}`}>
      {CATEGORY_DEFS.map((c) => (
        <span key={c.cat} className="legend-item" title={`${c.label}：${c.range}`}>
          <i style={{ background: catColor(c.cat) }} />
          {c.label}
        </span>
      ))}
    </div>
  )
}

/** 缺测提示条 */
export function useChartResizeGuard() {
  useEffect(() => {}, [])
}
