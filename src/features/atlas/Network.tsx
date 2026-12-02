// M5 区域迁移网络：5° 网格节点 + 相邻网格有向边（权重=不同风暴数）。
// 地理锚定网络（自包含 SVG + Web Mercator）+ 邻接矩阵联动；点击边 → 贡献风暴 → 选择集。
import { useMemo, useState } from 'react'
import { useStore } from '../../app/store'
import { computeNetwork, type NetworkEdge } from '../../data/features'
import { displayName } from '../../data/names'
import { catColor } from '../../data/types'
import { useSize } from '../../components/ui'
import { fitBounds, lonLatToPixel, type Bounds, type View } from '../map/projection'
import type { GeoFeature } from '../../data/load'

const BOUNDS: Bounds = { minLon: 100, maxLon: 180, minLat: 0, maxLat: 60 }

// Grid labels use the same cell centres as the map, including fractional-degree grids.
function gridLabel(id: string, size: number) {
  const [i, j] = id.split(',').map(Number)
  const lon = (i + 0.5) * size, lat = (j + 0.5) * size
  return Math.abs(lon) + (lon < 0 ? 'W' : 'E') + ' ' + Math.abs(lat) + (lat < 0 ? 'S' : 'N')
}

export function Network({ data, features }: { data: import('../../data/types').StormDataset; features: GeoFeature[] }) {
  const { state, dispatch, filtered, bySid } = useStore()
  const [cellSize, setCellSize] = useState(5)
  const [order, setOrder] = useState('count')
  const [inspection, setInspection] = useState<{ edge: NetworkEdge; basis: string[]; filter: typeof state.F } | null>(null)
  // Keep the source matrix visible while its selected edge is sent to other views.
  const current = inspection?.edge.storms === state.S && inspection.filter === state.F ? inspection : null
  const picked = current?.edge ?? null
  const sids = useMemo(() => {
    if (current) return current.basis
    const selected = new Set(state.S)
    return filtered.filter(m => !selected.size || selected.has(m.sid)).map(m => m.sid)
  }, [current, filtered, state.S])
  const net = useMemo(() => computeNetwork(data, sids, cellSize, 6), [data, sids, cellSize])
  const maxCount = Math.max(1, ...net.edges.map((e) => e.count))
  const nodeById = useMemo(() => new Map(net.nodes.map((n) => [n.id, n])), [net])

  const pickEdge = (e: NetworkEdge) => {
    setInspection({ edge: e, basis: sids, filter: state.F })
    dispatch({ type: 'select', sids: e.storms, mode: 'set' })
  }

  const topNodes = useMemo(() => {
    const nodes = [...net.nodes].sort((a, b) => b.storms - a.storms || a.lon - b.lon || a.lat - b.lat).slice(0, 14)
    return order === 'geo' ? nodes.sort((a, b) => a.lon - b.lon || a.lat - b.lat) : nodes
  }, [net, order])
  const edgeByPair = useMemo(() => {
    const m = new Map<string, NetworkEdge>()
    for (const e of net.edges) m.set(`${e.from}>${e.to}`, e)
    return m
  }, [net])

  return (
    <div className="net">
      <div className="mv-head">
        <div>
          <h3>区域迁移网络 <span className="mv-en">GRID TRANSITIONS</span></h3>
          <p className="mv-sub">
            {cellSize}° 网格内连续时次折叠为节点驻留；相邻网格跳转形成有向边，边权=经过的不同风暴数（非时次数）。
            时间间隔 &gt; 6h 不连边。点击边查看贡献风暴并联动选择集。当前 {sids.length} 场，{net.nodes.length} 节点，{net.edges.length} 边。
          </p>
        </div>
        <div className="mv-actions">
          {[2.5, 5, 10].map((c) => (
            <button key={c} className={`chip ${cellSize === c ? 'on' : ''}`} onClick={() => { setCellSize(c); setInspection(null) }}>{c}°</button>
          ))}
        </div>
      </div>

      <div className="net-grid">
        <NetworkMap features={features} net={net} nodeById={nodeById} maxCount={maxCount} picked={picked} onPick={pickEdge} />
        <div className="net-side">
          <h4>邻接矩阵 · 经过风暴最多的 {topNodes.length} 个网格</h4>
          <div className="matrix-order" aria-label="矩阵排序">
            <span>行列排序</span>
            {[['count', '经过场数'], ['geo', '从西到东']].map(([key, label]) =>
              <button key={key} className={'chip ' + (order === key ? 'on' : '')} aria-pressed={order === key}
                onClick={() => setOrder(key)}>{label}</button>)}
          </div>
          <p className="mv-note">行是起点，列是终点。坐标取网格中心，颜色越亮表示经过该有向边的风暴越多。</p>
          <AdjMatrix nodes={topNodes} size={cellSize} edgeByPair={edgeByPair} maxCount={maxCount} onPick={pickEdge} picked={picked} />
          {picked ? (
            <div className="net-detail">
              <h5>{gridLabel(picked.from, cellSize)} → {gridLabel(picked.to, cellSize)} · {picked.count} 场</h5>
              <div className="net-storms">
                {picked.storms.slice(0, 30).map((sid) => {
                  const m = bySid.get(sid)
                  return (
                    <button key={sid} className="net-storm" onClick={() => dispatch({ type: 'focus', sid })}>
                      <span className="net-storm-dot" style={{ background: m ? catColor(m.maxCat) : '#888' }} />
                      {m ? displayName(m) : sid} <span className="num">{m?.season}</span>
                    </button>
                  )
                })}
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => { setInspection(null); dispatch({ type: 'clearSelection' }) }}>清除</button>
            </div>
          ) : (
            <p className="mv-note">点击地理网络中的边或矩阵单元格，查看该迁移路径由哪些风暴贡献。</p>
          )}
        </div>
      </div>
    </div>
  )
}

