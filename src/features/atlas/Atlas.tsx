// 风暴图谱工作台：M2–M5 共享 F/S/H/C/hover/t。顶部为全局筛选与选择状态。
import { useMemo, useState } from 'react'
import type { StormDataset } from '../../data/types'
import { computeFeatures } from '../../data/features'
import { useStore } from '../../app/store'
import { Multivariate } from './Multivariate'
import { PCAView } from './PCAView'
import { Hierarchy } from './Hierarchy'
import { Network } from './Network'
import { Field2d } from '../field2d/Field2d'
import { Volume } from '../volume/Volume'
import { Text } from '../text/Text'
import { Evidence } from '../evidence/Evidence'
import { displayName } from '../../data/names'

type Tab = 'mv' | 'pca' | 'hier' | 'net' | 'field' | 'vol' | 'text' | 'evid'
export type AtlasTab = Tab
const TABS: { id: Tab; label: string; en: string }[] = [
  { id: 'mv', label: '多变量', en: 'M2' },
  { id: 'pca', label: '降维近邻', en: 'M3' },
  { id: 'hier', label: '层次', en: 'M4' },
  { id: 'net', label: '迁移网络', en: 'M5' },
  { id: 'field', label: '二维场', en: 'M6' },
  { id: 'vol', label: '三维湿度', en: 'M7' },
  { id: 'text', label: '文本档案', en: 'M8' },
  { id: 'evid', label: '证据', en: 'M9' },
]

export function Atlas({ data, features: coast, initialTab }: { data: StormDataset; features: import('../../data/load').GeoFeature[]; initialTab?: AtlasTab }) {
  const { state, dispatch, filtered, bySid } = useStore()
  const [tab, setTab] = useState<Tab>(initialTab ?? 'mv')
  const stormFeatures = useMemo(() => computeFeatures(data), [data])
  const H = bySid.get(state.H)

  return (
    <div className="atlas">
      <div className="atlas-bar">
        <div className="atlas-tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id}
              className={`atlas-tab ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}>
              <span className="atlas-tab-en">{t.en}</span>{t.label}
            </button>
          ))}
        </div>
        <div className="atlas-state">
          <span className="atlas-stat">筛选 <b className="num">{filtered.length}</b></span>
          <span className="atlas-stat">选中 <b className="num">{state.S.length}</b></span>
          {H && <span className="atlas-stat">主角 <b>{displayName(H)}</b></span>}
          <button className="btn btn-ghost btn-sm" onClick={() => dispatch({ type: 'undo' })} disabled={!state.past.length}>撤销</button>
          <button className="btn btn-ghost btn-sm" onClick={() => dispatch({ type: 'resetFilters' })}>重置筛选</button>
          <button className="btn btn-ghost btn-sm" onClick={() => dispatch({ type: 'resetAll', protagonist: data.protagonist.sid ?? data.storms[0].sid })}>全部重置</button>
        </div>
      </div>

      {tab !== 'field' && tab !== 'vol' && <div className="atlas-filter">
        <label className="atlas-f">
          <span>年份</span>
          <input type="number" className="atlas-num" value={state.F.y0} min={1980} max={state.F.y1}
            onChange={(e) => dispatch({ type: 'filter', patch: { y0: +e.target.value } })} />
          –
          <input type="number" className="atlas-num" value={state.F.y1} min={state.F.y0} max={2025}
            onChange={(e) => dispatch({ type: 'filter', patch: { y1: +e.target.value } })} />
        </label>
        <label className="atlas-f">
          <span>最低强度</span>
          <select className="atlas-num" value={state.F.minCat} onChange={(e) => dispatch({ type: 'filter', patch: { minCat: +e.target.value } })}>
            {[1, 2, 3, 4, 5, 6].map((c) => <option key={c} value={c}>{data.catNames[String(c)]}</option>)}
          </select>
        </label>
        <label className="atlas-f">
          <span>名称/编号</span>
          <input className="atlas-num atlas-q" value={state.F.q} placeholder="利奇马 / 1909"
            onChange={(e) => dispatch({ type: 'filter', patch: { q: e.target.value } })} />
        </label>
        <label className="atlas-f atlas-check">
          <input type="checkbox" checked={state.F.landfallOnly} onChange={(e) => dispatch({ type: 'filter', patch: { landfallOnly: e.target.checked } })} />
          <span>仅含陆地段</span>
        </label>
      </div>}

      <div className="atlas-body">
        {tab === 'mv' && <Multivariate features={stormFeatures} />}
        {tab === 'pca' && <PCAView features={stormFeatures} />}
        {tab === 'hier' && <Hierarchy data={data} />}
        {tab === 'net' && <Network data={data} features={coast} />}
        {tab === 'field' && <Field2d features={coast} storms={data} />}
        {tab === 'vol' && <Volume />}
        {tab === 'text' && <Text />}
        {tab === 'evid' && <Evidence data={data} />}
      </div>
    </div>
  )
}
