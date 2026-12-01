// 风暴特征表、PCA、区域网络、层次组织的预计算（纯函数，可独立验证）
// 数据口径见 docs/methods.md。所有计算基于 public/data/storms.json（IBTrACS v04r01）。
import { KT2MS, type StormDataset, type StormMeta, type StormTrack } from './types'

export interface FeatureDef {
  key: string
  label: string
  unit: string
  desc: string
}

export const FEATURE_DEFS: FeatureDef[] = [
  { key: 'duration', label: '记录时长', unit: 'h', desc: '首末记录时间差（非生命期）' },
  { key: 'length', label: '轨迹长度', unit: 'km', desc: '相邻记录点大圆距离之和' },
  { key: 'peak', label: '峰值风速', unit: 'm/s', desc: 'CMA 2分钟平均，原始时次优先' },
  { key: 'minPres', label: '最低气压', unit: 'hPa', desc: 'CMA 中心气压最小值' },
  { key: 'speed', label: '移速中位数', unit: 'kt', desc: 'IBTrACS STORM_SPEED 中位数' },
  { key: 'coverage', label: '原始覆盖率', unit: '%', desc: '原始时次/全部时次' },
  { key: 'delta24', label: '最大24h增强', unit: 'm/s', desc: '同口径严格24h配对的最大增强' },
  { key: 'turn', label: '最大转向', unit: '°', desc: '相邻段方位角最大变化' },
]

export interface StormFeatures {
  sid: string
  values: (number | null)[] // 与 FEATURE_DEFS 对齐
}

function median(arr: number[]): number | null {
  if (!arr.length) return null
  const s = [...arr].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** 严格 24h、同 CMA 原始口径的最大增强（m/s）。配对不足返回 null。 */
export function maxDelta24h(track: StormTrack, startMs: number): number | null {
  const pairs: number[] = []
  const byTime = new Map<number, number>()
  for (let i = 0; i < track.t.length; i++) {
    if (track.cmaOrig[i] && track.cma[i] !== null) {
      const ms = startMs + track.t[i] * 3600000
      byTime.set(ms, track.cma[i]!)
    }
  }
  for (const [ms, v] of byTime) {
    const nxt = byTime.get(ms + 24 * 3600000)
    if (nxt !== undefined) pairs.push((nxt - v) * KT2MS)
  }
  if (pairs.length < 1) return null
  return Math.max(...pairs)
}

export function computeFeatures(data: StormDataset): StormFeatures[] {
  return data.storms.map((m) => {
    const tr = data.tracks[m.sid]
    const startMs = new Date(m.start).getTime()
    const spd = tr.spd.filter((v): v is number => v !== null)
    const values: (number | null)[] = [
      m.hours,
      m.lengthKm,
      m.maxCma !== null ? m.maxCma * KT2MS : null,
      m.minCmaPres,
      median(spd),
      m.n > 0 ? (m.origPoints / m.n) * 100 : null,
      maxDelta24h(tr, startMs),
      m.maxTurn,
    ]
    return { sid: m.sid, values }
  })
}

export interface PCAResult {
  n: number // 参与拟合的完整样本数
  excluded: number
  mean: number[]
  std: number[]
  components: number[][] // [pc][feature] 载荷
  explainedVariance: number[] // 比例
  eigenvalues: number[]
  scores: { sid: string; x: number; y: number }[]
  featureKeys: string[]
}

/** Jacobi 特征值分解（实对称矩阵），返回降序特征值与特征向量（列）。 */
export function jacobiEigen(a: number[][]): { values: number[]; vectors: number[][] } {
  const n = a.length
  const m = a.map((r) => [...r])
  const v: number[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)))
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += m[i][j] * m[i][j]
    if (off < 1e-12) break
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(m[p][q]) < 1e-15) continue
        const theta = (m[q][q] - m[p][p]) / (2 * m[p][q])
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1))
        const c = 1 / Math.sqrt(t * t + 1)
        const s = t * c
        for (let k = 0; k < n; k++) {
          const mkp = m[k][p]
          const mkq = m[k][q]
          m[k][p] = c * mkp - s * mkq
          m[k][q] = s * mkp + c * mkq
        }
        for (let k = 0; k < n; k++) {
          const mpk = m[p][k]
          const mqk = m[q][k]
          m[p][k] = c * mpk - s * mqk
          m[q][k] = s * mpk + c * mqk
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k][p]
          const vkq = v[k][q]
          v[k][p] = c * vkp - s * vkq
          v[k][q] = s * vkp + c * vkq
        }
      }
    }
  }
  const idx = Array.from({ length: n }, (_, i) => i).sort((i, j) => m[j][j] - m[i][i])
  const values = idx.map((i) => m[i][i])
  const vectors = idx.map((i) => v.map((row) => row[i])) // 每个特征向量（列）
  return { values, vectors }
}

