import { useCallback, useEffect, useMemo, useState } from 'react'
import { TopBar, Spinner, ErrorNote } from './components/ui'
import { useCoastline, useStormData } from './data/load'
import { useReducedMotion } from './data/reducedMotion'
import { catColor } from './data/types'
import CoastMap, { type TrackLayer } from './features/map/CoastMap'
import { fitRect, type View } from './features/map/projection'
import Story from './features/story/Story'
import Explore from './features/explore/Explore'
import DataPanel from './features/explore/DataPanel'
import { Atlas, type AtlasTab } from './features/atlas/Atlas'
import { StoreProvider } from './app/store'
import './styles/atlas.css'

type Mode = 'home' | 'story' | 'explore' | 'atlas'

export default function App() {
  const state = useStormData()
  const coast = useCoastline()
  const [reducedMotion, setReducedMotion] = useReducedMotion()
  const [mode, setMode] = useState<Mode>('home')
  const [dataOpen, setDataOpen] = useState(false)
  const [compareOtherSid, setCompareOtherSid] = useState<string | null>(null)
  const [storyKey, setStoryKey] = useState(0)
  const [view, setView] = useState<View>({ cx: 0, cy: 0, scale: 400 })
  const [atlasTab, setAtlasTab] = useState<AtlasTab>('mv')

  const goStory = useCallback(() => {
    setMode('story')
    setStoryKey((k) => k + 1)
  }, [])
  const goExplore = useCallback(() => setMode('explore'), [])
  const goAtlas = useCallback((tab?: AtlasTab) => {
    if (tab) setAtlasTab(tab)
    setMode('atlas')
  }, [])
  const goHome = useCallback(() => setMode('home'), [])

  // 首页地图：全部轨迹淡显 + 主角高亮
  const homeLayers = useMemo<TrackLayer[]>(() => {
    if (state.status !== 'ready') return []
    const sid = state.data.protagonist.sid
    return [
      ...state.data.storms.map((s) => ({ lon: state.data.tracks[s.sid].lon, lat: state.data.tracks[s.sid].lat, color: catColor(s.maxCat), width: 1, opacity: 0.28 })),
      ...(sid ? [{ lon: state.data.tracks[sid].lon, lat: state.data.tracks[sid].lat, color: '#4fd1e8', width: 3, opacity: 1, halo: true }] : []),
    ]
  }, [state])

  // 首页：轨迹铺在文字右侧的可见区域内
  useEffect(() => {
    const size = { width: window.innerWidth, height: window.innerHeight }
    const inset = window.matchMedia('(max-width: 980px)').matches
      ? { left: 12, top: 60, right: 12, bottom: Math.round(size.height * 0.5) }
      : { left: 520, top: 40, right: 20, bottom: 40 }
    setView(fitRect({ minLon: 100, minLat: 0, maxLon: 180, maxLat: 62 }, size, inset, 24))
  }, [mode])

  // Ctrl/⌘+D 打开数据说明；Esc 关闭
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        setDataOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    document.documentElement.classList.toggle('reduce-motion', reducedMotion)
  }, [reducedMotion])

  if (state.status === 'loading') {
    return (
      <div className="app">
        <Spinner label="正在加载 IBTrACS 轨迹数据（约 7 MB）…" />
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="app">
        <ErrorNote title="数据加载失败">
          <p>无法读取 <code>public/data/storms.json</code>：{state.message}</p>
          <p>请确认已执行 <code>python scripts/build_data.py</code> 生成数据，并通过 <code>npm run dev</code> 或 <code>npm run preview</code> 访问（直接双击 index.html 无法加载 JSON）。</p>
        </ErrorNote>
      </div>
    )
  }

  const data = state.data
  const features = coast.features
  const sid = data.protagonist.sid
  const hero = data.storms.find((s) => s.sid === sid) ?? data.storms[0]

  return (
    <StoreProvider data={data}>
    <div className={`app ${reducedMotion ? 'reduce-motion' : ''}`}>
      {coast.status === 'error' && (
        <div className="notice-bar" role="status">
          海岸线底图（Natural Earth）加载失败，当前仅显示轨迹、经纬网与城市参照点。
        </div>
      )}
      {mode === 'home' && (
        <div className="home">
          <div className="home-map">
            <CoastMap features={features} tracks={homeLayers} view={view} onViewChange={setView} interactive={false} showNote={false} ariaLabel="西北太平洋 1980–2024 年台风轨迹概览" />
            <div className="home-vignette" />
          </div>
          <header className="home-top">
            <div className="brand">
              <span className="brand-title">风暴之迹</span>
              <span className="brand-sub">Tracing the Storm</span>
            </div>
            <button className="btn btn-sm" onClick={() => setDataOpen(true)}>
              数据与方法
            </button>
          </header>
          <main className="home-main">
            <div className="kicker">交互式数据故事 · 西北太平洋</div>
            <h1 className="home-title">
              跟随一场风暴，
              <br />
              读懂台风的旅程
            </h1>
            <p className="home-sub">
              2019 年，台风“利奇马”从菲律宾以东洋面出发，穿过东海、两次登陆，最后在渤海湾结束记录。它的每一步，都被最佳路径数据记录下来。
            </p>
            <div className="home-facts">
              <span>
                <b className="num">{data.stats.storms.toLocaleString()}</b> 场风暴
              </span>
              <span>
                <b className="num">{data.stats.points.toLocaleString()}</b> 个记录点
              </span>
              <span>
                <b className="num">
                  {data.scope.seasonMin}–{data.scope.seasonMax}
                </b>{' '}
                年
              </span>
              <span className="muted">IBTrACS v04r01 · NOAA NCEI</span>
            </div>
            <div className="home-actions">
              <button className="btn btn-primary btn-lg" onClick={goStory} autoFocus>
                开始旅程 →
              </button>
              <button className="btn btn-lg" onClick={goExplore}>
                自由探索
              </button>
              <button className="btn btn-lg" onClick={() => goAtlas()}>
                风暴图谱
              </button>
            </div>
            <div className="home-hint muted">
              故事约 4–6 分钟，可随时暂停、跳过或按 ← → 切换章节 ·{' '}
              <button className="link-btn" onClick={() => setReducedMotion(!reducedMotion)} aria-pressed={reducedMotion}>
                {reducedMotion ? '已开启减少动态效果' : '减少动态效果'}
              </button>
            </div>
          </main>
          <footer className="home-foot muted">
            轨迹为风暴中心记录点，不代表风圈或影响范围 · 地图：Web Mercator · 海岸线：Natural Earth ·{' '}
            <a href="https://www.ncei.noaa.gov/products/international-best-track-archive" target="_blank" rel="noreferrer">数据来源</a>
          </footer>
        </div>
      )}

      {mode !== 'home' && <TopBar mode={mode} onHome={goHome} onStory={goStory} onExplore={goExplore} onAtlas={() => goAtlas()} onData={() => setDataOpen(true)} />}

      {mode === 'story' && (
        <Story
          key={storyKey}
          data={data}
          features={features}
          reducedMotion={reducedMotion}
          onExitToExplore={goExplore}
          onRestart={() => {
            setStoryKey((k) => k + 1)
          }}
          compareOtherSid={compareOtherSid}
          onCompareOtherChange={setCompareOtherSid}
          onData={() => setDataOpen(true)}
          onAtlas={goAtlas}
        />
      )}

      {mode === 'explore' && <Explore data={data} features={features} reducedMotion={reducedMotion} initialSelectedSid={hero?.sid ?? null} onData={() => setDataOpen(true)} />}

      {mode === 'atlas' && <Atlas key={atlasTab} data={data} features={features} initialTab={atlasTab} />}

      {dataOpen && <DataPanel data={data} onClose={() => setDataOpen(false)} />}
    </div>
    </StoreProvider>
  )
}
