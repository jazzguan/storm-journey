import { useEffect, useMemo, useState } from 'react'
import { Modal } from '../../components/ui'
import { KT2MS, catColor, catLabel, type StormDataset } from '../../data/types'
import { toCST } from '../../data/time'
import { displayName, nameMatches } from '../../data/names'

interface Props {
  data: StormDataset
  exclude: string[]
  current: string | null
  onPick: (sid: string) => void
  onClose: () => void
}

/** 风暴选择器：按名称/季节搜索，键盘可操作 */
export default function StormPicker({ data, exclude, current, onPick, onClose }: Props) {
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const qq = q.trim().toLowerCase()
    return data.storms
      .filter((s) => !exclude.includes(s.sid))
      .filter((s) => (qq === '' ? s.maxCat !== null && s.maxCat >= 4 : nameMatches(s, qq) || String(s.season).includes(qq)))
      .sort((x, y) => y.season - x.season || (y.maxCma ?? 0) - (x.maxCma ?? 0))
      .slice(0, 300)
  }, [data, q, exclude])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <Modal title="选择对照风暴" onClose={onClose}>
      <div className="field" style={{ marginBottom: 12 }}>
        <label className="field-label" htmlFor="picker-q">
          搜索名称或年份 <b>默认只列出达到台风级及以上的风暴，输入后列出全部匹配</b>
        </label>
        <input id="picker-q" className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="例如 MUIFA、梅花、2018" autoFocus />
      </div>
      <div className="picker-list" role="listbox" aria-label="风暴列表">
        {list.length === 0 && <div className="empty-note">没有匹配的风暴</div>}
        {list.map((s) => (
          <button key={s.sid} role="option" aria-selected={s.sid === current} className={`picker-item ${s.sid === current ? 'on' : ''}`} onClick={() => onPick(s.sid)}>
            <span className="picker-swatch" style={{ background: catColor(s.maxCat) }} />
            <span className="picker-name">{displayName(s)}</span>
            <span className="picker-season num">{s.season}</span>
            <span className="picker-meta num">
              峰值 {s.maxCma !== null ? `${(s.maxCma * KT2MS).toFixed(1)} m/s` : '--'} · {catLabel(s.maxCat)}
            </span>
            <span className="picker-date num">{toCST(s.start).slice(0, 10)}</span>
          </button>
        ))}
      </div>
    </Modal>
  )
}
