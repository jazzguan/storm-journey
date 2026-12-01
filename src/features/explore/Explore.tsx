import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import CoastMap, { type MapMarker, type TrackLayer } from '../map/CoastMap'
import { fitRect, type Bounds, type Insets, type Size, type View } from '../map/projection'
import IntensityChart from '../charts/IntensityChart'
import Timeline, { PointReadout } from '../charts/Timeline'
import CompareChart from './CompareChart'
import StormPicker from './StormPicker'
import TrackTable from './TrackTable'
import { catColor, catLabel, KT2MS, type StormDataset, type StormMeta } from '../../data/types'
import type { GeoFeature } from '../../data/load'
import { formatHours, toCST } from '../../data/time'
import { displayName, nameMatches } from '../../data/names'

interface Props {
  data: StormDataset
  features: GeoFeature[]
  reducedMotion: boolean
  initialSelectedSid?: string | null
  onData: () => void
}

const MONTHS = ['1 月', '2 月', '3 月', '4 月', '5 月', '6 月', '7 月', '8 月', '9 月', '10 月', '11 月', '12 月']
const CAT_FILTERS = [
  { v: 0, label: '全部强度' },
  { v: 2, label: '热带风暴级及以上 (≥17.2 m/s)' },
  { v: 3, label: '强热带风暴级及以上 (≥24.5 m/s)' },
  { v: 4, label: '台风级及以上 (≥32.7 m/s)' },
  { v: 5, label: '强台风级及以上 (≥41.5 m/s)' },
  { v: 6, label: '超强台风级 (≥51.0 m/s)' },
]

interface Filters {
  y0: number
  y1: number
  months: Set<number>
  q: string
  minCat: number
  landfallOnly: boolean
}

