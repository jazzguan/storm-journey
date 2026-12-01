// M3 降维与近邻：PCA（z-score + 完整样本 + Jacobi 特征分解），载荷、解释方差、近邻距离贡献。
import { useMemo, useRef, useEffect, useState } from 'react'
import { useStore } from '../../app/store'
import { FEATURE_DEFS, computePCA, featureDistance, type StormFeatures } from '../../data/features'
import { catColor } from '../../data/types'
import { displayName } from '../../data/names'
import { useSize } from '../../components/ui'

const DEFAULT_KEYS = ['duration', 'length', 'peak', 'minPres', 'speed', 'coverage', 'turn']

export function PCAView({ features }: { features: StormFeatures[] }) {
  const { state, dispatch, bySid, filtered } = useStore()
  const [keys, setKeys] = useState<string[]>(DEFAULT_KEYS)
  const [focus, setFocus] = useState<string>(state.H)
  const filteredSet = useMemo(() => new Set(filtered.map((m) => m.sid)), [filtered])
  const subset = useMemo(() => features.filter((f) => filteredSet.has(f.sid)), [features, filteredSet])
  const pca = useMemo(() => computePCA(subset, keys), [subset, keys])
  const featBySid = useMemo(() => new Map(features.map((f) => [f.sid, f])), [features])

  const toggleKey = (k: string) => {
    setKeys((ks) => ks.includes(k) ? (ks.length > 3 ? ks.filter((x) => x !== k) : ks) : [...ks, k])
  }

  const neighbors = useMemo(() => {
    const a = featBySid.get(focus)
    if (!a) return []
    const list = subset.filter((f) => f.sid !== focus).map((f) => ({ f, d: featureDistance(a, f, keys, pca) }))
      .filter((x) => x.d !== null) as { f: StormFeatures; d: { dist: number; contrib: { key: string; diff: number; sq: number }[] } }[]
    list.sort((x, y) => x.d.dist - y.d.dist)
    return list.slice(0, 8)
  }, [focus, subset, keys, pca, featBySid])

  const focusMeta = bySid.get(focus)
  const focusContrib = neighbors[0]?.d.contrib

  return (
    <div className="pca">
      <div className="mv-head">
        <div>
          <h3>降维与近邻 <span className="mv-en">PCA · z-score</span></h3>
          <p className="mv-sub">
            标准化后对完整样本做主成分分析。参与 {pca.n} 场，排除缺测 {pca.excluded} 场。
            PC1 解释 {(pca.explainedVariance[0] * 100).toFixed(1)}%，PC2 {(pca.explainedVariance[1] * 100).toFixed(1)}%。
            点击散点选择风暴，右侧给出标准化空间近邻与逐维距离贡献。
          </p>
        </div>
      </div>

      <div className="pca-keys">
        {FEATURE_DEFS.map((f) => (
          <button key={f.key} className={`chip ${keys.includes(f.key) ? 'on' : ''}`} onClick={() => toggleKey(f.key)}
            title={f.desc}>{f.label}</button>
        ))}
        <span className="pca-keys-note">至少 3 维；delta24 缺测较多默认不参与</span>
      </div>

      <div className="pca-grid">
        <PCAScatter pca={pca} bySid={bySid} focus={focus} protagonist={state.H}
          onPick={(sid) => { setFocus(sid); dispatch({ type: 'focus', sid }) }} />
        <div className="pca-side">
          <h4>载荷（前 2 主成分）</h4>
          <table className="pca-load">
            <thead><tr><th>特征</th><th>PC1</th><th>PC2</th></tr></thead>
            <tbody>
              {keys.map((k, j) => (
                <tr key={k}>
                  <td>{FEATURE_DEFS.find((f) => f.key === k)?.label}</td>
                  <td className="num">{pca.components[0][j].toFixed(3)}</td>
                  <td className="num">{pca.components[1][j].toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h4>近邻 · {focusMeta ? displayName(focusMeta) : focus}</h4>
          <div className="pca-neighbors">
            {neighbors.map(({ f, d }) => {
              const m = bySid.get(f.sid)
              return (
                <button key={f.sid} className="pca-nb" onClick={() => { setFocus(f.sid); dispatch({ type: 'focus', sid: f.sid }) }}>
                  <span className="pca-nb-dot" style={{ background: m ? catColor(m.maxCat) : '#888' }} />
                  <span className="pca-nb-name">{m ? displayName(m) : f.sid}</span>
                  <span className="pca-nb-dist num">{d.dist.toFixed(2)}</span>
                </button>
              )
            })}
          </div>
          {focusContrib && (
            <div className="pca-contrib">
              <h5>与最近邻的差异来源（标准化平方距离占比）</h5>
              {focusContrib.slice(0, 4).map((c) => {
                const total = focusContrib.reduce((a, x) => a + x.sq, 0) || 1
                return (
                  <div key={c.key} className="pca-contrib-row">
                    <span>{FEATURE_DEFS.find((f) => f.key === c.key)?.label}</span>
                    <div className="pca-contrib-bar"><i style={{ width: `${(c.sq / total) * 100}%` }} /></div>
                    <span className="num">{((c.sq / total) * 100).toFixed(0)}%</span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function PCAScatter({ pca, bySid, focus, protagonist, onPick }: {
  pca: ReturnType<typeof computePCA>; bySid: Map<string, import('../../data/types').StormMeta>
  focus: string; protagonist: string; onPick: (sid: string) => void
}) {
  const [ref, size] = useSize<HTMLDivElement>()
  const cv = useRef<HTMLCanvasElement>(null)
  const W = size.w
  const H = 380
  const P = { l: 44, r: 16, t: 16, b: 36 }
  const pts = pca.scores
  const xlo = Math.min(...pts.map((p) => p.x), -1); const xhi = Math.max(...pts.map((p) => p.x), 1)
  const ylo = Math.min(...pts.map((p) => p.y), -1); const yhi = Math.max(...pts.map((p) => p.y), 1)
  const sx = (v: number) => P.l + ((v - xlo) / (xhi - xlo || 1)) * (W - P.l - P.r)
  const sy = (v: number) => P.t + (1 - (v - ylo) / (yhi - ylo || 1)) * (H - P.t - P.b)
  useEffect(() => {
    const c = cv.current
    if (!c || !W || !pts.length) return
    const dpr = Math.min(2, devicePixelRatio || 1)
    c.width = W * dpr; c.height = H * dpr
    const ctx = c.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)
    ctx.strokeStyle = 'rgba(150,180,200,0.25)'
    ctx.strokeRect(P.l, P.t, W - P.l - P.r, H - P.t - P.b)
    // 零轴
    ctx.strokeStyle = 'rgba(150,180,200,0.15)'
    ctx.beginPath(); ctx.moveTo(sx(0), P.t); ctx.lineTo(sx(0), H - P.b); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(P.l, sy(0)); ctx.lineTo(W - P.r, sy(0)); ctx.stroke()
    for (const p of pts) {
      const m = bySid.get(p.sid)
      const isF = p.sid === focus
      const isP = p.sid === protagonist
      ctx.beginPath()
      ctx.arc(sx(p.x), sy(p.y), isF ? 6 : isP ? 5 : 2.6, 0, Math.PI * 2)
      ctx.fillStyle = isF ? '#ffffff' : isP ? '#f2c97d' : (m ? catColor(m.maxCat) : '#8fe3d8')
      ctx.globalAlpha = isF || isP ? 1 : 0.6
      ctx.fill()
      if (isF) { ctx.strokeStyle = '#8fe3d8'; ctx.lineWidth = 2; ctx.stroke() }
    }
    ctx.globalAlpha = 1
    ctx.fillStyle = 'rgba(180,200,215,0.7)'; ctx.font = '10px sans-serif'; ctx.textAlign = 'center'
    ctx.fillText(`PC1 (${(pca.explainedVariance[0] * 100).toFixed(1)}%)`, (P.l + W - P.r) / 2, H - 8)
    ctx.save(); ctx.translate(12, (P.t + H - P.b) / 2); ctx.rotate(-Math.PI / 2)
    ctx.fillText(`PC2 (${(pca.explainedVariance[1] * 100).toFixed(1)}%)`, 0, 0); ctx.restore()
  }, [pts, W, focus, protagonist, bySid, pca])
  const onClick = (e: React.MouseEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const mx = e.clientX - rect.left; const my = e.clientY - rect.top
    let best: string | null = null; let bd = 100
    for (const p of pts) {
      const d = Math.hypot(sx(p.x) - mx, sy(p.y) - my)
      if (d < bd) { bd = d; best = p.sid }
    }
    if (best && bd < 12) onPick(best)
  }
  return <div ref={ref} style={{ height: H }}><canvas ref={cv} style={{ width: W, height: H, cursor: 'pointer' }} onClick={onClick} /></div>
}