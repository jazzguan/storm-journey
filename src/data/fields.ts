// 真实 ERA5 格点场加载器：manifest + 每时次 float16 二进制 → Float32Array。
// 数据来源与口径见 public/data/web_fields/manifest.json 及 docs/methods.md。
export interface FieldArrayMeta {
  name: string
  dtype: string
  shape: number[]
  units: string
  offset: number
  bytes: number
  levels?: number[]
}
export interface FieldTimestep {
  tag: string
  time: string
  file: string
  bytes: number
  demo: boolean
  rhRange: [number, number]
}
export interface FieldManifest {
  source: string
  license: string
  region: { lon: [number, number]; lat: [number, number] }
  axes: { lat: number[]; lon: number[]; level_hPa: number[]; selectedLevels_hPa: number[]; latOrder: string; lonOrder: string; levelOrder: string }
  shape: { nlat: number; nlon: number; nlevel: number }
  nodata: string
  rhNote: string
  heightNote: string
  arrays: FieldArrayMeta[]
  timesteps: FieldTimestep[]
  bytesPerTimestep: number
}

export interface FieldData {
  [name: string]: Float32Array
}

/** IEEE 754 half → float32 */
export function f16ToF32(h: number): number {
  const s = (h & 0x8000) >> 15
  const e = (h & 0x7c00) >> 10
  const f = h & 0x03ff
  if (e === 0) return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024)
  if (e === 0x1f) return f ? NaN : (s ? -1 : 1) * Infinity
  return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024)
}

export function decodeF16(buf: ArrayBuffer, offset: number, count: number): Float32Array {
  const u16 = new Uint16Array(buf, offset, count)
  const out = new Float32Array(count)
  for (let i = 0; i < count; i++) out[i] = f16ToF32(u16[i])
  return out
}

let manifestPromise: Promise<FieldManifest> | null = null
export function loadFieldManifest(): Promise<FieldManifest> {
  if (!manifestPromise) {
    manifestPromise = fetch('/data/web_fields/manifest.json').then((r) => {
      if (!r.ok) throw new Error(`manifest ${r.status}`)
      return r.json()
    })
  }
  return manifestPromise
}

const cache = new Map<string, Promise<FieldData>>()
export function loadFieldTimestep(man: FieldManifest, tag: string): Promise<FieldData> {
  if (!cache.has(tag)) {
    const ts = man.timesteps.find((t) => t.tag === tag)
    if (!ts) return Promise.reject(new Error(`no timestep ${tag}`))
    cache.set(
      tag,
      fetch(`/data/web_fields/${ts.file}`)
        .then((r) => {
          if (!r.ok) throw new Error(`field ${r.status}`)
          return r.arrayBuffer()
        })
        .then((buf) => {
          const data: FieldData = {}
          for (const a of man.arrays) {
            const count = a.shape.reduce((x, y) => x * y, 1)
            data[a.name] = decodeF16(buf, a.offset, count)
          }
          return data
        }),
    )
  }
  return cache.get(tag)!
}

/** 取某变量在某层的 2D 切片（nlat×nlon）。rh 为 37 层；u/v/t/z 为 10 选定层。 */
export function slice2D(man: FieldManifest, data: FieldData, variable: string, levelHPa: number): { grid: Float32Array; nlat: number; nlon: number } | null {
  const { nlat, nlon } = man.shape
  if (variable === 'rh') {
    const li = man.axes.level_hPa.indexOf(levelHPa)
    if (li < 0) return null
    const arr = data.rh
    return { grid: arr.subarray(li * nlat * nlon, (li + 1) * nlat * nlon), nlat, nlon }
  }
  if (variable === 'wind') {
    const sel = man.axes.selectedLevels_hPa.indexOf(levelHPa)
    if (sel < 0) return null
    const u = data.u
    const v = data.v
    const off = sel * nlat * nlon
    const grid = new Float32Array(nlat * nlon)
    for (let i = 0; i < grid.length; i++) {
      const a = u[off + i]
      const b = v[off + i]
      grid[i] = Number.isNaN(a) || Number.isNaN(b) ? NaN : Math.hypot(a, b)
    }
    return { grid, nlat, nlon }
  }
  const map: Record<string, string> = { t: 't', u: 'u', v: 'v', z: 'z' }
  const key = map[variable]
  if (!key) return null
  const sel = man.axes.selectedLevels_hPa.indexOf(levelHPa)
  if (sel < 0) return null
  const arr = data[key]
  return { grid: arr.subarray(sel * nlat * nlon, (sel + 1) * nlat * nlon), nlat, nlon }
}