/** PCA：z-score 标准化 + 完整样本子集 + 协方差特征分解。固定可复现。 */
export function computePCA(features: StormFeatures[], featureKeys: string[]): PCAResult {
  const idxs = featureKeys.map((k) => FEATURE_DEFS.findIndex((f) => f.key === k))
  const complete = features.filter((f) => idxs.every((i) => f.values[i] !== null))
  const excluded = features.length - complete.length
  const d = idxs.length
  const n = complete.length
  const X = complete.map((f) => idxs.map((i) => f.values[i] as number))
  const mean = Array.from({ length: d }, (_, j) => X.reduce((a, r) => a + r[j], 0) / Math.max(1, n))
  const std = Array.from({ length: d }, (_, j) => {
    const v = X.reduce((a, r) => a + (r[j] - mean[j]) ** 2, 0) / Math.max(1, n - 1)
    return Math.sqrt(v) || 1
  })
  const Z = X.map((r) => r.map((v, j) => (v - mean[j]) / std[j]))
  // 协方差矩阵 (d×d)
  const cov = Array.from({ length: d }, () => Array(d).fill(0))
  for (let i = 0; i < d; i++) {
    for (let j = 0; j <= i; j++) {
      let s = 0
      for (let k = 0; k < n; k++) s += Z[k][i] * Z[k][j]
      const c = s / Math.max(1, n - 1)
      cov[i][j] = c
      cov[j][i] = c
    }
  }
  const { values, vectors } = jacobiEigen(cov)
  const total = values.reduce((a, b) => a + Math.max(0, b), 0) || 1
  const explainedVariance = values.map((v) => Math.max(0, v) / total)
  const scores = complete.map((f, k) => ({
    sid: f.sid,
    x: Z[k].reduce((a, z, j) => a + z * vectors[0][j], 0),
    y: Z[k].reduce((a, z, j) => a + z * vectors[1][j], 0),
  }))
  return { n, excluded, mean, std, components: vectors, explainedVariance, eigenvalues: values, scores, featureKeys }
}

/** 标准化特征空间的欧氏距离与逐维贡献（用于近邻解释）。 */
export function featureDistance(a: StormFeatures, b: StormFeatures, featureKeys: string[], pca: PCAResult): { dist: number; contrib: { key: string; diff: number; sq: number }[] } | null {
  const idxs = featureKeys.map((k) => FEATURE_DEFS.findIndex((f) => f.key === k))
  const contrib: { key: string; diff: number; sq: number }[] = []
  let sum = 0
  for (let j = 0; j < idxs.length; j++) {
    const va = a.values[idxs[j]]
    const vb = b.values[idxs[j]]
    if (va === null || vb === null) return null
    const za = (va - pca.mean[j]) / pca.std[j]
    const zb = (vb - pca.mean[j]) / pca.std[j]
    const diff = za - zb
    const sq = diff * diff
    sum += sq
    contrib.push({ key: featureKeys[j], diff, sq })
  }
  contrib.sort((x, y) => y.sq - x.sq)
  return { dist: Math.sqrt(sum), contrib }
}

// ---------- 区域迁移网络（5° 网格） ----------
export interface NetworkEdge {
  from: string // "i,j" 网格索引
  to: string
  storms: string[] // 贡献风暴 SID（去重）
  count: number // 不同风暴数（主权重）
  segments: { sid: string; i0: number; i1: number }[]
}
export interface NetworkResult {
  cellSize: number
  nodes: { id: string; lon: number; lat: number; storms: number }[]
  edges: NetworkEdge[]
  gapHours: number
}

export function cellId(lon: number, lat: number, size: number): string {
  const i = Math.floor(lon / size)
  const j = Math.floor(lat / size)
  return `${i},${j}`
}

