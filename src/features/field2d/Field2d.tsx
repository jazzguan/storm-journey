import { useEffect, useMemo, useState } from 'react'
import { useStore } from '../../app/store'
import { loadFieldManifest, loadFieldTimestep, slice2D, type FieldManifest, type FieldData, type FieldTimestep } from '../../data/fields'
import type { GeoFeature } from '../../data/load'
import type { StormDataset } from '../../data/types'
import { toUTCShort } from '../../data/time'
import { CellDiagram } from './CellDiagram'
import { cornersAt, countAtThreshold, extractContour, type Cell } from './contours'
import { FieldMap, type RGB } from './FieldMap'

type Variable = 'wind' | 'rh' | 't'
interface VariableSpec { id: Variable; label: string; unit: string; range: [number, number]; stops: RGB[] }
const VARS: VariableSpec[] = [
  { id: 'wind', label: '风速', unit: 'm/s', range: [0, 50],
    stops: [[8,8,20],[40,11,84],[101,21,110],[159,42,99],[212,72,66],[245,125,21],[250,193,39],[252,255,164]] },
  { id: 'rh', label: '相对湿度', unit: '%', range: [0, 100],
    stops: [[40,30,24],[96,78,48],[120,120,70],[70,140,110],[40,130,170],[90,170,220],[200,230,250]] },
  { id: 't', label: '温度', unit: 'K', range: [200, 310],
    stops: [[0,32,76],[0,52,110],[68,75,106],[121,99,106],[176,126,99],[232,158,82],[253,199,60],[253,243,93]] },
]
interface Frame { time: FieldTimestep; data: FieldData }

