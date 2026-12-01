// M4 层次组织：数据集→年代→年份→强度→风暴。可缩放矩形树图 + 展开树 + 面包屑。
// 计数可加；温带(9)与缺测单列，不排在超强台风之上。
import { useMemo, useState } from 'react'
import { useStore } from '../../app/store'
import { computeHierarchy, type HierarchyNode } from '../../data/features'
import { catColor } from '../../data/types'
import { displayName } from '../../data/names'
import { useSize } from '../../components/ui'

interface Rect { x: number; y: number; w: number; h: number }

/** squarified treemap 布局 */
function squarify(children: HierarchyNode[], rect: Rect): { node: HierarchyNode; rect: Rect }[] {
  const total = children.reduce((a, c) => a + c.count, 0)
  if (!total || !children.length) return []
  const sorted = [...children].sort((a, b) => b.count - a.count)
  const out: { node: HierarchyNode; rect: Rect }[] = []
  let remaining = sorted
  let area = { ...rect }
  const scale = (rect.w * rect.h) / total
  while (remaining.length) {
    const short = Math.min(area.w, area.h)
    let row: HierarchyNode[] = []
    let rowSum = 0
    let best = Infinity
    for (let i = 0; i < remaining.length; i++) {
      const next = [...row, remaining[i]]
      const sum = rowSum + remaining[i].count
      const rowArea = sum * scale
      const thick = rowArea / short
      let worst = 0
      for (const c of next) {
        const len = (c.count * scale) / thick
        worst = Math.max(worst, Math.max(thick / len, len / thick))
      }
      if (worst > best && row.length) break
      row = next
      rowSum = sum
      best = worst
    }
    const rowArea = rowSum * scale
    const thick = rowArea / short
    let offset = 0
    const horizontal = area.w >= area.h
    for (const c of row) {
      const len = (c.count * scale) / thick
      const r = horizontal
        ? { x: area.x, y: area.y + offset, w: thick, h: len }
        : { x: area.x + offset, y: area.y, w: len, h: thick }
      out.push({ node: c, rect: r })
      offset += len
    }
    if (horizontal) area = { x: area.x + thick, y: area.y, w: area.w - thick, h: area.h }
    else area = { x: area.x, y: area.y + thick, w: area.w, h: area.h - thick }
    remaining = remaining.slice(row.length)
  }
  return out
}

export function Hierarchy({ data }: { data: import('../../data/types').StormDataset }) {
  const { dispatch, filtered, bySid } = useStore()
  const [ref, size] = useSize<HTMLDivElement>()
  const root = useMemo(() => computeHierarchy(data, filtered.map((m) => m.sid)), [data, filtered])
  const [path, setPath] = useState<HierarchyNode[]>([root])
  const current = path[path.length - 1] ?? root
  const [expanded, setExpanded] = useState<Set<string>>(new Set(['root']))

  // root 变化时重置
  const rootKey = root.count + ':' + (root.children?.length ?? 0)
  const [lastKey, setLastKey] = useState(rootKey)
  if (rootKey !== lastKey) {
    setLastKey(rootKey)
    setPath([root])
    setExpanded(new Set(['root']))
  }

  const W = size.w
  const H = 420
  const layout = useMemo(() => (W > 10 ? squarify(current.children ?? [], { x: 0, y: 0, w: W, h: H }) : []), [current, W])

  const drill = (node: HierarchyNode) => {
    if (node.level === 'storm' && node.sid) {
      dispatch({ type: 'focus', sid: node.sid })
      dispatch({ type: 'select', sids: [node.sid], mode: 'set' })
      return
    }
    if (node.children?.length) setPath((p) => [...p, node])
  }

  const colorOf = (node: HierarchyNode) => {
    if (node.level === 'cat') return node.cat === -1 ? '#5a6b7a' : catColor(node.cat === 9 ? null : node.cat)
    if (node.level === 'storm') return catColor(node.cat ?? null)
    return 'rgba(127,182,217,0.5)'
  }

  return (
    <div className="hier">
      <div className="mv-head">
        <div>
          <h3>层次组织 <span className="mv-en">TREEMAP · {current.count} 场</span></h3>
          <p className="mv-sub">数据集 → 年代 → 年份 → 强度类别 → 风暴。面积=风暴数，逐层计数可加。点击下钻，面包屑返回；温带与缺测单列。</p>
        </div>
      </div>
      <div className="hier-crumbs">
        {path.map((n, i) => (
          <span key={n.id}>
            <button className={`crumb ${i === path.length - 1 ? 'on' : ''}`} onClick={() => setPath(path.slice(0, i + 1))}>{n.label}</button>
            {i < path.length - 1 && <span className="crumb-sep">/</span>}
          </span>
        ))}
      </div>
      <div className="hier-grid">
        <div ref={ref} className="hier-map" style={{ height: H }}>
          <svg width={W} height={H}>
            {layout.map(({ node, rect }) => {
              const big = rect.w > 54 && rect.h > 30
              return (
                <g key={node.id} onClick={() => drill(node)} style={{ cursor: 'pointer' }}>
                  <rect x={rect.x + 1} y={rect.y + 1} width={Math.max(0, rect.w - 2)} height={Math.max(0, rect.h - 2)}
                    fill={colorOf(node)} fillOpacity={node.level === 'storm' ? 0.85 : 0.4}
                    stroke="rgba(7,17,26,0.8)" strokeWidth={1} rx={2} />
                  {big && (
                    <>
                      <text x={rect.x + 6} y={rect.y + 16} className="hier-label">{node.label}</text>
                      <text x={rect.x + 6} y={rect.y + 30} className="hier-count">{node.count}</text>
                    </>
                  )}
                  <title>{node.label}: {node.count} 场</title>
                </g>
              )
            })}
          </svg>
        </div>
        <div className="hier-tree">
          <h4>展开树</h4>
          <div className="hier-tree-scroll">
            <TreeNode node={root} expanded={expanded} setExpanded={setExpanded} bySid={bySid}
              onStorm={(sid) => { dispatch({ type: 'focus', sid }); dispatch({ type: 'select', sids: [sid], mode: 'set' }) }} />
          </div>
        </div>
      </div>
    </div>
  )
}

function TreeNode({ node, expanded, setExpanded, bySid, onStorm }: {
  node: HierarchyNode; expanded: Set<string>; setExpanded: (s: Set<string>) => void
  bySid: Map<string, import('../../data/types').StormMeta>; onStorm: (sid: string) => void
}) {
  const open = expanded.has(node.id)
  const toggle = () => {
    const next = new Set(expanded)
    open ? next.delete(node.id) : next.add(node.id)
    setExpanded(next)
  }
  const m = node.sid ? bySid.get(node.sid) : null
  return (
    <div className="tree-node">
      <div className={`tree-row lvl-${node.level}`} onClick={() => node.level === 'storm' && node.sid ? onStorm(node.sid) : toggle()}>
        {node.children?.length ? <span className="tree-caret">{open ? '▾' : '▸'}</span> : <span className="tree-caret">·</span>}
        <span className="tree-label">{node.level === 'storm' && m ? displayName(m) : node.label}</span>
        <span className="tree-count num">{node.count}</span>
      </div>
      {open && node.children && (
        <div className="tree-children">
          {node.children.map((c) => (
            <TreeNode key={c.id} node={c} expanded={expanded} setExpanded={setExpanded} bySid={bySid} onStorm={onStorm} />
          ))}
        </div>
      )}
    </div>
  )
}