function coastPath(features: GeoFeature[], view: View, size: { width: number; height: number }): string {
  let d = ''
  const ring = (pts: number[][]) => {
    pts.forEach(([lon, lat], i) => {
      const [x, y] = lonLatToPixel(view, size, lon, lat)
      d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
    })
    d += 'Z'
  }
  for (const f of features) {
    const g = f.geometry
    if (g.type === 'Polygon') (g.coordinates as number[][][]).forEach(ring)
    else if (g.type === 'MultiPolygon') (g.coordinates as number[][][][]).forEach((poly) => poly.forEach(ring))
  }
  return d
}

function NetworkMap({ features, net, nodeById, maxCount, picked, onPick }: {
  features: GeoFeature[]; net: ReturnType<typeof computeNetwork>
  nodeById: Map<string, { id: string; lon: number; lat: number; storms: number }>
  maxCount: number; picked: NetworkEdge | null; onPick: (e: NetworkEdge) => void
}) {
  const [ref, size] = useSize<HTMLDivElement>()
  const W = size.w || 600
  const H = 400
  const view = useMemo(() => fitBounds(BOUNDS, { width: W, height: H }, 20, 20), [W])
  const path = useMemo(() => coastPath(features, view, { width: W, height: H }), [features, view, W])
  const px = (lon: number, lat: number) => lonLatToPixel(view, { width: W, height: H }, lon, lat)
  const start = picked && nodeById.get(picked.from), end = picked && nodeById.get(picked.to)
  const source = start && px(start.lon, start.lat), target = end && px(end.lon, end.lat)
  return (
    <div ref={ref} className="net-map" style={{ height: H }}>
      <svg width={W} height={H}>
        <rect width={W} height={H} fill="#0a1826" />
        {/* 经纬网 */}
        {[110, 120, 130, 140, 150, 160, 170].map((lon) => {
          const [x] = px(lon, 0)
          return <line key={lon} x1={x} y1={0} x2={x} y2={H} stroke="rgba(120,150,180,0.10)" />
        })}
        {[10, 20, 30, 40, 50].map((lat) => {
          const [, y] = px(100, lat)
          return <line key={lat} x1={0} y1={y} x2={W} y2={y} stroke="rgba(120,150,180,0.10)" />
        })}
        <path d={path} fill="#13283a" stroke="rgba(143,190,216,0.35)" strokeWidth={0.6} />
        {net.edges.map((e) => {
          const a = nodeById.get(e.from)
          const b = nodeById.get(e.to)
          if (!a || !b) return null
          const [x1, y1] = px(a.lon, a.lat)
          const [x2, y2] = px(b.lon, b.lat)
          const w = 0.6 + (e.count / maxCount) * 4
          const isP = picked?.from === e.from && picked.to === e.to
          return (
            <line key={`${e.from}>${e.to}`} x1={x1} y1={y1} x2={x2} y2={y2}
              stroke={isP ? '#8fe3d8' : 'rgba(239,154,109,0.55)'} strokeWidth={isP ? w + 1.5 : w}
              strokeLinecap="round" style={{ cursor: 'pointer' }} onClick={() => onPick(e)}>
              <title>{e.from} → {e.to}: {e.count} 场风暴</title>
            </line>
          )
        })}
        {net.nodes.map((n) => {
          const [x, y] = px(n.lon, n.lat)
          return (
            <circle key={n.id} cx={x} cy={y} r={1.2 + Math.sqrt(n.storms) * 0.5}
              fill="rgba(143,227,216,0.75)" stroke="rgba(7,17,26,0.6)" strokeWidth={0.3}>
              <title>网格 {n.id}: {n.storms} 场</title>
            </circle>
          )
        })}
        {source && target && <g pointerEvents="none">
          <defs><marker id="selected-edge-arrow" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M0 0 L8 4 L0 8 Z" fill="#aafff2" /></marker></defs>
          <polyline points={source.join(',') + ' ' + [(source[0]+target[0])/2,(source[1]+target[1])/2].join(',') + ' ' + target.join(',')}
            fill="none" stroke="#aafff2" strokeWidth="2.5" markerMid="url(#selected-edge-arrow)" />
        </g>}
      </svg>
    </div>
  )
}