export function Field2d({ features, storms }: { features: GeoFeature[]; storms: StormDataset }) {
  const { state, dispatch, bySid } = useStore()
  const [man, setMan] = useState<FieldManifest | null>(null)
  const [frame, setFrame] = useState<Frame | null>(null)
  const [reference, setReference] = useState<Frame | null>(null)
  const [err, setErr] = useState('')
  const [thresholds, setThresholds] = useState({ wind: 20, rh: 80, t: 290 })
  const [showLines, setShowLines] = useState(true)
  const [picked, setPicked] = useState<Cell | null>(null)
  const { timestep, level, vectors } = state.field
  const spec = VARS.find(v => v.id === state.field.variable) ?? VARS[0]
  const { id, unit, range } = spec
  const threshold = thresholds[id]
  const ts = man?.timesteps[timestep]
  useEffect(() => {
    loadFieldManifest().then(setMan).catch(e => setErr(String(e)))
  }, [])
  useEffect(() => {
    if (!man || !ts) return
    let current = true
    setErr('')
    loadFieldTimestep(man, ts.tag)
      .then(data => { if (current) setFrame({ time: ts, data }) })
      .catch(e => { if (current) setErr(String(e)) })
    return () => { current = false }
  }, [man, ts])

  const data = frame?.time.tag === ts?.tag ? frame?.data : undefined
  const slice = useMemo(() => man && data ? slice2D(man, data, id, level) : null, [man, data, id, level])
  const contour = useMemo(() => slice && extractContour(slice, threshold), [slice, threshold])
  const stats = useMemo(() => slice && countAtThreshold(slice.grid, threshold), [slice, threshold])
  const referenceSlice = useMemo(() => reference && man && slice2D(man, reference.data, id, level), [reference, man, id, level])
  const baseline = useMemo(() => referenceSlice && countAtThreshold(referenceSlice.grid, threshold), [referenceSlice, threshold])
  const delta = stats?.percent != null && baseline?.percent != null ? stats.percent - baseline.percent : null
  const cell = picked ?? contour?.example ?? null
  const hero = bySid.get(storms.protagonist.sid ?? '')
  const track = hero && storms.tracks[hero.sid]
  const trackIndex = track && hero && ts ? track.t.indexOf((Date.parse(ts.time) - Date.parse(hero.start)) / 3600000) : -1
  const center = track && trackIndex >= 0 ? { lon: track.lon[trackIndex], lat: track.lat[trackIndex] } : null
  const setTime = (t: number) => dispatch({ type: 'field', patch: { timestep: t } })

  return <div className="field2d">
    <div className="mv-head"><div>
      <h3>二维场实验室 <span className="mv-en">ERA5 · 0.25°</span></h3>
      <p className="mv-sub">利奇马 · 2019 年 8 月 8—12 日。固定气压层，观察不同阈值下的等值线，再比较两个时次的达标格点。</p>
    </div></div>
    <div className="field-controls">
      <div className="field-ctrl">{VARS.map(v =>
        <button key={v.id} className={'chip ' + (id === v.id ? 'on' : '')} aria-pressed={id === v.id}
          onClick={() => dispatch({ type: 'field', patch: { variable: v.id } })}>{v.label}</button>)}</div>
      <label className="field-ctrl">气压层
        <select className="atlas-num" value={level} onChange={e => dispatch({ type: 'field', patch: { level: +e.target.value } })}>
          {(man?.axes.selectedLevels_hPa ?? [level]).map(p => <option key={p} value={p}>{p} hPa</option>)}
        </select></label>
      <label className="field-ctrl atlas-check"><input type="checkbox" checked={showLines} onChange={e=>setShowLines(e.target.checked)}/>等值线</label>
      <label className="field-ctrl atlas-check"><input type="checkbox" checked={vectors} onChange={e=>dispatch({ type:'field', patch:{ vectors:e.target.checked } })}/>风矢量</label>
      {ts && <span className="field-time">{toUTCShort(ts.time)} UTC</span>}
    </div>
    <div className="field-layout">
      <section className="field-geography" aria-label="利奇马时空场">
        {man && data && slice && contour ? <FieldMap manifest={man} data={data} slice={slice} features={features}
          stops={spec.stops} range={range} unit={unit} level={level} vectors={vectors}
          segments={showLines ? contour.segments : []} cell={cell} onPick={setPicked} center={center} />
        : <div className="field-placeholder" role="status">{err ? '场数据加载失败：' + err : '正在读取当前时次的 ERA5 格点…'}</div>}
        <div className="field-key">
          {showLines && <span><i className="key-line"/> {spec.label} {threshold} {unit} 等值线</span>}
          {center && <span><i className="key-center"/> 利奇马中心 · IBTrACS</span>}
          {cell && <span><i className="key-cell"/> 放大单元</span>}
        </div>
        {man && ts && <div className="field-time-slider">
          <label>再分析时次 <b>{toUTCShort(ts.time)} UTC</b>
            <input type="range" min={0} max={man.timesteps.length-1} value={timestep}
              aria-label="时次" onChange={e=>setTime(+e.target.value)} /></label>
          <div className="field-time-ticks">{man.timesteps.map((t,i) =>
            <button key={t.tag} type="button" className={'field-tick '+(i === timestep ? 'on' : '')}
              aria-label={toUTCShort(t.time)+' UTC'} aria-pressed={i===timestep}
              title={toUTCShort(t.time)+' UTC'} onClick={()=>setTime(i)}>{t.time.slice(11,13) === '00' ? t.time.slice(5,10).replace('-','/') : t.time.slice(11,13)+'h'}</button>)}</div>
        </div>}
      </section>
      <aside className="field-analysis">
        <section>
          <label className="threshold-heading" htmlFor="field-threshold">{spec.label}阈值 <b>{threshold} {unit}</b></label>
          <input id="field-threshold" type="range" min={range[0]} max={range[1]} value={threshold} step="1"
            onChange={e=>setThresholds({...thresholds,[id]:+e.target.value})} />
          <div className="threshold-range"><span>{range[0]} {unit}</span><span>{range[1]} {unit}</span></div>
          <div className="threshold-stat"><strong>{stats?.percent == null ? '—' : stats.percent.toFixed(2)+'%'}</strong><span>有效格点达到阈值</span></div>
          <p className="field-count">{stats ? stats.above.toLocaleString()+' / '+stats.valid.toLocaleString()+' 个有效格点' : '等待读数'} · 按格点计数</p>
          <button className="btn btn-ghost btn-sm" disabled={!data || !frame} onClick={()=>setReference(reference ? null : frame)}>
            {reference ? '解除参照' : '固定当前时次作参照'}</button>
          {reference && <p className="field-comparison">参照 {toUTCShort(reference.time.time)} UTC · {baseline?.percent?.toFixed(2) ?? '—'}%<br/>
            当前相差 <b>{delta == null ? '—' : (delta>0?'+':'') + delta.toFixed(2)} 个百分点</b></p>}
        </section>
        <section className="cell-section"><h4>一个网格，四个采样值</h4>
          {cell && slice && man ? <>
            <div className="cell-caption">{man.axes.lat[cell.row].toFixed(2)}°N · {man.axes.lon[cell.col].toFixed(2)}°E 西北角 · {unit}</div>
            <CellDiagram values={cornersAt(slice,cell)} threshold={threshold} unit={unit} />
            <p>实心点 ≥ 阈值。沿跨过阈值的边插值，连接交点得到线段。</p>
          </> : <p>{slice ? '此阈值下没有跨线单元。调节阈值或点击地图查看四角数值。' : '等待格点数据…'}</p>}
          {picked ? <button className="link-btn" onClick={()=>setPicked(null)}>返回自动选取跨线单元</button>
          : <p className="cell-hint">点击地图可固定单元，观察同一组数值。</p>}
        </section>
      </aside>
    </div>
  </div>
}
