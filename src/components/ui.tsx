import { useEffect, useRef, useState, type ReactNode } from 'react'

/** 观测容器尺寸（ResizeObserver），返回 [ref, {w,h}]。 */
export function useSize<T extends HTMLElement>(): [React.RefObject<T | null>, { w: number; h: number }] {
  const ref = useRef<T | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect
      setSize({ w: Math.round(r.width), h: Math.round(r.height) })
    })
    ro.observe(el)
    setSize({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])
  return [ref, size]
}

export function TopBar(props: { mode: 'home' | 'story' | 'explore' | 'atlas'; onHome: () => void; onStory: () => void; onExplore: () => void; onAtlas: () => void; onData: () => void }) {
  const { mode, onHome, onStory, onExplore, onAtlas, onData } = props
  return (
    <header className="topbar">
      <div className="brand" onClick={onHome} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onHome()}>
        <span className="brand-title">风暴之迹</span>
        <span className="brand-sub">Tracing the Storm · 西北太平洋台风旅程</span>
      </div>
      <nav className="topbar-nav" aria-label="主导航">
        <button className={`btn btn-ghost btn-sm ${mode === 'story' ? 'active' : ''}`} onClick={onStory}>
          故事模式
        </button>
        <button className={`btn btn-ghost btn-sm ${mode === 'atlas' ? 'active' : ''}`} onClick={onAtlas}>
          风暴图谱
        </button>
        <button className={`btn btn-ghost btn-sm ${mode === 'explore' ? 'active' : ''}`} onClick={onExplore}>
          自由探索
        </button>
        <button className="btn btn-sm" onClick={onData}>
          数据与方法
        </button>
      </nav>
    </header>
  )
}

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="btn btn-sm" onClick={onClose} aria-label="关闭">
            关闭
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  )
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="stat">
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  )
}

export function Spinner({ label = '正在加载…' }: { label?: string }) {
  return (
    <div className="center-note">
      <div className="spinner" />
      <div>{label}</div>
    </div>
  )
}

export function ErrorNote({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="center-note">
      <h2>{title}</h2>
      <div className="dim" style={{ maxWidth: 520 }}>
        {children}
      </div>
    </div>
  )
}
