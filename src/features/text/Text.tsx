// M8 文本档案：官方通报语料的关键词时间线 + 原文高亮 + 来源追溯。
// 发布日期≠事件时间；词频只反映文本出现，不推断灾情或情绪。
import { useEffect, useMemo, useState } from 'react'

interface Doc {
  docId: string
  title: string
  url: string
  publisher: string
  publishDate: string | null
  publishTimePrecision: string
  eventTag: string
  eventNote: string
  charCount: number
  tokenCount: number
  kwCounts: Record<string, number>
  topTerms: [string, number][]
  textFile: string
  excluded?: boolean
}
interface Corpus {
  N: number
  keywords: string[]
  docs: Doc[]
  timeline: { date: string; docs: number; kw: Record<string, number> }[]
  tfidf: Record<string, Record<string, number>>
  method: Record<string, string>
  excluded: Doc[]
}

export function Text() {
  const [corpus, setCorpus] = useState<Corpus | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [kw, setKw] = useState<string>('登陆')
  const [day, setDay] = useState<string | null>(null)
  const [active, setActive] = useState<Doc | null>(null)
  const [body, setBody] = useState<string>('')

  useEffect(() => {
    fetch('/data/corpus/corpus_clean.json').then((r) => r.json()).then(setCorpus).catch((e) => setErr(String(e)))
  }, [])
  useEffect(() => {
    if (!active) { setBody(''); return }
    fetch(`/data/corpus/${active.textFile}`).then((r) => r.text()).then(setBody).catch(() => setBody('（正文加载失败）'))
  }, [active])

  const kwTotals = useMemo(() => {
    if (!corpus) return []
    const tot: Record<string, number> = {}
    for (const d of corpus.docs) for (const [k, v] of Object.entries(d.kwCounts)) tot[k] = (tot[k] ?? 0) + v
    return Object.entries(tot).sort((a, b) => b[1] - a[1]).slice(0, 24)
  }, [corpus])

  const docs = useMemo(() => {
    if (!corpus) return []
    return corpus.docs.filter((d) => (!day || d.publishDate === day) && (!kw || (d.kwCounts[kw] ?? 0) > 0))
  }, [corpus, day, kw])

  const maxKw = Math.max(1, ...(corpus?.timeline.map((t) => t.kw[kw] ?? 0) ?? [1]))

  const highlight = (text: string) => {
    if (!kw) return text
    const parts = text.split(new RegExp(`(${kw})`, 'g'))
    return parts.map((p, i) => p === kw ? <mark key={i} className="text-mark">{p}</mark> : <span key={i}>{p}</span>)
  }

  if (err) return <p className="mv-note" style={{ color: 'var(--danger)' }}>语料加载失败：{err}</p>
  if (!corpus) return <p className="mv-note">加载语料…</p>

  return (
    <div className="textarchive">
      <div className="mv-head">
        <div>
          <h3>文本档案 <span className="mv-en">OFFICIAL CORPUS · {corpus.N} 篇</span></h3>
          <p className="mv-sub">中国气象局/中央气象台等官方公开通报。关键词时间线按<b>发布日期</b>聚合（事件时间另注）；点击关键词与日期筛选，点击阅读原文高亮。词频只反映文本出现了什么，不能推断实际受灾程度或社会情绪。</p>
        </div>
      </div>

      <div className="text-kws">
        {kwTotals.map(([k, v]) => (
          <button key={k} className={`chip ${kw === k ? 'on' : ''}`} onClick={() => setKw(k)}>{k} <span className="num">{v}</span></button>
        ))}
      </div>

      <div className="text-timeline">
        <span className="mv-note">「{kw}」词频 × 发布日期</span>
        <div className="text-days">
          {corpus.timeline.map((t) => {
            const v = t.kw[kw] ?? 0
            return (
              <button key={t.date} className={`text-day ${day === t.date ? 'on' : ''}`} onClick={() => setDay(day === t.date ? null : t.date)}>
                <div className="text-day-bar"><i style={{ height: `${(v / maxKw) * 100}%` }} /></div>
                <span className="text-day-val num">{v}</span>
                <span className="text-day-date">{t.date.slice(5)}</span>
                <span className="text-day-docs">{t.docs}篇</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="text-grid">
        <div className="text-list">
          <h4>文档（{docs.length}）{day && <button className="link-btn" onClick={() => setDay(null)}>清除日期</button>}</h4>
          <div className="text-list-scroll">
            {docs.map((d) => (
              <button key={d.docId} className={`text-item ${active?.docId === d.docId ? 'on' : ''}`} onClick={() => setActive(d)}>
                <span className="text-item-title">{d.title}</span>
                <span className="text-item-meta">{d.publisher} · {d.publishDate ?? '日期未知'} · 「{kw}」×{d.kwCounts[kw] ?? 0}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="text-reader">
          {active ? (
            <>
              <div className="text-reader-head">
                <h4>{active.title}</h4>
                <div className="text-reader-meta">
                  <span>发布：{active.publishDate ?? '未知'}（{active.publishTimePrecision === 'hour' ? '含时刻' : '仅日期'}）</span>
                  <span>来源：{active.publisher}</span>
                  <a href={active.url} target="_blank" rel="noreferrer">原文链接 ↗</a>
                </div>
                <div className="text-event"><b>事件时间（来自正文）：</b>{active.eventNote}</div>
                <div className="text-tfidf">TF-IDF 高权重词：{Object.entries(corpus.tfidf[active.docId] ?? {}).slice(0, 8).map(([t, s]) => `${t}(${s})`).join(' · ')}</div>
              </div>
              <div className="text-body">{highlight(body)}</div>
            </>
          ) : (
            <p className="mv-note">选择左侧文档阅读原文，关键词将高亮。每篇均记录来源 URL、发布日期与正文哈希（见 corpus.json）。</p>
          )}
        </div>
      </div>
      <p className="mv-note">方法：{corpus.method.tokenizer}；{corpus.method.caveat}。排除导航/过短文本 {corpus.excluded.length} 篇。</p>
    </div>
  )
}