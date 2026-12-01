import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  DEG,
  fitBounds,
  kmPerPixel,
  latToY,
  lonToX,
  panBy,
  pixelToLonLat,
  pixelToWorld,
  splitAtDateline,
  worldToPixel,
  zoomAt,
  type Bounds,
  type Size,
  type View,
} from './projection'
import type { GeoFeature } from '../../data/load'

export interface TrackLayer {
  /** 有 id 的轨迹可悬停 / 点击 */
  id?: string
  lon: number[]
  lat: number[]
  /** 单色 */
  color?: string
  /** 逐点类别色（优先于 color） */
  colors?: (string | null)[]
  width?: number
  opacity?: number
  dash?: number[]
  /** 生长动画：只绘制到该分数索引；null 表示全部 */
  upTo?: number | null
  label?: string
  /** 是否是高亮轨迹（会加描边） */
  halo?: boolean
  /** 悬停拾取时的像素半径，0 表示不可拾取 */
  pickRadius?: number
}

export interface MapMarker {
  lon: number
  lat: number
  color: string
  size?: number
  kind?: 'dot' | 'ring' | 'pulse' | 'cross'
  label?: string
  labelDx?: number
  labelDy?: number
  labelColor?: string
}

interface Props {
  features: GeoFeature[]
  tracks: TrackLayer[]
  markers?: MapMarker[]
  view: View
  onViewChange: (v: View) => void
  onHover?: (id: string | null, x: number, y: number, idx?: number) => void
  onClick?: (id: string | null, idx?: number) => void
  onReset?: () => void
  bounds?: Bounds | null
  /** “重置视图”按钮使用的视图（通常由父组件按面板遮挡区域计算） */
  resetView?: (size: Size) => View
  className?: string
  showNote?: boolean
  /** 允许交互（拖动/缩放/拾取） */
  interactive?: boolean
  ariaLabel?: string
}

interface City {
  name: string
  lon: number
  lat: number
  rank: 1 | 2 | 3
}

// 参照城市（大致坐标，仅作地理参照，不参与任何计算）
const CITIES: City[] = [
  { name: '青岛', lon: 120.38, lat: 36.07, rank: 1 },
  { name: '上海', lon: 121.47, lat: 31.23, rank: 1 },
  { name: '台北', lon: 121.57, lat: 25.03, rank: 1 },
  { name: '香港', lon: 114.17, lat: 22.32, rank: 1 },
  { name: '马尼拉', lon: 120.98, lat: 14.6, rank: 1 },
  { name: '东京', lon: 139.69, lat: 35.68, rank: 1 },
  { name: '那霸', lon: 127.68, lat: 26.21, rank: 1 },
  { name: '关岛', lon: 144.75, lat: 13.47, rank: 1 },
  { name: '济南', lon: 117.12, lat: 36.65, rank: 2 },
  { name: '杭州', lon: 120.16, lat: 30.27, rank: 2 },
  { name: '宁波', lon: 121.55, lat: 29.87, rank: 2 },
  { name: '温州', lon: 120.67, lat: 28.0, rank: 2 },
  { name: '福州', lon: 119.3, lat: 26.08, rank: 2 },
  { name: '厦门', lon: 118.09, lat: 24.48, rank: 2 },
  { name: '广州', lon: 113.26, lat: 23.13, rank: 2 },
  { name: '海口', lon: 110.32, lat: 20.04, rank: 2 },
  { name: '大连', lon: 121.61, lat: 38.91, rank: 2 },
  { name: '首尔', lon: 126.98, lat: 37.57, rank: 2 },
  { name: '大阪', lon: 135.5, lat: 34.69, rank: 2 },
  { name: '高雄', lon: 120.31, lat: 22.62, rank: 3 },
  { name: '汕头', lon: 116.68, lat: 23.35, rank: 3 },
  { name: '南京', lon: 118.8, lat: 32.06, rank: 3 },
  { name: '武汉', lon: 114.3, lat: 30.59, rank: 3 },
  { name: '天津', lon: 117.2, lat: 39.13, rank: 3 },
  { name: '沈阳', lon: 123.43, lat: 41.8, rank: 3 },
  { name: '哈尔滨', lon: 126.53, lat: 45.8, rank: 3 },
  { name: '名古屋', lon: 136.91, lat: 35.18, rank: 3 },
  { name: '札幌', lon: 141.35, lat: 43.06, rank: 3 },
  { name: '河内', lon: 105.85, lat: 21.03, rank: 3 },
]

