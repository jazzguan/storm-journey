// 共享筛选契约 F：所有分析模块共用同一筛选语义（与自由探索一致）。
import type { StormMeta } from './types'
import { nameMatches } from './names'

export interface FilterState {
  y0: number
  y1: number
  months: number[] // 1-12；空=不限
  q: string
  minCat: number // 0=不限；>0 时排除缺测与温带(9)
  landfallOnly: boolean
}

export const DEFAULT_FILTER: FilterState = { y0: 1980, y1: 2025, months: [], q: '', minCat: 0, landfallOnly: false }

export function applyFilter(storms: StormMeta[], F: FilterState): StormMeta[] {
  const qq = F.q.trim()
  return storms.filter((s) => {
    if (s.season < F.y0 || s.season > F.y1) return false
    if (F.months.length) {
      const mo = new Date(s.start).getUTCMonth() + 1
      if (!F.months.includes(mo)) return false
    }
    if (qq && !(nameMatches(s, qq) || (s.number !== null && String(s.number).includes(qq)) || s.sid.toLowerCase().includes(qq.toLowerCase()))) return false
    if (F.minCat > 0 && (s.maxCat === null || s.maxCat < F.minCat || s.maxCat === 9)) return false
    if (F.landfallOnly && s.landfallEpisodes.length === 0) return false
    return true
  })
}

export function isDefaultFilter(F: FilterState): boolean {
  return F.y0 === 1980 && F.y1 === 2025 && F.months.length === 0 && F.q === '' && F.minCat === 0 && !F.landfallOnly
}