export default function Explore({ data, features, reducedMotion, initialSelectedSid, onData }: Props) {
  const yMin = data.scope.seasonMin
  const yMax = data.scope.seasonMax ?? yMin
  const defaultFilters: Filters = { y0: yMin, y1: yMax, months: new Set(), q: '', minCat: 0, landfallOnly: false }
  const [filters, setFilters] = useState<Filters>(defaultFilters)
  const [selected, setSelected] = useState<string | null>(initialSelectedSid ?? data.protagonist.sid)
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null)
  const [view, setView] = useState<View>({ cx: 0, cy: 0, scale: 400 })
  const [compare, setCompare] = useState<{ on: boolean; a: string | null; b: string | null }>({ on: false, a: null, b: null })
  const [picker, setPicker] = useState<null | 'a' | 'b'>(null)
  const [showTable, setShowTable] = useState(false)
  const [progress, setProgress] = useState(0)
  const progressRef = useRef(0)
  progressRef.current = progress
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  // ---------- 筛选 ----------
  const filtered = useMemo(() => {
    const q = filters.q.trim().toLowerCase()
    return data.storms.filter((s) => {
      if (s.season < filters.y0 || s.season > filters.y1) return false
      if (filters.months.size && !filters.months.has(new Date(s.start).getUTCMonth() + 1)) return false
      if (q) {
        if (!nameMatches(s, q) && String(s.season) !== q && !s.sid.toLowerCase().includes(q)) return false
      }
      if (filters.minCat > 0 && (s.maxCat === null || s.maxCat < filters.minCat || s.maxCat === 9)) return false
      if (filters.landfallOnly && s.landfallEpisodes.length === 0) return false
      return true
    })
  }, [data, filters])

  const totalPoints = useMemo(() => filtered.reduce((a, s) => a + s.n, 0), [filtered])
  const perYear = useMemo(() => {
    const m = new Map<number, number>()
    for (const s of filtered) m.set(s.season, (m.get(s.season) ?? 0) + 1)
    return m
  }, [filtered])

  const selMeta = useMemo(() => data.storms.find((s) => s.sid === selected) ?? null, [data, selected])
  const selTrack = selMeta ? data.tracks[selMeta.sid] : null
  const cmpA = useMemo(() => data.storms.find((s) => s.sid === compare.a) ?? null, [data, compare.a])
  const cmpB = useMemo(() => data.storms.find((s) => s.sid === compare.b) ?? null, [data, compare.b])

  // ---------- 地图图层 ----------
  const baseLayers = useMemo<TrackLayer[]>(() => {
    const hi = new Set<string>()
    if (compare.on) {
      if (compare.a) hi.add(compare.a)
      if (compare.b) hi.add(compare.b)
    } else if (selected) hi.add(selected)
    return filtered.map((s) => {
      const tr = data.tracks[s.sid]
      const isHi = hi.has(s.sid)
      return {
        id: s.sid,
        lon: tr.lon,
        lat: tr.lat,
        color: catColor(s.maxCat),
        width: isHi ? 1.2 : 1.1,
        opacity: isHi ? 0.15 : 0.62,
        pickRadius: isHi ? 0 : 6,
      }
    })
  }, [filtered, data, selected, compare])

  const overlayLayers = useMemo<TrackLayer[]>(() => {
    const out: TrackLayer[] = []
    if (compare.on) {
      if (cmpA) {
        const tr = data.tracks[cmpA.sid]
        out.push({ id: cmpA.sid, lon: tr.lon, lat: tr.lat, color: '#4fd1e8', width: 3.2, halo: true, pickRadius: 10 })
      }
      if (cmpB) {
        const tr = data.tracks[cmpB.sid]
        out.push({ id: cmpB.sid, lon: tr.lon, lat: tr.lat, color: '#f2b35b', width: 3.2, dash: [9, 6], halo: true, pickRadius: 10 })
      }
      return out
    }
    if (selMeta && selTrack) {
      out.push({ id: selMeta.sid, lon: selTrack.lon, lat: selTrack.lat, colors: selTrack.cat.map((c) => catColor(c)), width: 3.4, halo: true, upTo: progress, pickRadius: 10 })
    }
    return out
  }, [compare.on, cmpA, cmpB, selMeta, selTrack, data, progress])

  const layers = useMemo(() => [...baseLayers, ...overlayLayers], [baseLayers, overlayLayers])

  const markers = useMemo<MapMarker[]>(() => {
    if (compare.on) {
      const mk: MapMarker[] = []
      for (const [m, color] of [
        [cmpA, '#4fd1e8'],
        [cmpB, '#f2b35b'],
      ] as const) {
        if (!m) continue
        const tr = data.tracks[m.sid]
        const pi = tr.cma.reduce<number>((b, v, i) => ((v ?? -1) > (tr.cma[b] ?? -1) ? i : b), 0)
        mk.push({ lon: tr.lon[pi], lat: tr.lat[pi], color, size: 5, kind: 'ring', label: `${displayName(m)} ${m.season} · 峰值 ${m.maxCma !== null ? (m.maxCma * KT2MS).toFixed(1) : '--'} m/s`, labelDx: 12, labelDy: color === '#4fd1e8' ? -10 : 14 })
        const li = m.firstLandfallIdx
        if (li !== null) mk.push({ lon: tr.lon[li], lat: tr.lat[li], color, size: 4, kind: 'cross', label: 'IBTrACS 陆地段标记', labelDx: 10, labelDy: 12 })
      }
      return mk
    }
    if (selMeta && selTrack) {
      const i = Math.round(progress)
      const mk: MapMarker[] = []
      for (const li of selMeta.landfallEpisodes) mk.push({ lon: selTrack.lon[li], lat: selTrack.lat[li], color: '#f2b35b', size: 4, kind: 'cross', label: li === selMeta.landfallEpisodes[0] ? 'IBTrACS 陆地段标记' : undefined })
      const pi = selTrack.cma.reduce<number>((b, v, k) => ((v ?? -1) > (selTrack.cma[b] ?? -1) ? k : b), 0)
      mk.push({ lon: selTrack.lon[pi], lat: selTrack.lat[pi], color: '#e8414f', size: 5, kind: 'ring', label: `峰值 ${(selTrack.cma[pi]! * KT2MS).toFixed(1)} m/s`, labelDx: 12, labelDy: -10 })
      mk.push({ lon: selTrack.lon[i], lat: selTrack.lat[i], color: catColor(selTrack.cat[i]), size: 6, kind: 'pulse', label: displayName(selMeta), labelDx: 14, labelDy: 14 })
      return mk
    }
    return []
  }, [compare.on, cmpA, cmpB, selMeta, selTrack, data, progress])

  // ---------- 视图 ----------
  const worldBounds = useMemo<Bounds>(() => ({ minLon: 100, minLat: 0, maxLon: 180, maxLat: 62 }), [])
  const mapRef = useRef<HTMLDivElement>(null)
  const rightRef = useRef<HTMLElement>(null)
  // 用户是否已主动操作过视图（拖动/缩放/定位）；未操作前允许随布局稳定自动重新适配
  const userMovedRef = useRef(false)

  /** 在地图面板的可见区域内适配（扣除工具栏与右侧详情面板） */
  const fitPanel = useCallback((b: Bounds): View => {
    const el = mapRef.current
    const size: Size = el ? { width: el.clientWidth, height: el.clientHeight } : { width: window.innerWidth, height: window.innerHeight }
    const mapLeft = el ? el.getBoundingClientRect().left : 0
    const rr = window.matchMedia('(max-width: 980px)').matches ? undefined : rightRef.current?.getBoundingClientRect()
    // 右侧面板“相对地图容器”的遮挡宽度：必须用 rr.left - mapLeft，不能用视口坐标 rr.left，
    // 否则并排布局下会算成负值，把定位的风暴推到地图右缘/面板下方（表现为“定位不到”）
    const rightInset = rr ? Math.max(16, size.width - (rr.left - mapLeft) + 12) : 16
    const inset: Insets = { left: 16, top: 72, right: rightInset, bottom: 44 }
    return fitRect(b, size, inset, 24)
  }, [])

  // 初始适配 + 布局稳定前随尺寸重新适配：进入探索时右侧面板有宽度过渡（或首帧 clientWidth 尚未就绪），
  // 过渡中的宽度会让初始视图偏移；在用户主动操作前，随地图尺寸变化重新适配世界范围，
  // 保证初始视图与“重置视图”一致。用户一旦拖动/缩放/定位即停止自动适配。
  useEffect(() => {
    const el = mapRef.current
    if (!el) return
    let raf = 0
    const apply = () => {
      raf = 0
      if (!userMovedRef.current) setView(fitPanel(worldBounds))
    }
    const schedule = () => {
      if (raf) return
      raf = requestAnimationFrame(apply)
    }
    schedule()
    const ro = new ResizeObserver(schedule)
    ro.observe(el)
    return () => {
      ro.disconnect()
      if (raf) cancelAnimationFrame(raf)
    }
  }, [worldBounds, fitPanel])

  const fitTo = (m: StormMeta | null) => {
    userMovedRef.current = true // 主动定位/重置后不再随布局自动适配
    if (!m) {
      setView(fitPanel(worldBounds))
      return
    }
    const b = m.bbox
    setView(fitPanel({ minLon: b[0] - 2, minLat: b[1] - 2, maxLon: b[2] + 2, maxLat: b[3] + 2 }))
  }

  // 选中风暴变化时重置播放
  useEffect(() => {
    setProgress(0)
    setPlaying(false)
    setHoverIdx(null)
  }, [selected, compare.on, compare.a, compare.b])

  // 播放推进
  useEffect(() => {
    if (!playing || !selTrack || reducedMotion) {
      if (playing && selTrack && reducedMotion) {
        setProgress(selTrack.t.length - 1)
        setPlaying(false)
      }
      return
    }
    let raf = 0
    let last: number | null = null
    const end = selTrack.t.length - 1
    const baseDurationMs = Math.min(50, Math.max(8, end * 0.3)) * 1000
    const durationMs = baseDurationMs / Math.max(0.1, speed)
    const start = progressRef.current
    const step = (now: number) => {
      if (last === null) last = now
      const dt = now - last
      last = now
      // 用 ref 累加（与 Story 一致），每帧在上一次已提交进度上推进，避免闭包过期导致原地卡住
      const next = progressRef.current + ((end - start) * dt) / durationMs
      if (next >= end) {
        setProgress(end)
        setPlaying(false)
        return
      }
      setProgress(next)
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [playing, speed, selTrack, reducedMotion])

  const hoverMeta = hover ? data.storms.find((s) => s.sid === hover.id) ?? null : null

  const reset = () => {
    setFilters(defaultFilters)
    setSelected(null)
    setCompare({ on: false, a: null, b: null })
  }
  const isDefault = filters.y0 === yMin && filters.y1 === yMax && filters.months.size === 0 && filters.q === '' && filters.minCat === 0 && !filters.landfallOnly

  const toggleMonth = (mth: number) => {
    const next = new Set(filters.months)
    if (next.has(mth)) next.delete(mth)
    else next.add(mth)
    setFilters({ ...filters, months: next })
  }

  const segs = selTrack ? selTrack.t.length - 1 : 0

  return (
    <div className={`explore ${reducedMotion ? 'reduce-motion' : ''} ${selMeta || compare.on ? 'has-right' : ''}`}>
      <aside className="explore-left panel">
        <div className="panel-head">
          <span className="panel-title">筛选与搜索</span>
          <button className="btn btn-ghost btn-sm" onClick={reset} disabled={isDefault && !selected && !compare.on}>
            重置
          </button>
        </div>
        <div className="explore-filters">
          <div className="field">
            <label className="field-label" htmlFor="f-name">
              名称 / 年份 / SID
            </label>
            <input id="f-name" className="input" placeholder="如 MUIFA、2018、利奇马" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
          </div>
          <div className="field">
            <span className="field-label">
              年份范围 <b>{filters.y0} – {filters.y1}</b>
            </span>
            <div className="year-range">
              <input type="number" className="input num" aria-label="起始年份" min={yMin} max={yMax} value={filters.y0} onChange={(e) => setFilters({ ...filters, y0: Math.max(yMin, Math.min(yMax, Number(e.target.value) || yMin)) })} />
              <span className="muted">—</span>
              <input type="number" className="input num" aria-label="结束年份" min={yMin} max={yMax} value={filters.y1} onChange={(e) => setFilters({ ...filters, y1: Math.max(yMin, Math.min(yMax, Number(e.target.value) || yMax)) })} />
            </div>
            <div className="preset-row">
              {[['全部', yMin, yMax], ['1980s', 1980, 1989], ['1990s', 1990, 1999], ['2000s', 2000, 2009], ['2010s', 2010, 2019], ['2020s', 2020, yMax]].map(([l, a, b]) => (
                <button key={l as string} className={`chip ${filters.y0 === a && filters.y1 === b ? 'on' : ''}`} onClick={() => setFilters({ ...filters, y0: a as number, y1: b as number })}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <span className="field-label">月份（风暴生成月）</span>
            <div className="chip-row">
              {MONTHS.map((m, i) => (
                <button key={m} className={`chip ${filters.months.has(i + 1) ? 'on' : ''}`} onClick={() => toggleMonth(i + 1)} aria-pressed={filters.months.has(i + 1)}>
                  {i + 1}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="f-cat">
              强度筛选（按最大 CMA 等级）
            </label>
            <select id="f-cat" className="select" value={filters.minCat} onChange={(e) => setFilters({ ...filters, minCat: Number(e.target.value) })}>
              {CAT_FILTERS.map((c) => (
                <option key={c.v} value={c.v}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <label className="check">
            <input type="checkbox" checked={filters.landfallOnly} onChange={(e) => setFilters({ ...filters, landfallOnly: e.target.checked })} />
            只看有 IBTrACS 陆地段的风暴
          </label>
        </div>
        <div className="explore-count">
          <b className="num">{filtered.length.toLocaleString()}</b> 场风暴 · <b className="num">{totalPoints.toLocaleString()}</b> 个记录点
          <span className="muted">
            （占数据集 {((filtered.length / data.storms.length) * 100).toFixed(1)}%）
          </span>
        </div>
        <YearBars perYear={perYear} y0={filters.y0} y1={filters.y1} />
        <div className="storm-list" role="listbox" aria-label="风暴列表">
          {filtered.length === 0 && (
            <div className="empty-note">
              没有符合条件的风暴。
              <br />
              <button className="btn btn-sm" onClick={reset} style={{ marginTop: 8 }}>
                重置筛选
              </button>
            </div>
          )}
          {[...filtered]
            .sort((a, b) => b.season - a.season || (b.maxCma ?? 0) - (a.maxCma ?? 0))
            .slice(0, 400)
            .map((s) => (
              <button key={s.sid} role="option" aria-selected={s.sid === selected} className={`storm-item ${s.sid === selected ? 'on' : ''} ${compare.on && (s.sid === compare.a || s.sid === compare.b) ? 'cmp' : ''}`} onClick={() => setSelected(s.sid)} onDoubleClick={() => fitTo(s)} title="单击选中，双击定位">
                <span className="storm-swatch" style={{ background: catColor(s.maxCat) }} />
                <span className="storm-name">
                  {displayName(s)}
                  <span className="muted"> {s.season}</span>
                </span>
                <span className="storm-peak num">{s.maxCma !== null ? `${(s.maxCma * KT2MS).toFixed(1)} m/s` : '无强度'}</span>
                <span className="storm-date num">{toCST(s.start).slice(0, 10)}</span>
                {s.landfallEpisodes.length > 0 && <span className="storm-lf">陆地段</span>}
              </button>
            ))}
          {filtered.length > 400 && <div className="muted list-more">仅列出前 400 条（按年份降序），请缩小筛选范围</div>}
        </div>
      </aside>

      <div className="explore-map" ref={mapRef}>
        <CoastMap
          features={features}
          tracks={layers}
          markers={markers}
          view={view}
          onViewChange={(v) => {
            userMovedRef.current = true
            setView(v)
          }}
          bounds={worldBounds}
          resetView={() => fitPanel(worldBounds)}
          onHover={(id, x, y) => setHover(id ? { id, x, y } : null)}
          onClick={(id) => {
            if (!id) return
            if (compare.on) {
              if (!compare.a || (compare.a && compare.b)) setCompare({ ...compare, a: id, b: compare.a && compare.b ? null : compare.b })
              else if (!compare.b && id !== compare.a) setCompare({ ...compare, b: id })
            } else setSelected(id)
          }}
          onReset={() => fitTo(null)}
        />
        <div className="map-toolbar">
          {!compare.on ? (
            <button className="btn btn-sm" onClick={() => setCompare({ on: true, a: selected, b: null })} disabled={!selected}>
              比较模式：再选一场风暴
            </button>
          ) : (
            <>
              <span className="tag">比较模式 · 点击地图或列表选择 A / B</span>
              <button className="btn btn-sm" onClick={() => setCompare({ on: false, a: null, b: null })}>
                退出比较
              </button>
            </>
          )}
          {!compare.on && selMeta && (
            <button className="btn btn-sm" onClick={() => fitTo(selMeta)}>
              定位到选中风暴
            </button>
          )}
          <button className="btn btn-ghost btn-sm" onClick={onData}>
            数据与方法
          </button>
        </div>
        {hover && hoverMeta && (
          <div className="tooltip" style={{ left: hover.x, top: hover.y }}>
            <div className="tt-title">
              {displayName(hoverMeta)} <span className="muted">{hoverMeta.season}</span>
            </div>
            <div className="tt-row">
              峰值 {hoverMeta.maxCma !== null ? `${(hoverMeta.maxCma * KT2MS).toFixed(1)} m/s` : '无 CMA 强度'} · {catLabel(hoverMeta.maxCat)}
            </div>
            <div className="tt-row">
              {toCST(hoverMeta.start)} 起 · {formatHours(hoverMeta.hours)}
            </div>
            <div className="tt-row">单击选中 · 双击列表定位</div>
          </div>
        )}
      </div>

      {(selMeta || compare.on) && (
        <aside className="explore-right panel" ref={rightRef}>
          {compare.on ? (
            <>
              <div className="panel-head">
                <span className="panel-title">比较两条轨迹</span>
                <button className="btn btn-ghost btn-sm" onClick={() => setCompare({ on: false, a: null, b: null })}>
                  关闭
                </button>
              </div>
              <div className="panel-body">
                <div className="compare-pick">
                  <button className="btn btn-sm cmp-a-btn" onClick={() => setPicker('a')}>
                    A：{cmpA ? `${displayName(cmpA)} ${cmpA.season}` : '选择风暴'}
                  </button>
                  <button className="btn btn-sm cmp-b-btn" onClick={() => setPicker('b')}>
                    B：{cmpB ? `${displayName(cmpB)} ${cmpB.season}` : '选择风暴'}
                  </button>
                </div>
                {cmpA && cmpB ? (
                  <CompareChart a={{ meta: cmpA, track: data.tracks[cmpA.sid] }} b={{ meta: cmpB, track: data.tracks[cmpB.sid] }} height={140} />
                ) : (
                  <div className="empty-note">请选择两场风暴。也可以直接点击地图上的轨迹。</div>
                )}
                {cmpA && cmpB && (
                  <div className="compare-table">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th></th>
                          <th className="cmp-a">A</th>
                          <th className="cmp-b">B</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>名称</td>
                          <td>{displayName(cmpA)} {cmpA.season}</td>
                          <td>{displayName(cmpB)} {cmpB.season}</td>
                        </tr>
                        <tr>
                          <td>起止（北京时间）</td>
                          <td className="num">{toCST(cmpA.start)} — {toCST(cmpA.end)}</td>
                          <td className="num">{toCST(cmpB.start)} — {toCST(cmpB.end)}</td>
                        </tr>
                        <tr>
                          <td>记录点</td>
                          <td className="num">{cmpA.n}（原始 {cmpA.origPoints}）</td>
                          <td className="num">{cmpB.n}（原始 {cmpB.origPoints}）</td>
                        </tr>
                        <tr>
                          <td>CMA 缺测</td>
                          <td className="num">{cmpA.cmaMissing} 时次</td>
                          <td className="num">{cmpB.cmaMissing} 时次</td>
                        </tr>
                        <tr>
                          <td>峰值风速 (CMA)</td>
                          <td className="num">{cmpA.maxCma !== null ? `${(cmpA.maxCma * KT2MS).toFixed(1)} m/s` : '不可比较'}</td>
                          <td className="num">{cmpB.maxCma !== null ? `${(cmpB.maxCma * KT2MS).toFixed(1)} m/s` : '不可比较'}</td>
                        </tr>
                        <tr>
                          <td>最低气压 (CMA)</td>
                          <td className="num">{cmpA.minCmaPres ?? '缺测'} hPa</td>
                          <td className="num">{cmpB.minCmaPres ?? '缺测'} hPa</td>
                        </tr>
                        <tr>
                          <td>IBTrACS 陆地段</td>
                          <td className="num">{cmpA.landfallEpisodes.length}</td>
                          <td className="num">{cmpB.landfallEpisodes.length}</td>
                        </tr>
                        <tr>
                          <td>轨迹长度</td>
                          <td className="num">≈ {cmpA.lengthKm.toLocaleString()} km</td>
                          <td className="num">≈ {cmpB.lengthKm.toLocaleString()} km</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : (
            selMeta &&
            selTrack && (
              <>
                <div className="panel-head">
                  <div>
                    <div className="panel-title">
                      {displayName(selMeta)} <span className="muted">{selMeta.season}</span>
                    </div>
                    <div className="muted mono sid-line">
                      SID {selMeta.sid} · IBTrACS v04r01
                    </div>
                  </div>
                  <button className="btn btn-ghost btn-sm" onClick={() => setSelected(null)} aria-label="关闭详情">
                    关闭
                  </button>
                </div>
                <div className="panel-body detail-body">
                  <div className="detail-stats">
                    <div>
                      <span className="readout-k">峰值风速</span>
                      <b className="num" style={{ color: catColor(selMeta.maxCat) }}>
                        {selMeta.maxCma !== null ? `${(selMeta.maxCma * KT2MS).toFixed(1)} m/s` : '缺测'}
                      </b>
                      <span className="tag" style={{ marginLeft: 6, borderColor: catColor(selMeta.maxCat), color: catColor(selMeta.maxCat) }}>
                        {catLabel(selMeta.maxCat)}
                      </span>
                    </div>
                    <div>
                      <span className="readout-k">最低气压</span>
                      <b className="num">{selMeta.minCmaPres ?? '缺测'} hPa</b>
                    </div>
                    <div>
                      <span className="readout-k">记录时段</span>
                      <b className="num">
                        {toCST(selMeta.start)} — {toCST(selMeta.end)}
                      </b>
                      <span className="muted">北京时间 · {formatHours(selMeta.hours)}</span>
                    </div>
                    <div>
                      <span className="readout-k">记录点</span>
                      <b className="num">{selMeta.n}</b>
                      <span className="muted">
                        原始 {selMeta.origPoints} · 插值 {selMeta.n - selMeta.origPoints} · CMA 缺测 {selMeta.cmaMissing}
                      </span>
                    </div>
                    <div>
                      <span className="readout-k">IBTrACS 陆地段</span>
                      <b className="num">{selMeta.landfallEpisodes.length}</b>
                      <span className="muted">轨迹长度 ≈ {selMeta.lengthKm.toLocaleString()} km</span>
                    </div>
                  </div>
                  <div className="detail-actions">
                    <button className="btn btn-sm" onClick={() => fitTo(selMeta)}>
                      定位
                    </button>
                    <button className="btn btn-sm" onClick={() => setCompare({ on: true, a: selMeta.sid, b: null })}>
                      加入比较
                    </button>
                    <button className="btn btn-ghost btn-sm" onClick={() => setShowTable((v) => !v)}>
                      数据表
                    </button>
                  </div>
                  {showTable ? (
                    <TrackTable meta={selMeta} track={selTrack} />
                  ) : (
                    <>
                      <IntensityChart track={selTrack} upto={progress} current={hoverIdx ?? Math.round(progress)} onHover={setHoverIdx} onSeek={(i) => { setProgress(i); setPlaying(false) }} height={170} />
                      <Timeline progress={progress} segments={segs} playing={playing} onToggle={() => { if (!playing && progress >= segs - 0.01) setProgress(0); setPlaying((v) => !v) }} onSeek={(v) => { setProgress(v); setPlaying(false) }} speed={speed} onSpeed={setSpeed} compact />
                      <PointReadout meta={selMeta} track={selTrack} idx={hoverIdx ?? Math.round(progress)} />
                    </>
                  )}
                </div>
              </>
            )
          )}
        </aside>
      )}

      {picker && (
        <StormPicker
          data={data}
          exclude={[picker === 'a' ? compare.b ?? '' : compare.a ?? '']}
          current={picker === 'a' ? compare.a : compare.b}
          onPick={(sid) => {
            if (picker === 'a') setCompare({ ...compare, a: sid })
            else setCompare({ ...compare, b: sid })
            setPicker(null)
          }}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  )
}

function YearBars({ perYear, y0, y1 }: { perYear: Map<number, number>; y0: number; y1: number }) {
  const years: number[] = []
  for (let y = y0; y <= y1; y++) years.push(y)
  const max = Math.max(1, ...years.map((y) => perYear.get(y) ?? 0))
  const W = 300
  const H = 64
  const bw = W / Math.max(1, years.length)
  return (
    <div className="yearbars" aria-label={`每年风暴数，范围 ${y0} 到 ${y1}`}>
      <div className="field-label">
        每年风暴数 <b>{years.reduce((a, y) => a + (perYear.get(y) ?? 0), 0)} 场</b>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="按年份统计的风暴数量柱状图">
        {years.map((y, i) => {
          const v = perYear.get(y) ?? 0
          const h = (v / max) * (H - 16)
          return (
            <g key={y}>
              <rect x={i * bw + 0.5} y={H - 14 - h} width={Math.max(1, bw - 1)} height={h} fill="rgba(79,209,232,0.65)" rx={1}>
                <title>
                  {y} 年：{v} 场
                </title>
              </rect>
              {years.length <= 50 && (y % 10 === 0 || years.length <= 12) && (
                <text x={i * bw + bw / 2} y={H - 2} fontSize={9} fill="#7a93aa" textAnchor={years.length <= 12 ? 'middle' : 'start'}>
                  {String(y).slice(2)}
                </text>
              )}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

