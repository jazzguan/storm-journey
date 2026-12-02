import { useEffect, useMemo, useRef, useState } from 'react'
import { useSize } from '../../components/ui'
import type { FieldData, FieldManifest } from '../../data/fields'
import type { GeoFeature } from '../../data/load'
import { fitBounds, lonLatToPixel, pixelToLonLat, type LonLat } from '../map/projection'
import { type Cell, type GridSlice, type Segment } from './contours'

export type RGB = [number, number, number]
interface Props {
  manifest: FieldManifest
  data: FieldData
  slice: GridSlice
  features: GeoFeature[]
  stops: RGB[]
  range: [number, number]
  unit: string
  level: number
  vectors: boolean
  segments: Segment[]
  cell: Cell | null
  onPick: (cell: Cell) => void
  center: LonLat | null
}

function colorAt(stops: RGB[], fraction: number) {
  const x = Math.max(0, Math.min(1, fraction)) * (stops.length - 1)
  const i = Math.min(Math.floor(x), stops.length - 2)
  const rgb = stops[i].map((v, k) => Math.round(v + (x - i) * (stops[i + 1][k] - v)))
  return 'rgb(' + rgb.join(',') + ')'
}

export function FieldMap({ manifest, data, slice, features, stops, range, unit, level, vectors, segments, cell, onPick, center }: Props) {
  const [ref, size] = useSize<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const [probe, setProbe] = useState<Cell | null>(null)
  const w = Math.max(1, size.w)
  const h = 412
  const { lat, lon } = manifest.axes
  const project = useMemo(() => {
    const size = { width: w, height: h }
    const view = fitBounds({ minLon: lon[0], maxLon: lon[lon.length-1], minLat: lat[lat.length-1], maxLat: lat[0] }, size, 20, 30)
    return {
      xy: (x: number, y: number) => lonLatToPixel(view, size, x, y),
      geo: (x: number, y: number) => pixelToLonLat(view, size, x, y),
    }
  }, [w, lat, lon])
  const dx = lon[1] - lon[0]
  const dy = lat[1] - lat[0]

  // Keep the expensive raster and coastline independent of pointer and threshold changes.
  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const dpr = Math.min(2, devicePixelRatio || 1)
    c.width = w * dpr
    c.height = h * dpr
    const ctx = c.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#071525'
    ctx.fillRect(0, 0, w, h)
    const xs = [...lon, lon[lon.length - 1] + dx].map(x => project.xy(x - dx / 2, 0)[0])
    const ys = [...lat, lat[lat.length - 1] + dy].map(y => project.xy(0, y - dy / 2)[1])
    const lut = Array.from({ length: 256 }, (_, i) => colorAt(stops, i / 255))
    for (let i = 0; i < slice.nlat; i++) {
      for (let j = 0; j < slice.nlon; j++) {
        const v = slice.grid[i * slice.nlon + j]
        if (!Number.isFinite(v)) continue
        const t = Math.max(0, Math.min(1, (v - range[0]) / (range[1] - range[0])))
        ctx.fillStyle = lut[Math.round(t * 255)]
        ctx.fillRect(xs[j], ys[i], xs[j+1] - xs[j] + .35, ys[i+1] - ys[i] + .35)
      }
    }
    ctx.strokeStyle = 'rgba(200,224,238,.58)'
    ctx.lineWidth = .8
    for (const f of features) {
      const g = f.geometry
      const polys = g.type === 'Polygon' ? [g.coordinates as number[][][]] : g.coordinates as number[][][][]
      for (const poly of polys) for (const ring of poly) {
        ctx.beginPath()
        ring.forEach(([x,y], i) => {
          const [px, py] = project.xy(x,y)
          if (i) ctx.lineTo(px,py)
          else ctx.moveTo(px,py)
        })
        ctx.stroke()
      }
    }
    const layer = manifest.axes.selectedLevels_hPa.indexOf(level)
    if (vectors && layer >= 0) {
      const start = layer * slice.nlat * slice.nlon
      ctx.strokeStyle = 'rgba(255,255,255,.78)'
      ctx.beginPath()
      for (let i = 2; i < lat.length; i += 6) for (let j = 2; j < lon.length; j += 6) {
        const k = start + i * slice.nlon + j
        const u = data.u[k], v = data.v[k]
        const speed = Math.hypot(u, v)
        if (!Number.isFinite(speed) || speed < .1) continue
        const [x,y] = project.xy(lon[j],lat[i])
        const ux = u/speed, uy = -v/speed
        const len = Math.min(12, 2 + speed * .4)
        const tipX = x + ux * len / 2, tipY = y + uy * len / 2
        ctx.moveTo(x - ux * len / 2, y - uy * len / 2)
        ctx.lineTo(tipX, tipY)
        ctx.lineTo(tipX - 2.5*ux + 1.5*uy, tipY - 2.5*uy - 1.5*ux)
        ctx.moveTo(tipX, tipY)
        ctx.lineTo(tipX - 2.5*ux - 1.5*uy, tipY - 2.5*uy + 1.5*ux)
      }
      ctx.stroke()
    }
  }, [manifest, data, slice, features, stops, range, level, vectors, project, w, lat, lon, dx, dy])

  const path = useMemo(() => segments.map(segment => segment.map(([j, i], k) => {
    const [x,y] = project.xy(lon[0] + j*dx, lat[0] + i*dy)
    return (k ? 'L' : 'M') + x.toFixed(2) + ',' + y.toFixed(2)
  }).join('')).join(''), [segments, project, lat, lon, dx, dy])
  const locate = (e: React.PointerEvent | React.MouseEvent, pick: boolean) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const p = project.geo(e.clientX - rect.left, e.clientY - rect.top)
    const j = (p.lon - lon[0])/dx, i = (p.lat - lat[0])/dy
    if (i < 0 || j < 0 || i > lat.length - 1 || j > lon.length - 1) {
      setProbe(null)
      return
    }
    if (pick) onPick({ row: Math.min(Math.floor(i), lat.length - 2), col: Math.min(Math.floor(j), lon.length - 2) })
    else setProbe({ row: Math.round(i), col: Math.round(j) })
  }
  const point = center && project.xy(center.lon, center.lat)
  const picked = cell && project.xy(lon[cell.col] + dx / 2, lat[cell.row] + dy / 2)
  const value = probe && slice.grid[probe.row * slice.nlon + probe.col]
  return <div ref={ref} className="field-map" style={{ height: h }}>
    <canvas ref={canvas} style={{ width: '100%', height: h, cursor: 'crosshair' }}
      aria-label="ERA5 气象场，点击查看格点单元" onPointerMove={e => locate(e, false)} onClick={e => locate(e, true)} onPointerLeave={() => setProbe(null)} />
    <svg className="field-overlay" width={w} height={h} aria-hidden="true">
      {[110, 120, 130, 140].map(x => <text key={x} className="field-coordinate" x={project.xy(x, 10)[0]} y={project.xy(x, 10)[1] + 15} textAnchor="middle">{x}°E</text>)}
      {[10, 20, 30, 40].map(y => <text key={y} className="field-coordinate" x={project.xy(108,y)[0] - 4} y={project.xy(108,y)[1]} textAnchor="end">{y}°N</text>)}
      {path && <><path d={path} fill="none" stroke="#132032" strokeWidth={3.3} /><path d={path} fill="none" stroke="#fff8dc" strokeWidth={1.6} /></>}
      {point && <circle cx={point[0]} cy={point[1]} r={5} fill="#071525" stroke="#fff" strokeWidth={2}><title>利奇马中心</title></circle>}
      {picked && <rect x={picked[0]-5} y={picked[1]-5} width={10} height={10} fill="none" stroke="#65f3f0" strokeWidth={2} />}
    </svg>
    {probe && <div className="field-probe"><b className="num">{value != null && Number.isFinite(value) ? value.toFixed(1)+' '+unit : '缺测 / 地下'}</b>
      <span>{lat[probe.row]}°N · {lon[probe.col]}°E</span></div>}
    <div className="field-legend"><span>{range[0]}</span>
      <div className="field-legend-bar" style={{ background: 'linear-gradient(90deg,' + stops.map(c=>'rgb('+c.join(',')+')').join(',')+')' }} />
      <span>{range[1]} {unit}</span></div>
  </div>
}

