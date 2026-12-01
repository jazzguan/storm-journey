// M9 证据工作台：数据来源、审计发现、验证状态、当前视图状态导出。
import { useEffect, useState } from 'react'
import { useStore } from '../../app/store'
import type { StormDataset } from '../../data/types'

const FINDINGS = [
  { id: 'F1', title: '空风速在人工抽查表被格式化为 0.0', status: '已修正', detail: 'build_data.py 抽查表用 (cma or 0)*KT2MS，null→0.0；数据本身为 null。修正为显示“缺测”。证据：evidence/d1_audit_v2/audit.json（F 项）。' },
  { id: 'F2', title: '“原始时次”统计口径混用', status: '已修正', detail: 'cmaMissingOrig 用“任意机构含 O”口径（12,213），而 CMA 机构位口径仅 19。审计表与前端插值标记需按机构位区分。证据：audit.json（C1/C2 项）。' },
  { id: 'F3', title: 'LANDFALL 命名易被误读为登陆次数', status: '已澄清', detail: 'IBTrACS LANDFALL==0 表示未来 3h 内有登陆；利奇马 22 个时次、3 个陆地段、官方公布 2 次登陆。前端统一标注“陆地段时次”。证据：audit.json（D 项）+ 官方通报。' },
]

export function Evidence({ data }: { data: StormDataset }) {
  const { state, filtered } = useStore()
  const [fieldOk, setFieldOk] = useState<boolean | null>(null)
  const [corpusN, setCorpusN] = useState<number | null>(null)

  useEffect(() => {
    fetch('/data/web_fields/manifest.json').then((r) => setFieldOk(r.ok)).catch(() => setFieldOk(false))
    fetch('/data/corpus/corpus_clean.json').then((r) => r.json()).then((j) => setCorpusN(j.N)).catch(() => setCorpusN(null))
  }, [])

  const exportState = () => {
    const snapshot = {
      exportedAt: new Date().toISOString(),
      F: state.F, S: state.S, H: state.H, C: state.C, t: state.t, field: state.field,
      filteredCount: filtered.length,
    }
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'storm-journey-view-state.json'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="evidence">
      <div className="mv-head">
        <div>
          <h3>证据工作台 <span className="mv-en">PROVENANCE & VERIFICATION</span></h3>
          <p className="mv-sub">每个结论可回溯到原始数据、脚本与验证记录。导出当前视图状态以复现联动。</p>
        </div>
        <div className="mv-actions"><button className="btn btn-sm" onClick={exportState}>导出视图状态 JSON</button></div>
      </div>

      <div className="evid-grid">
        <section className="evid-card">
          <h4>数据来源</h4>
          <ul className="evid-list">
            <li><b>D1 轨迹</b>：{data.source.dataset} · {data.source.file}<br /><span className="evid-dim">SHA-256 {data.source.sha256.slice(0, 24)}… · {data.source.url}</span></li>
            <li><b>D2 格点场</b>：ERA5 (Copernicus C3S/ECMWF)，0.25° 37 层，2019-08-08—12，6h<br /><span className="evid-dim">gs://gcp-public-data-arco-era5 · 状态：{fieldOk === null ? '检查中' : fieldOk ? '已加载 ✓' : '缺失 ✗'}</span></li>
            <li><b>D3 文本</b>：官方通报语料 {corpusN ?? '…'} 篇（含来源 URL/日期/正文哈希）<br /><span className="evid-dim">public/data/corpus/corpus.json</span></li>
          </ul>
        </section>

        <section className="evid-card">
          <h4>审计发现与修正（真实 AI 失败案例）</h4>
          {FINDINGS.map((f) => (
            <div key={f.id} className="evid-finding">
              <div className="evid-finding-head"><span className="evid-fid">{f.id}</span><b>{f.title}</b><span className={`evid-status ${f.status === '已修正' ? 'ok' : 'warn'}`}>{f.status}</span></div>
              <p>{f.detail}</p>
            </div>
          ))}
        </section>

        <section className="evid-card">
          <h4>验证记录（仓库内）</h4>
          <ul className="evid-list evid-files">
            <li>evidence/d1_audit_v2/audit.json — D1 独立审计 8 项</li>
            <li>evidence/fields_validation.json — RH 公式/Magnus 交叉/轴/探针/掩膜 7 项</li>
            <li>evidence/v2_review/ — 复核期数据 25/25、功能 43/43 重跑日志</li>
            <li>evidence/v2_atlas/ — 图谱工作台浏览器实测截图</li>
            <li>scripts/audit_v2.py · validate_fields.py · atlas_check.py — 可复跑</li>
          </ul>
        </section>

        <section className="evid-card">
          <h4>当前视图状态</h4>
          <pre className="evid-state">{JSON.stringify({ F: state.F, S: state.S.length + ' 场', H: state.H, field: state.field }, null, 1)}</pre>
        </section>
      </div>
    </div>
  )
}