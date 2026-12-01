// Web Mercator 投影与视图变换
// 单位：世界坐标 x ∈ [-π, π]（经度弧度），y = ln(tan(π/4 + φ/2))

export interface LonLat {
  lon: number
  lat: number
}

export interface View {
  /** 视图中心的世界坐标 */
  cx: number
  cy: number
  /** 每单位世界坐标对应的像素数 */
  scale: number
}

export interface Bounds {
  minLon: number
  minLat: number
  maxLon: number
  maxLat: number
}

export const DEG = Math.PI / 180

export function lonToX(lon: number): number {
  return lon * DEG
}

export function latToY(lat: number): number {
  const phi = Math.max(-85.0511, Math.min(85.0511, lat)) * DEG
  return Math.log(Math.tan(Math.PI / 4 + phi / 2))
}

export function xToLon(x: number): number {
  return x / DEG
}

export function yToLat(y: number): number {
  return (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / DEG
}

export function toWorld(lon: number, lat: number): [number, number] {
  return [lonToX(lon), latToY(lat)]
}

export interface Size {
  width: number
  height: number
}

export function worldToPixel(v: View, size: Size, x: number, y: number): [number, number] {
  return [size.width / 2 + (x - v.cx) * v.scale, size.height / 2 - (y - v.cy) * v.scale]
}

export function pixelToWorld(v: View, size: Size, px: number, py: number): [number, number] {
  return [v.cx + (px - size.width / 2) / v.scale, v.cy - (py - size.height / 2) / v.scale]
}

export function lonLatToPixel(v: View, size: Size, lon: number, lat: number): [number, number] {
  return worldToPixel(v, size, lonToX(lon), latToY(lat))
}

export function pixelToLonLat(v: View, size: Size, px: number, py: number): LonLat {
  const [x, y] = pixelToWorld(v, size, px, py)
  return { lon: xToLon(x), lat: yToLat(y) }
}

export const MIN_SCALE = 180
export const MAX_SCALE = 400_000

export function clampScale(s: number): number {
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, s))
}

export function clampView(v: View): View {
  return { cx: v.cx, cy: Math.max(-2.5, Math.min(2.5, v.cy)), scale: clampScale(v.scale) }
}

/** 非对称内边距：地图画布中被面板遮挡的区域（像素） */
export interface Insets {
  left: number
  top: number
  right: number
  bottom: number
}

/** 在画布的可见区域（扣除面板遮挡）内适配经纬度范围，并让范围居于可见区域中心 */
export function fitRect(b: Bounds, size: Size, inset: Insets, padding = 24): View {
  const x0 = lonToX(b.minLon)
  const x1 = lonToX(b.maxLon)
  const y0 = latToY(b.minLat)
  const y1 = latToY(b.maxLat)
  const availW = Math.max(40, size.width - inset.left - inset.right - padding * 2)
  const availH = Math.max(40, size.height - inset.top - inset.bottom - padding * 2)
  const dx = Math.max(x1 - x0, 1e-6)
  const dy = Math.max(y1 - y0, 1e-6)
  const scale = clampScale(Math.min(availW / dx, availH / dy))
  // 可见区域中心（像素）→ 世界坐标
  const vcx = inset.left + (size.width - inset.left - inset.right) / 2
  const vcy = inset.top + (size.height - inset.top - inset.bottom) / 2
  const cx = (x0 + x1) / 2 - (vcx - size.width / 2) / scale
  const cy = (y0 + y1) / 2 + (vcy - size.height / 2) / scale
  return clampView({ cx, cy, scale })
}

/** 以某像素点为中心缩放（保持该点地理坐标不动） */
export function zoomAt(v: View, size: Size, px: number, py: number, factor: number): View {
  const [wx, wy] = pixelToWorld(v, size, px, py)
  const scale = clampScale(v.scale * factor)
  const cx = wx - (px - size.width / 2) / scale
  const cy = wy + (py - size.height / 2) / scale
  return clampView({ cx, cy, scale })
}

export function panBy(v: View, dxPx: number, dyPx: number): View {
  return clampView({ cx: v.cx - dxPx / v.scale, cy: v.cy + dyPx / v.scale, scale: v.scale })
}

/** 适配经纬度范围（带内边距）；处理跨 180° 的 bbox 时由调用方先归一化 */
export function fitBounds(b: Bounds, size: Size, paddingX = 60, paddingY = 60): View {
  const x0 = lonToX(b.minLon)
  const x1 = lonToX(b.maxLon)
  const y0 = latToY(b.minLat)
  const y1 = latToY(b.maxLat)
  const dx = Math.max(x1 - x0, 1e-6)
  const dy = Math.max(y1 - y0, 1e-6)
  const scale = clampScale(Math.min((size.width - paddingX * 2) / dx, (size.height - paddingY * 2) / dy))
  return clampView({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, scale })
}

/** 地面上每像素对应的公里数（在给定纬度处） */
export function kmPerPixel(v: View, lat: number): number {
  const earthKm = 40075.017 / (2 * Math.PI) // 每弧度
  return earthKm / v.scale / Math.max(0.2, Math.cos(lat * DEG))
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = 6371
  const p1 = lat1 * DEG
  const p2 = lat2 * DEG
  const dp = p2 - p1
  const dl = (lon2 - lon1) * DEG
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2
  return 2 * r * Math.asin(Math.sqrt(a))
}

/** 将经度序列按 ±180° 断开，返回若干段索引范围 */
export function splitAtDateline(lons: number[]): Array<[number, number]> {
  const segs: Array<[number, number]> = []
  let start = 0
  for (let i = 1; i < lons.length; i++) {
    if (Math.abs(lons[i] - lons[i - 1]) > 180) {
      segs.push([start, i - 1])
      start = i
    }
  }
  segs.push([start, lons.length - 1])
  return segs
}