const LAND_FILL = '#16273c'
const LAND_FILL_2 = '#1a2d44'
const LAND_STROKE = 'rgba(110, 150, 195, 0.42)'
const GRATICULE = 'rgba(120, 170, 220, 0.13)'
const GRATICULE_TEXT = 'rgba(150, 180, 210, 0.55)'

const pathCache = new WeakMap<object, Path2D>()

function trackPath(layer: TrackLayer, upTo: number | null): Path2D {
  const key = layer
  const full = upTo === null || upTo === undefined || upTo >= layer.lon.length - 1
  if (full) {
    const cached = pathCache.get(key)
    if (cached) return cached
  }
  const p = new Path2D()
  const n = layer.lon.length
  const upto = full ? n - 1 : upTo
  const segs = splitAtDateline(layer.lon)
  for (const [s, e] of segs) {
    if (upto < s) break
    const end = Math.min(e, Math.floor(upto))
    if (end < s) continue
    p.moveTo(lonToX(layer.lon[s]), latToY(layer.lat[s]))
    for (let i = s + 1; i <= end; i++) p.lineTo(lonToX(layer.lon[i]), latToY(layer.lat[i]))
    if (!full && upto > end && end < e) {
      const f = upto - end
      const lon = layer.lon[end] + (layer.lon[end + 1] - layer.lon[end]) * f
      const lat = layer.lat[end] + (layer.lat[end + 1] - layer.lat[end]) * f
      p.lineTo(lonToX(lon), latToY(lat))
    }
  }
  if (full) pathCache.set(key, p)
  return p
}

/** 把 GeoJSON 多边形转换为世界坐标 Path2D */
function buildLandPath(features: GeoFeature[]): Path2D {
  const p = new Path2D()
  const ring = (coords: number[][]) => {
    if (!coords.length) return
    p.moveTo(lonToX(coords[0][0]), latToY(coords[0][1]))
    for (let i = 1; i < coords.length; i++) p.lineTo(lonToX(coords[i][0]), latToY(coords[i][1]))
    p.closePath()
  }
  for (const f of features) {
    const g: any = f.geometry
    if (g.type === 'Polygon') {
      for (const r of g.coordinates as number[][][]) ring(r)
    } else if (g.type === 'MultiPolygon') {
      for (const poly of g.coordinates as number[][][][]) for (const r of poly) ring(r)
    }
  }
  return p
}