export function computeNetwork(data: StormDataset, sids: string[], cellSize = 5, gapHours = 6): NetworkResult {
  const edgeMap = new Map<string, NetworkEdge>()
  const nodeStorms = new Map<string, Set<string>>()
  for (const sid of sids) {
    const tr = data.tracks[sid]
    if (!tr) continue
    let prevCell: string | null = null
    let prevIdx = -1
    let prevT = -1
    for (let i = 0; i < tr.t.length; i++) {
      const cid = cellId(tr.lon[i], tr.lat[i], cellSize)
      nodeStorms.set(cid, (nodeStorms.get(cid) ?? new Set()).add(sid))
      if (prevCell && cid !== prevCell) {
        const gap = tr.t[i] - prevT
        if (gap <= gapHours) {
          const key = `${prevCell}>${cid}`
          let e = edgeMap.get(key)
          if (!e) {
            e = { from: prevCell, to: cid, storms: [], count: 0, segments: [] }
            edgeMap.set(key, e)
          }
          if (!e.storms.includes(sid)) {
            e.storms.push(sid)
            e.count++
          }
          e.segments.push({ sid, i0: prevIdx, i1: i })
        }
      }
      if (cid !== prevCell) {
        prevCell = cid
        prevIdx = i
      }
      prevT = tr.t[i]
    }
  }
  const nodes = [...nodeStorms.entries()].map(([id, set]) => {
    const [i, j] = id.split(',').map(Number)
    return { id, lon: (i + 0.5) * cellSize, lat: (j + 0.5) * cellSize, storms: set.size }
  })
  return { cellSize, nodes, edges: [...edgeMap.values()], gapHours }
}

// ---------- 层次组织 ----------
export interface HierarchyNode {
  id: string
  label: string
  level: 'root' | 'decade' | 'year' | 'cat' | 'storm'
  count: number
  children?: HierarchyNode[]
  sid?: string
  cat?: number | null
}

export const CAT_ORDER = [1, 2, 3, 4, 5, 6, 9, -1] // -1 = 缺测/未分类；9=温带单列

export function catBucket(maxCat: number | null): number {
  if (maxCat === null || maxCat === undefined) return -1
  if (maxCat === 9) return 9
  if (maxCat >= 1 && maxCat <= 7) return Math.min(6, maxCat)
  return -1
}

export function computeHierarchy(data: StormDataset, sids: string[]): HierarchyNode {
  const set = new Set(sids)
  const storms = data.storms.filter((m) => set.has(m.sid))
  const byDecade = new Map<number, Map<number, Map<number, StormMeta[]>>>()
  for (const m of storms) {
    const dec = Math.floor(m.season / 10) * 10
    if (!byDecade.has(dec)) byDecade.set(dec, new Map())
    const byYear = byDecade.get(dec)!
    if (!byYear.has(m.season)) byYear.set(m.season, new Map())
    const byCat = byYear.get(m.season)!
    const cb = catBucket(m.maxCat)
    if (!byCat.has(cb)) byCat.set(cb, [])
    byCat.get(cb)!.push(m)
  }
  const catLabel = (cb: number) => (cb === -1 ? '缺测/未分类' : cb === 9 ? '温带气旋' : data.catNames[String(cb)] ?? `等级${cb}`)
  const root: HierarchyNode = { id: 'root', label: '数据集', level: 'root', count: storms.length, children: [] }
  for (const [dec, byYear] of [...byDecade.entries()].sort((a, b) => a[0] - b[0])) {
    const decNode: HierarchyNode = { id: `dec${dec}`, label: `${dec}s`, level: 'decade', count: 0, children: [] }
    for (const [year, byCat] of [...byYear.entries()].sort((a, b) => a[0] - b[0])) {
      const yearNode: HierarchyNode = { id: `y${year}`, label: `${year}`, level: 'year', count: 0, children: [] }
      for (const cb of CAT_ORDER) {
        const list = byCat.get(cb)
        if (!list || !list.length) continue
        const catNode: HierarchyNode = { id: `y${year}c${cb}`, label: catLabel(cb), level: 'cat', count: list.length, cat: cb, children: [] }
        for (const m of list.sort((a, b) => (b.maxCma ?? 0) - (a.maxCma ?? 0))) {
          catNode.children!.push({ id: m.sid, label: `${m.name}`, level: 'storm', count: 1, sid: m.sid, cat: m.maxCat })
        }
        yearNode.children!.push(catNode)
        yearNode.count += list.length
      }
      decNode.children!.push(yearNode)
      decNode.count += yearNode.count
    }
    root.children!.push(decNode)
  }
  return root
}

/** Pearson 相关（成对完整样本），返回 r 与 n。 */
export function pearson(xs: (number | null)[], ys: (number | null)[]): { r: number | null; n: number } {
  const px: number[] = []
  const py: number[] = []
  for (let i = 0; i < xs.length; i++) {
    if (xs[i] !== null && ys[i] !== null) {
      px.push(xs[i] as number)
      py.push(ys[i] as number)
    }
  }
  const n = px.length
  if (n < 3) return { r: null, n }
  const mx = px.reduce((a, b) => a + b, 0) / n
  const my = py.reduce((a, b) => a + b, 0) / n
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (let i = 0; i < n; i++) {
    const dx = px[i] - mx
    const dy = py[i] - my
    sxy += dx * dy
    sxx += dx * dx
    syy += dy * dy
  }
  const den = Math.sqrt(sxx * syy)
  return { r: den > 0 ? sxy / den : null, n }
}