function AdjMatrix({ nodes, size, edgeByPair, maxCount, onPick, picked }: {
  nodes: { id: string; storms: number }[]; size: number; edgeByPair: Map<string, NetworkEdge>
  maxCount: number; onPick: (e: NetworkEdge) => void; picked: NetworkEdge | null
}) {
  const cell = 22
  const lab = size === 2.5 ? 89 : 78
  const W = lab + nodes.length * cell + 32
  const H = lab + nodes.length * cell
  const short = (id: string) => gridLabel(id, size)
  return (
    <svg width={W} viewBox={`0 0 ${W} ${H}`} style={{ maxWidth: '100%', height: 'auto' }} className="adj-svg">
      {nodes.map((n, i) => (
        <text key={'r' + n.id} x={lab - 4} y={lab + i * cell + cell / 2 + 3} textAnchor="end" className="adj-label">{short(n.id)}</text>
      ))}
      {nodes.map((n, j) => (
        <text key={'c' + n.id} x={lab + j * cell + cell / 2} y={lab - 6} textAnchor="start" className="adj-label"
          transform={`rotate(-55 ${lab + j * cell + cell / 2} ${lab - 6})`}>{short(n.id)}</text>
      ))}
      {nodes.map((a, i) => nodes.map((b, j) => {
        const e = edgeByPair.get(`${a.id}>${b.id}`)
        const v = e ? e.count : 0
        const isP = picked && e && picked.from === e.from && picked.to === e.to
        return (
          <rect key={`${a.id}-${b.id}`} x={lab + j * cell} y={lab + i * cell} width={cell - 1.5} height={cell - 1.5}
            fill={v ? `rgba(239,154,109,${0.12 + (v / maxCount) * 0.85})` : 'rgba(120,140,160,0.06)'}
            stroke={isP ? '#8fe3d8' : 'transparent'} strokeWidth={1.5} rx={2}
            role={e ? 'button' : undefined} tabIndex={e ? 0 : undefined}
            aria-label={e ? short(a.id) + ' → ' + short(b.id) + '，' + v + ' 场' : undefined}
            style={{ cursor: e ? 'pointer' : 'default' }} onClick={() => e && onPick(e)}
            onKeyDown={event => {
              if (e && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onPick(e) }
            }}>
            <title>{short(a.id)} → {short(b.id)}: {v} 场</title>
          </rect>
        )
      }))}
    </svg>
  )
}