export default function CoastMap(props: Props) {
  const {
    features,
    tracks,
    markers = [],
    view,
    onViewChange,
    onHover,
    onClick,
    onReset,
    bounds,
    className,
    showNote = true,
    interactive = true,
    ariaLabel = '西北太平洋台风轨迹地图',
  } = props

  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const baseRef = useRef<HTMLCanvasElement | null>(null)
  const baseViewRef = useRef<View | null>(null)
  // 背景轨迹缓存层：播放时只重绘选中轨迹，避免每帧重绘全部 1318 条轨迹
  const trackCacheRef = useRef<HTMLCanvasElement | null>(null)
  const trackCacheKeyRef = useRef('')
  const landPathRef = useRef<Path2D | null>(null)
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  const rafRef = useRef(0)
  const dirtyRef = useRef(true)
  const lastViewChangeRef = useRef(0)
  const dragRef = useRef<{ x: number; y: number; moved: number; view: View } | null>(null)
  const pointersRef = useRef(new Map<number, { x: number; y: number }>())
  const pinchRef = useRef<{ dist: number; view: View } | null>(null)
  const propsRef = useRef(props)
  propsRef.current = props

  // ---------- 尺寸 ----------
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect
      setSize({ width: Math.max(1, Math.floor(r.width)), height: Math.max(1, Math.floor(r.height)) })
    })
    ro.observe(el)
    setSize({ width: el.clientWidth, height: el.clientHeight })
    return () => ro.disconnect()
  }, [])

  // ---------- 海岸线 Path2D ----------
  useEffect(() => {
    if (features.length) landPathRef.current = buildLandPath(features)
    dirtyRef.current = true
  }, [features])

  // 画单条轨迹（静态缓存层与动态层共用，确保渲染结果一致）
  const strokeTrackLayer = (ctx: CanvasRenderingContext2D, layer: TrackLayer, s: number) => {
    const worldStroke = (px: number) => px / s
    const upto = layer.upTo ?? null
    const path = trackPath(layer, upto)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    if (layer.halo) {
      ctx.strokeStyle = 'rgba(2, 8, 16, 0.75)'
      ctx.lineWidth = worldStroke((layer.width ?? 2) + 2.5)
      ctx.setLineDash([])
      ctx.stroke(path)
    }
    ctx.globalAlpha = layer.opacity ?? 1
    if (layer.colors) {
      const n = layer.lon.length
      const segs = splitAtDateline(layer.lon)
      const uptoN = upto === null ? n - 1 : upto
      ctx.lineWidth = worldStroke(layer.width ?? 2.4)
      for (const [sIdx, eIdx] of segs) {
        for (let i = sIdx; i < eIdx; i++) {
          if (i > uptoN) break
          const c = layer.colors[i] ?? layer.colors[i + 1] ?? '#4a5f78'
          ctx.strokeStyle = c
          ctx.beginPath()
          ctx.moveTo(lonToX(layer.lon[i]), latToY(layer.lat[i]))
          let ex = layer.lon[i + 1]
          let ey = layer.lat[i + 1]
          if (uptoN < i + 1) {
            const f = uptoN - i
            ex = layer.lon[i] + (layer.lon[i + 1] - layer.lon[i]) * f
            ey = layer.lat[i] + (layer.lat[i + 1] - layer.lat[i]) * f
          }
          ctx.lineTo(lonToX(ex), latToY(ey))
          ctx.stroke()
        }
      }
    } else {
      ctx.strokeStyle = layer.color ?? '#4fd1e8'
      ctx.lineWidth = worldStroke(layer.width ?? 2)
      ctx.setLineDash(layer.dash ? layer.dash.map((d) => d / s) : [])
      ctx.stroke(path)
      ctx.setLineDash([])
    }
    ctx.globalAlpha = 1
  }

  // ---------- 完整绘制 ----------
  const fullRender = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || size.width === 0) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const W = size.width
    const H = size.height
    if (!baseRef.current) baseRef.current = document.createElement('canvas')
    const base = baseRef.current
    if (base.width !== Math.round(W * dpr) || base.height !== Math.round(H * dpr)) {
      base.width = Math.round(W * dpr)
      base.height = Math.round(H * dpr)
    }
    const ctx = base.getContext('2d')
    if (!ctx) return
    const { tracks: trs } = propsRef.current
    const mks = propsRef.current.markers ?? []
    const v = view

    // 海洋底色
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const grad = ctx.createLinearGradient(0, 0, W * 0.3, H)
    grad.addColorStop(0, '#071526')
    grad.addColorStop(0.55, '#081a2d')
    grad.addColorStop(1, '#0a1f35')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, W, H)
    // 轻微深海光晕（纯装饰，不代表任何数据）
    const glow = ctx.createRadialGradient(W * 0.62, H * 0.35, 0, W * 0.62, H * 0.35, Math.max(W, H) * 0.55)
    glow.addColorStop(0, 'rgba(40, 110, 160, 0.16)')
    glow.addColorStop(1, 'rgba(40, 110, 160, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, W, H)

    // 世界坐标变换（y 轴翻转）
    const s = v.scale
    ctx.setTransform(dpr * s, 0, 0, -dpr * s, dpr * (W / 2 - v.cx * s), dpr * (H / 2 + v.cy * s))
    const worldStroke = (px: number) => px / s

    // 经纬网
    const [w0, w1] = pixelToWorld(v, size, 0, 0)
    const [w2, w3] = pixelToWorld(v, size, W, H)
    const lonMin = Math.floor(w0 / DEG / 10) * 10
    const lonMax = Math.ceil(w2 / DEG / 10) * 10
    const latMin = Math.floor(w3 / DEG / 10) * 10
    const latMax = Math.ceil(w1 / DEG / 10) * 10
    ctx.lineWidth = worldStroke(0.7)
    ctx.strokeStyle = GRATICULE
    ctx.beginPath()
    for (let lon = lonMin; lon <= lonMax; lon += 10) {
      const x = lonToX(lon)
      ctx.moveTo(x, latToY(-85))
      ctx.lineTo(x, latToY(85))
    }
    for (let lat = Math.max(-80, latMin); lat <= Math.min(80, latMax); lat += 10) {
      const y = latToY(lat)
      ctx.moveTo(-Math.PI, y)
      ctx.lineTo(Math.PI, y)
    }
    ctx.stroke()

    // 陆地
    const land = landPathRef.current
    if (land) {
      ctx.fillStyle = LAND_FILL
      ctx.fill(land)
      ctx.strokeStyle = LAND_STROKE
      ctx.lineWidth = worldStroke(0.8)
      ctx.stroke(land)
      // 第二层填充：稍亮的近岸渐变（仅装饰）
      ctx.fillStyle = LAND_FILL_2
      ctx.globalAlpha = 0.35
      ctx.fill(land)
      ctx.globalAlpha = 1
    }

    // 轨迹分层：不带 upTo 的背景轨迹（1318 条）缓存到离屏层，按视图复用；
    // 仅带 upTo 的选中/播放轨迹每帧重绘，避免播放时每帧重绘全部轨迹造成卡顿
    const staticTracks = trs.filter((l) => l.upTo === undefined || l.upTo === null)
    const dynTracks = trs.filter((l) => l.upTo !== undefined && l.upTo !== null)
    if (!trackCacheRef.current) trackCacheRef.current = document.createElement('canvas')
    const tc = trackCacheRef.current
    if (tc.width !== base.width || tc.height !== base.height) {
      tc.width = base.width
      tc.height = base.height
    }
    const cacheKey = [v.cx, v.cy, v.scale, W, H, dpr, staticTracks.length, staticTracks.map((l) => l.id).join(',')].join('|')
    if (trackCacheKeyRef.current !== cacheKey) {
      const tctx = tc.getContext('2d')
      if (tctx) {
        tctx.setTransform(1, 0, 0, 1, 0, 0)
        tctx.clearRect(0, 0, tc.width, tc.height)
        tctx.setTransform(dpr * s, 0, 0, -dpr * s, dpr * (W / 2 - v.cx * s), dpr * (H / 2 + v.cy * s))
        for (const layer of [...staticTracks].sort((a, b) => (a.halo ? 1 : 0) - (b.halo ? 1 : 0))) {
          strokeTrackLayer(tctx, layer, s)
        }
      }
      trackCacheKeyRef.current = cacheKey
    }
    // 回到像素空间贴回缓存层，再切回世界坐标画动态轨迹
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(tc, 0, 0)
    ctx.setTransform(dpr * s, 0, 0, -dpr * s, dpr * (W / 2 - v.cx * s), dpr * (H / 2 + v.cy * s))
    for (const layer of [...dynTracks].sort((a, b) => (a.halo ? 1 : 0) - (b.halo ? 1 : 0))) {
      strokeTrackLayer(ctx, layer, s)
    }

    // ---------- 屏幕空间元素 ----------
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.textBaseline = 'middle'

    // 经纬网标注
    ctx.font = '11px ' + getComputedStyle(document.body).fontFamily
    ctx.fillStyle = GRATICULE_TEXT
    ctx.textAlign = 'center'
    for (let lon = lonMin; lon <= lonMax; lon += W < 520 ? 20 : 10) {
      const [px] = worldToPixel(v, size, lonToX(lon), 0)
      if (px > 20 && px < W - 20) ctx.fillText(`${Math.abs(lon)}°${lon >= 0 ? 'E' : 'W'}`, px, H - 9)
    }
    ctx.textAlign = 'left'
    for (let lat = Math.max(-80, latMin); lat <= Math.min(80, latMax); lat += 10) {
      const [, py] = worldToPixel(v, size, 0, latToY(lat))
      if (py > 60 && py < H - 24) ctx.fillText(`${Math.abs(lat)}°${lat >= 0 ? 'N' : 'S'}`, 8, py)
    }

    // 城市参照
    const minScale = s >= 1600 ? 3 : s >= 650 ? 2 : 1
    const placed: Array<[number, number, number, number]> = []
    ctx.textAlign = 'left'
    for (const c of CITIES) {
      if (c.rank > minScale) continue
      const [px, py] = worldToPixel(v, size, lonToX(c.lon), latToY(c.lat))
      if (px < -40 || py < 40 || px > W + 40 || py > H + 20) continue
      const w = c.name.length * 12 + 16
      const rect: [number, number, number, number] = [px + 6, py - 8, px + 6 + w, py + 8]
      if (placed.some((r) => !(rect[2] < r[0] || rect[0] > r[2] || rect[3] < r[1] || rect[1] > r[3]))) continue
      placed.push(rect)
      ctx.fillStyle = 'rgba(200, 220, 240, 0.75)'
      ctx.beginPath()
      ctx.arc(px, py, 1.8, 0, Math.PI * 2)
      ctx.fill()
      ctx.font = (c.rank === 1 ? 12 : 11) + 'px ' + getComputedStyle(document.body).fontFamily
      ctx.fillStyle = c.rank === 1 ? 'rgba(214, 228, 242, 0.9)' : 'rgba(170, 195, 220, 0.75)'
      ctx.strokeStyle = 'rgba(4, 8, 15, 0.85)'
      ctx.lineWidth = 3
      ctx.strokeText(c.name, px + 7, py)
      ctx.fillText(c.name, px + 7, py)
    }

    // 标记（先登记所有标记点的占位，再为文字标签做简易避让，减少标签互相压盖）
    const pos = mks.map((m) => ({ m, p: worldToPixel(v, size, lonToX(m.lon), latToY(m.lat)) as [number, number] }))
    for (const { p } of pos) {
      if (p[0] < -50 || p[1] < -50 || p[0] > W + 50 || p[1] > H + 50) continue
      placed.push([p[0] - 7, p[1] - 7, p[0] + 7, p[1] + 7])
    }
    ctx.font = '600 12px ' + getComputedStyle(document.body).fontFamily
    for (const { m, p } of pos) {
      const [px, py] = p
      if (px < -50 || py < -50 || px > W + 50 || py > H + 50) continue
      const r = m.size ?? 6
      const kind = m.kind ?? 'dot'
      ctx.save()
      if (kind === 'pulse') {
        const t = Date.now() / 1000
        const rr = r + 6 + 6 * ((t % 1.6) / 1.6)
        ctx.globalAlpha = 0.5 * (1 - (t % 1.6) / 1.6)
        ctx.fillStyle = m.color
        ctx.beginPath()
        ctx.arc(px, py, rr, 0, Math.PI * 2)
        ctx.fill()
        ctx.globalAlpha = 1
      }
      if (kind === 'ring') {
        ctx.strokeStyle = m.color
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(px, py, r + 3, 0, Math.PI * 2)
        ctx.stroke()
      }
      if (kind === 'cross') {
        ctx.strokeStyle = m.color
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(px - r, py - r)
        ctx.lineTo(px + r, py + r)
        ctx.moveTo(px - r, py + r)
        ctx.lineTo(px + r, py - r)
        ctx.stroke()
      } else {
        ctx.fillStyle = 'rgba(4, 8, 15, 0.85)'
        ctx.beginPath()
        ctx.arc(px, py, r + 2, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = m.color
        ctx.beginPath()
        ctx.arc(px, py, r, 0, Math.PI * 2)
        ctx.fill()
      }
      if (m.label) {
        const dx = m.labelDx ?? 12
        const dy = m.labelDy ?? 0
        const tw = ctx.measureText(m.label).width + 4
        const th = 15
        // 候选位置：给定偏移 → 垂直翻转 → 水平翻转 → 对角 → 更远处
        const cands: Array<{ x: number; y: number; align: CanvasTextAlign }> = [
          { x: px + dx, y: py + dy, align: 'left' },
          { x: px + dx, y: py - dy, align: 'left' },
          { x: px - dx, y: py + dy, align: 'right' },
          { x: px - dx, y: py - dy, align: 'right' },
          { x: px + dx, y: py + dy * 2 + 8, align: 'left' },
          { x: px - dx, y: py + dy * 2 + 8, align: 'right' },
        ]
        let pickC: (typeof cands)[number] | null = null
        for (const c of cands) {
          const x0 = c.align === 'left' ? c.x : c.x - tw
          const rect: [number, number, number, number] = [x0 - 2, c.y - th / 2, x0 + tw + 2, c.y + th / 2]
          const hit = placed.some((rr) => !(rect[2] < rr[0] || rect[0] > rr[2] || rect[3] < rr[1] || rect[1] > rr[3]))
          if (!hit) {
            pickC = c
            placed.push(rect)
            break
          }
        }
        if (!pickC) pickC = cands[0]
        ctx.textAlign = pickC.align
        ctx.lineWidth = 4
        ctx.strokeStyle = 'rgba(4, 8, 15, 0.9)'
        ctx.strokeText(m.label, pickC.x, pickC.y)
        ctx.fillStyle = m.labelColor ?? '#e9f1f8'
        ctx.fillText(m.label, pickC.x, pickC.y)
        ctx.textAlign = 'left'
      }
      ctx.restore()
    }

    // 比例尺
    const centerLat = pixelToLonLat(v, size, W / 2, H / 2).lat
    const kmpp = kmPerPixel(v, centerLat)
    const target = 110
    const raw = target * kmpp
    const pow = Math.pow(10, Math.floor(Math.log10(raw)))
    const nice = [1, 2, 5, 10].map((m) => m * pow).reduce((best, cur) => (Math.abs(cur - raw) < Math.abs(best - raw) ? cur : best), pow)
    const barPx = nice / kmpp
    if (barPx > 30 && barPx < 600) {
      const x0 = W - 24 - barPx
      const y0 = H - 30
      ctx.strokeStyle = 'rgba(220, 235, 250, 0.8)'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(x0, y0 - 4)
      ctx.lineTo(x0, y0)
      ctx.lineTo(x0 + barPx, y0)
      ctx.lineTo(x0 + barPx, y0 - 4)
      ctx.stroke()
      ctx.font = '11px ' + getComputedStyle(document.body).fontFamily
      ctx.fillStyle = 'rgba(220, 235, 250, 0.8)'
      ctx.textAlign = 'center'
      const label = nice >= 1 ? `${nice} km` : `${nice * 1000} m`
      ctx.fillText(label, x0 + barPx / 2, y0 - 12)
    }

    baseViewRef.current = v
    dirtyRef.current = false
  }, [size, view])

  // ---------- 合成到屏幕 ----------
  const present = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || size.width === 0) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const cw = Math.round(size.width * dpr)
    const ch = Math.round(size.height * dpr)
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw
      canvas.height = ch
    }
    const ctx = canvas.getContext('2d')
    const base = baseRef.current
    if (!ctx || !base) return
    const bv = baseViewRef.current
    const v = view
    if (bv && (bv.cx !== v.cx || bv.cy !== v.cy || bv.scale !== v.scale)) {
      // 基底与当前视图不一致：先做近似变换显示，稍后再完整重绘
      const k = v.scale / bv.scale
      const tx = size.width / 2 - (v.cx - bv.cx) * v.scale
      const ty = size.height / 2 + (v.cy - bv.cy) * v.scale
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, cw, ch)
      ctx.imageSmoothingEnabled = true
      ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (tx - (size.width / 2) * k), dpr * (ty - (size.height / 2) * k))
      ctx.drawImage(base, 0, 0, base.width, base.height, 0, 0, size.width, size.height)
    } else {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, cw, ch)
      ctx.drawImage(base, 0, 0)
    }
  }, [size, view])

  // 始终通过 ref 调用最新的绘制闭包：避免 ResizeObserver 首帧（size 仍为 0）时排队的那一帧
  // 持有旧的 fullRender/present 而直接空转返回，导致画布永不重绘（首页曾因此全黑）。
  const latestRef = useRef({ fullRender, present, view })
  latestRef.current = { fullRender, present, view }
  const sizeRef = useRef(size)
  sizeRef.current = size

  const schedule = useCallback(() => {
    if (rafRef.current) return
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0
      const L = latestRef.current
      const now = performance.now()
      const bv = baseViewRef.current
      const stale = dirtyRef.current || !bv || bv.cx !== L.view.cx || bv.cy !== L.view.cy || bv.scale !== L.view.scale
      const idle = now - lastViewChangeRef.current > 70
      if (stale && idle && sizeRef.current.width > 0) {
        L.fullRender()
        L.present()
      } else {
        L.present()
        if (stale) schedule()
      }
    })
  }, [])

  useEffect(() => {
    dirtyRef.current = true
    schedule()
  }, [tracks, markers, schedule, features])

  useEffect(() => {
    lastViewChangeRef.current = performance.now()
    schedule()
  }, [view, schedule])

  // 脉冲标记需要持续刷新
  useEffect(() => {
    if (!markers.some((m) => m.kind === 'pulse')) return
    let raf = 0
    const loop = () => {
      raf = requestAnimationFrame(() => {
        // 仅重绘屏幕层中的脉冲：用低成本方式——在 present 之上叠加
        const canvas = canvasRef.current
        const ctx = canvas?.getContext('2d')
        if (canvas && ctx && baseViewRef.current) {
          const dpr = Math.min(2, window.devicePixelRatio || 1)
          const v = view
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
          for (const m of markers) {
            if (m.kind !== 'pulse') continue
            const [px, py] = worldToPixel(v, size, lonToX(m.lon), latToY(m.lat))
            const t = (Date.now() / 1000) % 1.6 / 1.6
            ctx.beginPath()
            ctx.arc(px, py, (m.size ?? 6) + 6 + 8 * t, 0, Math.PI * 2)
            ctx.fillStyle = m.color
            ctx.globalAlpha = 0.45 * (1 - t)
            ctx.fill()
            ctx.globalAlpha = 1
          }
        }
        loop()
      })
    }
    loop()
    return () => cancelAnimationFrame(raf)
  }, [markers, size, view])

  // ---------- 交互 ----------
  const pick = useCallback(
    (px: number, py: number): { id: string; idx: number } | null => {
      let best: { id: string; idx: number } | null = null
      let bestD = 12
      for (const layer of propsRef.current.tracks) {
        if (!layer.id || layer.pickRadius === 0) continue
        const radius = layer.pickRadius ?? 10
        for (let i = 0; i < layer.lon.length; i++) {
          const [x, y] = worldToPixel(view, size, lonToX(layer.lon[i]), latToY(layer.lat[i]))
          const d = Math.hypot(x - px, y - py)
          if (d < Math.min(radius, bestD)) {
            bestD = d
            best = { id: layer.id, idx: i }
          }
        }
      }
      return best
    },
    [view, size],
  )

  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!propsRef.current.interactive) return
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const factor = Math.exp(-e.deltaY * 0.0016)
      propsRef.current.onViewChange(zoomAt(propsRef.current.view, size, e.clientX - rect.left, e.clientY - rect.top, factor))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [size])

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive) return
    const rect = e.currentTarget.getBoundingClientRect()
    const px = e.clientX - rect.left
    const py = e.clientY - rect.top
    ;(e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId)
    pointersRef.current.set(e.pointerId, { x: px, y: py })
    if (pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()]
      pinchRef.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), view }
      dragRef.current = null
    } else {
      dragRef.current = { x: px, y: py, moved: 0, view }
    }
  }
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const px = e.clientX - rect.left
    const py = e.clientY - rect.top
    if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, { x: px, y: py })
    if (pinchRef.current && pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      if (pinchRef.current.dist > 0) {
        const mx = (a.x + b.x) / 2
        const my = (a.y + b.y) / 2
        const k = dist / pinchRef.current.dist
        onViewChange(zoomAt(pinchRef.current.view, size, mx, my, k))
      }
      return
    }
    const d = dragRef.current
    if (d) {
      const dx = px - d.x
      const dy = py - d.y
      d.moved = Math.max(d.moved, Math.hypot(dx, dy))
      if (d.moved > 3) {
        onViewChange(panBy(d.view, -dx, -dy))
        onHover?.(null, 0, 0)
      }
      return
    }
    if (!interactive) return
    const hit = pick(px, py)
    el_cursor(e.currentTarget, hit ? 'pointer' : 'grab')
    onHover?.(hit?.id ?? null, e.clientX, e.clientY, hit?.idx)
  }
  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId)
    if (pointersRef.current.size < 2) pinchRef.current = null
    const d = dragRef.current
    dragRef.current = null
    if (d && d.moved <= 3 && interactive) {
      const rect = e.currentTarget.getBoundingClientRect()
      const hit = pick(e.clientX - rect.left, e.clientY - rect.top)
      onClick?.(hit?.id ?? null, hit?.idx)
    }
  }
  const el_cursor = (el: HTMLCanvasElement, c: string) => {
    if (el.style.cursor !== c) el.style.cursor = c
  }

  const onKeyDown = (e: KeyboardEvent<HTMLCanvasElement>) => {
    if (!interactive) return
    const k = e.key
    if (k === '+' || k === '=') {
      e.preventDefault()
      onViewChange(zoomAt(view, size, size.width / 2, size.height / 2, 1.5))
    } else if (k === '-' || k === '_') {
      e.preventDefault()
      onViewChange(zoomAt(view, size, size.width / 2, size.height / 2, 1 / 1.5))
    } else if (k.startsWith('Arrow')) {
      e.preventDefault()
      const step = 90
      if (k === 'ArrowLeft') onViewChange(panBy(view, step, 0))
      if (k === 'ArrowRight') onViewChange(panBy(view, -step, 0))
      if (k === 'ArrowUp') onViewChange(panBy(view, 0, step))
      if (k === 'ArrowDown') onViewChange(panBy(view, 0, -step))
    } else if (k === '0' || k === 'Home') {
      e.preventDefault()
      onReset?.()
    }
  }

  const zoomButtons = useMemo(
    () => (
      <div className="map-zoom" role="group" aria-label="地图缩放">
        <button className="map-zoom-btn" aria-label="放大" onClick={() => onViewChange(zoomAt(view, size, size.width / 2, size.height / 2, 1.6))}>
          +
        </button>
        <button className="map-zoom-btn" aria-label="缩小" onClick={() => onViewChange(zoomAt(view, size, size.width / 2, size.height / 2, 1 / 1.6))}>
          −
        </button>
        <button
          className="map-zoom-btn"
          aria-label="重置视图"
          onClick={() => {
            if (propsRef.current.resetView) onViewChange(propsRef.current.resetView(size))
            else if (bounds) onViewChange(fitBounds(bounds, size, 70, 90))
            else onReset?.()
          }}
        >
          ⌖
        </button>
      </div>
    ),
    [view, size, bounds, onViewChange, onReset],
  )

  return (
    <div className={`map-wrap ${className ?? ''}`} ref={wrapRef}>
      <canvas
        ref={canvasRef}
        className="map-canvas"
        tabIndex={0}
        aria-label={ariaLabel}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => {
          if (!dragRef.current) onHover?.(null, 0, 0)
        }}
        style={{ cursor: 'grab' }}
      />
      {zoomButtons}
      {showNote && (
        <div className="map-note">
          Web Mercator 投影 · 海岸线：Natural Earth 50m · 轨迹为风暴中心记录点，不代表风圈或影响范围
        </div>
      )}
    </div>
  )
}
