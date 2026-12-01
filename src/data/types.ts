// 前端数据类型：与 scripts/build_data.py 输出的 public/data/storms.json 一一对应

export type IntOrNull = number | null

export interface StormMeta {
  sid: string
  name: string
  number: number | null
  season: number
  /** 首条记录时间，ISO UTC，例如 2019-08-04T12:00:00Z */
  start: string
  end: string
  /** 记录点数 */
  n: number
  /** 首末记录间隔（小时） */
  hours: number
  /** CMA 最大风速（kt），2 分钟平均 */
  maxCma: number | null
  /** 最大 CMA 等级（GB/T 28591-2012，0-9） */
  maxCat: number | null
  /** JMA 最低中心气压（hPa） */
  minPres: number | null
  minCmaPres: number | null
  cmaMissing: number
  jmaMissing: number
  presMissing: number
  /** IBTrACS 标记为原始（非插值）的时次数 */
  origPoints: number
  cmaMissingOrig: number
  jmaMissingOrig: number
  maxCatIsOrig: boolean
  /** IBTrACS LANDFALL==0 的时次数（表示位于陆地上或海岸线上） */
  landfalls: number
  /** 每段"位于陆地"区段的起始索引（IBTrACS 推算，3 小时分辨率） */
  landfallEpisodes: number[]
  firstLandfallIdx: number | null
  bbox: [number, number, number, number]
  lengthKm: number
  maxTurn: number
  agencies: Record<string, number>
  natures: Record<string, number>
}

export interface StormTrack {
  /** 距首条记录的小时数 */
  t: number[]
  lat: number[]
  lon: number[]
  /** CMA 2 分钟平均风速（kt） */
  cma: IntOrNull[]
  /** CMA 等级 0-9 */
  cat: IntOrNull[]
  /** JMA 10 分钟平均风速（kt），仅原始时次 */
  jma: IntOrNull[]
  /** JMA 中心气压（hPa），仅原始时次 */
  pres: IntOrNull[]
  /** CMA 中心气压（hPa） */
  cmaPres: IntOrNull[]
  nat: string[]
  /** 距最近陆地 km */
  d2l: IntOrNull[]
  /** IBTrACS 陆地段标记：0 表示未来 3h 内最近陆地距离为 0（非官方登陆次数） */
  lf: IntOrNull[]
  /** 移速 kt */
  spd: IntOrNull[]
  /** 该时次是否为 IBTrACS 插值点 */
  interp: boolean[]
  cmaOrig: boolean[]
  jmaOrig: boolean[]
}

export interface StormDataset {
  generatedAt: string
  source: {
    dataset: string
    file: string
    url: string
    sha256: string
    bytes: number
    doi: string
  }
  scope: {
    basin: string
    seasonMin: number
    seasonMax: number | null
    trackType: string
    timeUnit: string
    intensityPrimary: string
    intensitySecondary: string
  }
  stats: {
    storms: number
    points: number
    originalPoints: number
    interpolatedPoints: number
    cmaMissingPoints: number
    jmaMissingPoints: number
    cmaMissingOriginalPoints: number
    jmaMissingOriginalPoints: number
    landfallStorms: number
    perYear: Record<string, number>
    byMaxCat: Record<string, number>
  }
  protagonist: { name: string; season: number; sid: string | null }
  catNames: Record<string, string>
  natureNames: Record<string, string>
  storms: StormMeta[]
  tracks: Record<string, StormTrack>
}

/** kt → m/s */
export const KT2MS = 0.514444

export const CATEGORY_DEFS: { cat: number; label: string; color: string; range: string }[] = [
  { cat: 1, label: '热带低压', color: '#6f93b8', range: '10.8–17.1 m/s' },
  { cat: 2, label: '热带风暴', color: '#4fc0c9', range: '17.2–24.4 m/s' },
  { cat: 3, label: '强热带风暴', color: '#e9d26a', range: '24.5–32.6 m/s' },
  { cat: 4, label: '台风', color: '#f3a23e', range: '32.7–41.4 m/s' },
  { cat: 5, label: '强台风', color: '#f0713d', range: '41.5–50.9 m/s' },
  { cat: 6, label: '超强台风', color: '#e8414f', range: '≥ 51.0 m/s' },
  { cat: 9, label: '温带气旋', color: '#9fb0c2', range: '（环流属性，非强度阶梯）' },
]

export function catColor(cat: number | null | undefined): string {
  if (cat === null || cat === undefined) return '#4a5f78'
  if (cat === 7) return '#e8414f'
  if (cat <= 1) return '#6f93b8'
  const d = CATEGORY_DEFS.find((c) => c.cat === cat)
  return d ? d.color : '#4a5f78'
}

export function catLabel(cat: number | null | undefined): string {
  if (cat === null || cat === undefined) return '缺测'
  if (cat === 7) return '超强台风'
  const d = CATEGORY_DEFS.find((c) => c.cat === cat)
  return d ? d.label : '未知'
}
