// 时间工具：数据为 UTC，展示统一换算为北京时间（UTC+8），并始终标注时区
import type { StormMeta } from './types'

const CST_OFFSET_MS = 8 * 3600 * 1000

function pad(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

/** ISO UTC → 北京时间 "YYYY-MM-DD HH:mm" */
export function toCST(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '--'
  const t = new Date(d.getTime() + CST_OFFSET_MS)
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())} ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`
}

/** ISO UTC → 北京时间 "MM-DD HH:mm" */
export function toCSTShort(iso: string): string {
  const full = toCST(iso)
  return full === '--' ? full : full.slice(5)
}

/** ISO UTC → 北京时间 "MM-DD HH:mm"（带日） */
export function toCSTDayTime(iso: string): string {
  return toCSTShort(iso)
}

export function toUTCShort(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '--'
  return `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

/** 风暴开始时间 + 偏移小时 → ISO UTC */
export function offsetToISO(meta: StormMeta, hours: number): string {
  return new Date(new Date(meta.start).getTime() + hours * 3600 * 1000).toISOString()
}

export function formatHours(h: number): string {
  const days = Math.floor(h / 24)
  const rest = h - days * 24
  if (days <= 0) return `${rest.toFixed(0)} 小时`
  return rest === 0 ? `${days} 天` : `${days} 天 ${rest.toFixed(0)} 小时`
}

export function formatNumber(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '数据缺失'
  return v.toFixed(digits)
}
