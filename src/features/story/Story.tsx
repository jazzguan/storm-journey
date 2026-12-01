import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import CoastMap, { type MapMarker, type TrackLayer } from '../map/CoastMap'
import { fitRect, type Bounds, type Insets, type View } from '../map/projection'
import IntensityChart from '../charts/IntensityChart'
import Timeline, { PointReadout } from '../charts/Timeline'
import { buildChapters, type Chapter } from './chapters'
import { catColor, KT2MS, type StormDataset, type StormMeta } from '../../data/types'
import type { GeoFeature } from '../../data/load'
import { toCST } from '../../data/time'
import { shortName } from '../../data/names'
import CompareChart from '../explore/CompareChart'
import StormPicker from '../explore/StormPicker'

interface Props {
  data: StormDataset
  features: GeoFeature[]
  reducedMotion: boolean
  onExitToExplore: () => void
  onRestart: () => void
  compareOtherSid: string | null
  onCompareOtherChange: (sid: string) => void
  onData: () => void
  onAtlas: (tab?: 'mv' | 'pca' | 'hier' | 'net' | 'field' | 'vol' | 'text' | 'evid') => void
}

const STORY_TRACK_ID = 'story-track'

function stormTitle(m: StormMeta): string {
  return shortName(m.name)
}

export default function Story(p: Props) {
  const { data, features, reducedMotion, onExitToExplore, onRestart, compareOtherSid, onCompareOtherChange, onData, onAtlas } = p
  const meta = useMemo(() => data.storms.find((s) => s.sid === data.protagonist.sid) ?? data.storms[0], [data])
  const track = data.tracks[meta.sid]
  const chapters = useMemo(() => buildChapters(meta, track), [meta, track])
  const [ci, setCi] = useState(0)
  const chapter: Chapter = chapters[ci]
  const [progress, setProgress] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  const [view, setView] = useState<View>({ cx: 0, cy: 0, scale: 400 })
  const [pickerOpen, setPickerOpen] = useState(false)
  const lastSeg = track.t.length - 1
  const panelRef = useRef<HTMLElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  // 地图被文字面板 / 曲线面板遮挡的区域：视图只在这块可见区域内适配，保证轨迹不被面板盖住
  const computeInsets = useCallback((): Insets => {
    if (window.matchMedia('(max-width: 980px)').matches) return { left: 12, top: 14, right: 12, bottom: 44 }
    const pr = panelRef.current?.getBoundingClientRect()
    const br = bottomRef.current?.getBoundingClientRect()
    return {
      left: pr ? pr.right + 28 : 440,
      top: 64,
      right: 24,
      bottom: br ? window.innerHeight - br.top + 16 : 420,
    }
  }, [])
  const fitChapter = useCallback(
    (ch: Chapter) => fitRect(ch.bounds as Bounds, { width: window.innerWidth, height: window.innerHeight }, computeInsets(), 24),
    [computeInsets],
  )

  // ---------- 章节切换 ----------
  const enterChapter = useCallback(
    (idx: number) => {
      const ch = chapters[idx]
      setCi(idx)
      setHoverIdx(null)
      // 减少动态效果：不做生长动画，进入章节即显示该章完整区段（仍可拖动时间轴逐点查看）
      const startP = ch.mapMode === 'single' ? ch.range[0] : 0
      const endP = ch.mapMode === 'history' ? 100 : ch.mapMode === 'single' ? Math.min(lastSeg, ch.range[1]) : 0
      setProgress(reducedMotion ? endP : startP)
      setPlaying(ch.autoPlay && !reducedMotion)
      setView(fitChapter(ch))
    },
    [chapters, reducedMotion, fitChapter, lastSeg],
  )

  useEffect(() => {
    enterChapter(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 面板尺寸随章节内容变化（曲线 / 比较 / 历史三种底部面板高度不同）：布局完成后重新适配
  const panelKey = `${ci}:${chapter.mapMode}`
  useLayoutEffect(() => {
    setView(fitChapter(chapter))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelKey])

  // 尺寸变化时重新适配视图
  useEffect(() => {
    const onResize = () => setView(fitChapter(chapter))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [chapter, fitChapter])

  // ---------- 播放推进 ----------
  const progressRef = useRef(0)
  progressRef.current = progress
  useEffect(() => {
    if (!playing) return
    if (chapter.mapMode === 'compare') return
    if (reducedMotion) {
      setProgress(chapter.mapMode === 'history' ? 100 : chapter.range[1])
      setPlaying(false)
      return
    }
    let raf = 0
    let last: number | null = null
    const end = chapter.mapMode === 'history' ? 100 : Math.min(lastSeg, chapter.range[1])
    const start = progressRef.current
    const durationMs = chapter.mapMode === 'history' ? 6000 : Math.min(60, Math.max(8, ((end - start) * 0.45) / speed)) * 1000
    const step = (now: number) => {
      if (last === null) last = now
      const dt = now - last
      last = now
      const next = progressRef.current + ((end - start) * dt) / durationMs
      if (next >= end) {
        setProgress(end)
        setPlaying(false)
        return
      }
      setProgress(next)
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [playing, speed, chapter, reducedMotion, lastSeg])

  // ---------- 键盘 ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return
      if (e.key === ' ' || e.code === 'Space') {
        if (chapter.mapMode === 'compare') return
        e.preventDefault()
        if (!playing && progress >= (chapter.mapMode === 'history' ? 100 : chapter.range[1])) {
          setProgress(chapter.mapMode === 'history' ? 0 : chapter.range[0])
        }
        setPlaying((v) => !v)
      } else if (e.key === 'ArrowRight' && !e.shiftKey) {
        if (ci < chapters.length - 1) enterChapter(ci + 1)
      } else if (e.key === 'ArrowLeft' && !e.shiftKey) {
        if (ci > 0) enterChapter(ci - 1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ci, chapters, playing, progress, chapter, enterChapter])

  // ---------- 地图图层 ----------
  const currentIdx = Math.round(progress)
  const storyLayers = useMemo<TrackLayer[]>(() => {
    if (chapter.mapMode === 'single') {
      const colors = track.cat.map((c) => catColor(c))
      return [
        { id: STORY_TRACK_ID, lon: track.lon, lat: track.lat, color: 'rgba(169,191,212,0.28)', width: 1.5, dash: [3, 5], pickRadius: 0 },
        { id: STORY_TRACK_ID, lon: track.lon, lat: track.lat, colors, width: 3.2, upTo: progress, halo: true, pickRadius: 10 },
      ]
    }
    return []
  }, [chapter.mapMode, track, progress])

  const historyLayers = useMemo<TrackLayer[]>(() => {
    if (chapter.mapMode !== 'history') return []
    const count = Math.floor((progress / 100) * data.storms.length)
    return data.storms.slice(0, count).map((s) => {
      const tr = data.tracks[s.sid]
      return { id: s.sid, lon: tr.lon, lat: tr.lat, color: catColor(s.maxCat), width: 1.1, opacity: 0.55, pickRadius: 0 }
    })
  }, [chapter.mapMode, progress, data])

  const other = useMemo(() => {
    if (compareOtherSid && data.tracks[compareOtherSid]) return data.storms.find((s) => s.sid === compareOtherSid) ?? null
    return data.storms.find((s) => s.name === 'MANGKHUT' && s.season === 2018) ?? data.storms.find((s) => s.sid !== meta.sid) ?? null
  }, [compareOtherSid, data, meta.sid])

  const compareLayers = useMemo<TrackLayer[]>(() => {
    if (chapter.mapMode !== 'compare' || !other) return []
    const otr = data.tracks[other.sid]
    return [
      { id: other.sid, lon: otr.lon, lat: otr.lat, color: '#f2b35b', width: 3, dash: [8, 6], halo: true, pickRadius: 10 },
      { id: meta.sid, lon: track.lon, lat: track.lat, color: '#4fd1e8', width: 3, halo: true, pickRadius: 10 },
    ]
  }, [chapter.mapMode, other, data, meta.sid, track])

  const layers = chapter.mapMode === 'single' ? storyLayers : chapter.mapMode === 'history' ? historyLayers : compareLayers

  const markers = useMemo(() => {
    if (chapter.mapMode === 'single') {
      const mk: MapMarker[] = chapter.keyPoints
        .filter((k) => k.idx <= progress + 0.01)
        .map((k) => ({ lon: track.lon[k.idx], lat: track.lat[k.idx], color: k.color ?? '#f2b35b', size: 5, kind: 'ring' as const, label: k.label, labelDx: 14, labelDy: -10 }))
      if (progress > 0.2) {
        const i = currentIdx
        const iso = new Date(new Date(meta.start).getTime() + track.t[i] * 3600 * 1000).toISOString()
        mk.push({ lon: track.lon[i], lat: track.lat[i], color: catColor(track.cat[i]), size: 6, kind: 'pulse', label: `${shortName(meta.name)} · ${toCST(iso).slice(5)}`, labelDx: 14, labelDy: 16 })
      }
      return mk
    }
    if (chapter.mapMode === 'compare' && other) {
      const otr = data.tracks[other.sid]
      const oi = otr.cma.reduce<number>((b, v, i) => ((v ?? -1) > (otr.cma[b] ?? -1) ? i : b), 0)
      const pi = track.cma.reduce<number>((b, v, i) => ((v ?? -1) > (track.cma[b] ?? -1) ? i : b), 0)
      return [
        { lon: track.lon[pi], lat: track.lat[pi], color: '#4fd1e8', size: 5, kind: 'ring' as const, label: `利奇马 峰值 ${(track.cma[pi]! * KT2MS).toFixed(1)} m/s`, labelDx: 12, labelDy: -10 },
        { lon: otr.lon[oi], lat: otr.lat[oi], color: '#f2b35b', size: 5, kind: 'ring' as const, label: `${stormTitle(other)} 峰值 ${other.maxCma !== null ? (other.maxCma * KT2MS).toFixed(1) : '--'} m/s`, labelDx: 12, labelDy: 14 },
      ]
    }
    return []
  }, [chapter, progress, track, meta, currentIdx, other, data])

  const bounds = chapter.bounds as Bounds
  const chapterDone = chapter.mapMode === 'single' ? progress >= Math.min(lastSeg, chapter.range[1]) - 0.01 : chapter.mapMode === 'history' ? progress >= 100 : false

  const mapHover = useCallback((id: string | null, _x: number, _y: number, idx?: number) => {
    if (id === STORY_TRACK_ID && idx !== undefined) setHoverIdx(idx)
    else setHoverIdx(null)
  }, [])

  return (
    <div className={`story ${reducedMotion ? 'reduce-motion' : ''}`}>
      <div className="story-map">
        <CoastMap
          features={features}
          tracks={layers}
          markers={markers}
          view={view}
          onViewChange={setView}
          bounds={bounds}
          resetView={(size) => fitRect(bounds, size, computeInsets(), 24)}
          onHover={mapHover}
          onClick={(id, idx) => {
            if (id === STORY_TRACK_ID && idx !== undefined) setProgress(idx)
          }}
          onReset={() => setView(fitChapter(chapter))}
          showNote
        />
      </div>

      <aside className="story-panel panel" aria-live="polite" ref={panelRef}>
        <div className="story-kicker">
          {chapter.kicker}
          <span className="story-count">
            {ci + 1} / {chapters.length}
          </span>
        </div>
        <h2 className="story-title">{chapter.title}</h2>
        <div className="story-text">
          {chapter.paragraphs.map((t, i) => (
            <p key={i}>{t}</p>
          ))}
          {chapter.keyPoints.length > 0 && (
            <div className="story-keys">
              <div className="story-keys-title">关键节点</div>
              {chapter.keyPoints.map((k) => (
                <div key={k.idx} className={`story-key ${k.idx <= progress + 0.01 ? 'visible' : ''}`}>
                  <button className="story-key-btn" onClick={() => { setProgress(k.idx); setPlaying(false) }} title="跳转到该时刻">
                    <i style={{ background: k.color ?? '#f2b35b' }} />
                    <span className="story-key-label">{k.label}</span>
                  </button>
                  <div className="story-key-text">{k.text}</div>
                </div>
              ))}
            </div>
          )}
          {chapter.notes?.map((n, i) => (
            <p key={`n${i}`} className="story-note">
              {n}
            </p>
          ))}
        </div>
        {chapter.stats && chapter.stats(meta, track).length > 0 && (
          <div className="story-stats">
            {chapter.stats(meta, track).map((s) => (
              <div key={s.label} className="story-stat">
                <div className="story-stat-value num">{s.value}</div>
                <div className="story-stat-label">
                  {s.label}
                  {s.sub && <span>{s.sub}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
        {chapter.atlas && (
          <button className="story-atlas-link" onClick={() => onAtlas(chapter.atlas!.tab)} title={chapter.atlas.hint}>
            <span className="story-atlas-ico" aria-hidden>◈</span>
            <span className="story-atlas-text">
              <span className="story-atlas-label">{chapter.atlas.label}</span>
              {chapter.atlas.hint && <span className="story-atlas-hint">{chapter.atlas.hint}</span>}
            </span>
            <span className="story-atlas-arrow" aria-hidden>→</span>
          </button>
        )}
      </aside>

      <div className="story-bottom panel" ref={bottomRef}>
        <div className="story-nav">
          <div className="story-nav-left">
            <button className="btn btn-sm" onClick={() => enterChapter(0)} title="回到序章">
              重新开始
            </button>
            <button className="btn btn-sm" onClick={() => ci > 0 && enterChapter(ci - 1)} disabled={ci === 0}>
              ← 上一章
            </button>
            <button className={`btn btn-sm ${chapterDone ? 'btn-warm' : ''}`} onClick={() => (ci < chapters.length - 1 ? enterChapter(ci + 1) : onExitToExplore())}>
              {ci < chapters.length - 1 ? '下一章 →' : '进入自由探索 →'}
            </button>
          </div>
          <div className="story-dots" role="tablist" aria-label="章节">
            {chapters.map((c, i) => (
              <button key={c.id} role="tab" aria-selected={i === ci} className={`story-dot ${i === ci ? 'on' : ''} ${i < ci ? 'done' : ''}`} onClick={() => enterChapter(i)} title={`${c.kicker} · ${c.title}`}>
                <span>{c.kicker}</span>
              </button>
            ))}
          </div>
          <div className="story-nav-right">
            <button className="btn btn-ghost btn-sm" onClick={onData}>
              数据与方法
            </button>
            <button className="btn btn-ghost btn-sm" onClick={onExitToExplore}>
              跳过故事
            </button>
          </div>
        </div>

        {chapter.mapMode === 'single' && (
          <div className="story-chart">
            <div className="story-chart-head">
              <span className="story-chart-title">强度曲线 · CMA 2 分钟平均风速（m/s）与中心气压（hPa）</span>
              <span className="muted">空心点 = 插值时次 · 曲线断开 = 数据缺失</span>
            </div>
            <IntensityChart track={track} upto={progress} current={hoverIdx ?? currentIdx} marks={chapter.keyPoints} onHover={setHoverIdx} onSeek={(i) => { setProgress(i); setPlaying(false) }} height={150} />
            <div className="story-timeline">
              <Timeline
                progress={progress}
                segments={lastSeg}
                playing={playing}
                onToggle={() => setPlaying((v) => !v)}
                onSeek={(v) => { setProgress(v); setPlaying(false) }}
                speed={speed}
                onSpeed={setSpeed}
              />
              <PointReadout meta={meta} track={track} idx={hoverIdx ?? currentIdx} />
            </div>
          </div>
        )}

        {chapter.mapMode === 'history' && (
          <div className="story-history">
            <div className="story-history-text">
              <div>
                <b>已显示 {historyLayers.length.toLocaleString()}</b> / {data.storms.length.toLocaleString()} 条轨迹 · 按季节顺序逐步出现
              </div>
              <div className="muted">拖动进度条可控制显示数量；完成后再拖动不会改变任何统计。</div>
            </div>
            <Timeline progress={progress} segments={100} playing={playing} onToggle={() => { if (!playing && progress >= 100) setProgress(0); setPlaying((v) => !v) }} onSeek={(v) => { setProgress(v); setPlaying(false) }} speed={speed} onSpeed={setSpeed} />
            <div className="legend">
              {[1, 2, 3, 4, 5, 6, 9].map((c) => (
                <span key={c} className="legend-item">
                  <i style={{ background: catColor(c) }} />
                  {c === 7 ? '超强台风' : data.catNames[String(c)] ?? ''}
                </span>
              ))}
            </div>
          </div>
        )}

        {chapter.mapMode === 'compare' && other && (
          <div className="story-compare">
            <div className="story-compare-head">
              <div className="story-compare-title">
                <span className="cmp-a">━ 利奇马 2019</span>
                <span className="cmp-b">┅ {stormTitle(other)} {other.season}</span>
                <span className="muted">横轴：距首条有效记录的小时数</span>
              </div>
              <button className="btn btn-sm" onClick={() => setPickerOpen(true)}>
                更换对照风暴…
              </button>
            </div>
            <CompareChart a={{ meta, track }} b={{ meta: other, track: data.tracks[other.sid] }} height={150} />
            <div className="story-compare-foot">
              <button className="btn btn-primary" onClick={onRestart}>
                重新观看
              </button>
              <button className="btn" onClick={onExitToExplore}>
                自由探索
              </button>
            </div>
          </div>
        )}
      </div>

      {pickerOpen && (
        <StormPicker
          data={data}
          exclude={[meta.sid]}
          current={other?.sid ?? null}
          onPick={(sid) => {
            onCompareOtherChange(sid)
            setPickerOpen(false)
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </div>
  )
}
