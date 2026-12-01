// 项目中出现过的台风中文名（仅用于展示与搜索；IBTrACS 原始字段只有英文名）
// 来源：中央气象台台风命名表对应的常用译名
export const CN_NAMES: Record<string, string> = {
  LEKIMA: '利奇马',
  MANGKHUT: '山竹',
  HAGIBIS: '海贝思',
  YAGI: '摩羯',
  DOKSURI: '杜苏芮',
  HAIYAN: '海燕',
  MUIFA: '梅花',
  'IN-FA': '烟花',
  SAOMAI: '桑美',
  RAMMASUN: '威马逊',
}

export function cnName(name: string): string | undefined {
  return CN_NAMES[name]
}

/** 英文名首字母大写：MUIFA → Muifa */
export function titleCase(s: string): string {
  return s.charAt(0) + s.slice(1).toLowerCase()
}

/** “利奇马 Lekima” / “Muifa” / “未命名” */
export function displayName(m: { name: string }): string {
  if (m.name === 'UNNAMED') return '未命名'
  const base = titleCase(m.name)
  const cn = CN_NAMES[m.name]
  return cn ? `${cn} ${base}` : base
}

/** 用于地图标签的短名：有中文名用中文，否则用英文名 */
export function shortName(name: string): string {
  return CN_NAMES[name] ?? (name === 'UNNAMED' ? '未命名' : titleCase(name))
}

/** 搜索匹配：英文名（不分大小写）、中文名、“中文名 英文名” */
export function nameMatches(m: { name: string }, q: string): boolean {
  const qq = q.trim().toLowerCase()
  if (!qq) return true
  const cn = CN_NAMES[m.name]
  const hay = [m.name.toLowerCase(), ...(cn ? [cn, `${cn} ${m.name.toLowerCase()}`, cn.toLowerCase()] : [])]
  return hay.some((h) => h.includes(qq))
}
