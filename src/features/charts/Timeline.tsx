import { KT2MS, catColor, catLabel, type StormMeta, type StormTrack } from '../../data/types'
import { toCST } from '../../data/time'

interface TimelineProps {
  progress: number
  segments: number
  playing: boolean
  onToggle: () => void
  onSeek: (p: number) => void
  speed: number
  onSpeed: (s: number) => void
  disabled?: boolean
  compact?: boolean
}

/** 播放控制：播放/暂停、速度、拖动条、当前时间（北京时间） */
export default function Timeline(p: TimelineProps) {
  const { progress, segments, playing, onToggle, onSeek, speed, onSpeed, disabled, compact } = p
  const pct = segments > 0 ? (progress / segments) * 100 : 0
  return (
    <div className={`timeline ${compact ? 'timeline-compact' : ''}`}>
      <button className="btn btn-primary btn-icon" onClick={onToggle} disabled={disabled} aria-label={playing ? '暂停' : '播放'} title={playing ? '暂停（空格）' : '播放（空格）'}>
        {playing ? (
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <rect x="2" y="1" width="3.5" height="12" fill="currentColor" />
            <rect x="8.5" y="1" width="3.5" height="12" fill="currentColor" />
          </svg>
        ) : (
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <path d="M2 1 L13 7 L2 13 Z" fill="currentColor" />
          </svg>
        )}
      </button>
      <div className="timeline-slider">
        <input
          type="range"
          min={0}
          max={segments}
          step={0.01}
          value={progress}
          onChange={(e) => onSeek(Number(e.target.value))}
          disabled={disabled}
          aria-label="时间轴：拖动以查看任意时刻"
          style={{ '--pct': `${pct}%` } as React.CSSProperties}
        />
      </div>
      <div className="speed-group" role="group" aria-label="播放速度">
        {[0.5, 1, 2, 4].map((s) => (
          <button key={s} className={`chip ${speed === s ? 'on' : ''}`} onClick={() => onSpeed(s)} aria-pressed={speed === s}>
            {s}×
          </button>
        ))}
      </div>
    </div>
  )
}

/** 当前时刻读数 */
export function PointReadout({ meta, track, idx }: { meta: StormMeta; track: StormTrack; idx: number | null }) {
  if (idx === null || idx < 0 || idx >= track.t.length) {
    return (
      <div className="readout">
        <div className="readout-empty">移动到曲线上或拖动时间轴查看某一时刻</div>
      </div>
    )
  }
  const kt = track.cma[idx]
  const ms = kt === null ? null : kt * KT2MS
  const start = new Date(meta.start).getTime()
  const iso = new Date(start + track.t[idx] * 3600 * 1000).toISOString()
  return (
    <div className="readout" aria-live="polite">
      <div className="readout-time">
        <span className="num">{toCST(iso)}</span>
        <span className="muted">北京时间</span>
      </div>
      <div className="readout-grid">
        <div>
          <span className="readout-k">位置</span>
          <span className="num">
            {track.lat[idx].toFixed(1)}°N, {track.lon[idx].toFixed(1)}°E
          </span>
        </div>
        <div>
          <span className="readout-k">风速 (CMA)</span>
          <span className="num" style={{ color: catColor(track.cat[idx]) }}>
            {ms === null ? '数据缺失' : `${ms.toFixed(1)} m/s`}
          </span>
          {track.cat[idx] !== null && track.cat[idx] !== undefined && <span className="tag" style={{ marginLeft: 6, borderColor: catColor(track.cat[idx]), color: catColor(track.cat[idx]) }}>{catLabel(track.cat[idx])}</span>}
          {ms !== null && track.interp[idx] && (
            <span className="tag tag-warn" style={{ marginLeft: 6 }}>
              插值点
            </span>
          )}
        </div>
        <div>
          <span className="readout-k">中心气压 (CMA)</span>
          <span className="num">{track.cmaPres[idx] === null ? '数据缺失' : `${track.cmaPres[idx]} hPa`}</span>
        </div>
        <div>
          <span className="readout-k">对照：JMA 10 分钟风</span>
          <span className="num">{track.jma[idx] === null ? '无原始记录' : `${(track.jma[idx] * KT2MS).toFixed(1)} m/s`}</span>
        </div>
        <div>
          <span className="readout-k">距最近陆地</span>
          <span className="num">{track.d2l[idx] === null ? '数据缺失' : track.d2l[idx] === 0 ? '位于陆地 / 海岸线' : `${track.d2l[idx]} km`}</span>
        </div>
        <div>
          <span className="readout-k">系统性质</span>
          <span>{track.nat[idx]}</span>
        </div>
      </div>
    </div>
  )
}
