import { useState } from 'react'
import IntensityChart from '../charts/IntensityChart'
import { KT2MS, type StormMeta, type StormTrack } from '../../data/types'
import { toCST, formatHours } from '../../data/time'

interface Pair {
  meta: StormMeta
  track: StormTrack
}

interface Props {
  a: Pair
  b: Pair
  height?: number
}

function hasCma(t: StormTrack): boolean {
  return t.cma.some((v) => v !== null)
}

/** 两场风暴的强度曲线比较；支持“相对时间”与“各自发生时间”两种对齐方式 */
export default function CompareChart({ a, b, height = 160 }: Props) {
  const [mode, setMode] = useState<'relative' | 'absolute'>('relative')
  const aOk = hasCma(a.track)
  const bOk = hasCma(b.track)
  const absDomain: [number, number] = [
    Math.min(new Date(a.meta.start).getTime(), new Date(b.meta.start).getTime()) - 12 * 3600 * 1000,
    Math.max(new Date(a.meta.end).getTime(), new Date(b.meta.end).getTime()) + 12 * 3600 * 1000,
  ]
  return (
    <div className="compare-chart">
      <div className="compare-chart-head">
        <div className="seg" role="group" aria-label="时间对齐方式">
          <button className={`seg-btn ${mode === 'relative' ? 'on' : ''}`} onClick={() => setMode('relative')} aria-pressed={mode === 'relative'}>
            距首条记录的时间
          </button>
          <button className={`seg-btn ${mode === 'absolute' ? 'on' : ''}`} onClick={() => setMode('absolute')} aria-pressed={mode === 'absolute'}>
            各自发生时间
          </button>
        </div>
        <span className="muted compare-hint">
          {mode === 'relative' ? '两场风暴发生在不同年份，这里只按各自“开始后第几小时”对齐，不表示同时发生。' : '横轴为各自的北京时间；两条曲线来自不同年份，不可按同一日期解读。'}
        </span>
      </div>
      <div className="compare-row">
        <div className="compare-label">
          <span className="cmp-a">━</span> {a.meta.name} {a.meta.season}
          <div className="muted">
            {toCST(a.meta.start)} 起 · {formatHours(a.meta.hours)} · {a.meta.n} 点
          </div>
        </div>
        {aOk ? (
          <IntensityChart
            track={a.track}
            height={height}
            compact
            lineColor="#4fd1e8"
            xMode={mode === 'absolute' ? 'absolute' : 'hours'}
            xDomain={mode === 'absolute' ? absDomain : undefined}
            startMs={new Date(a.meta.start).getTime()}
            showPressure={false}
            ariaLabel={`${a.meta.name} ${a.meta.season} 风速曲线`}
          />
        ) : (
          <div className="compare-na">该风暴没有可比口径（CMA）的强度数据，不可比较</div>
        )}
      </div>
      <div className="compare-row">
        <div className="compare-label">
          <span className="cmp-b">┅</span> {b.meta.name} {b.meta.season}
          <div className="muted">
            {toCST(b.meta.start)} 起 · {formatHours(b.meta.hours)} · {b.meta.n} 点
          </div>
        </div>
        {bOk ? (
          <IntensityChart
            track={b.track}
            height={height}
            compact
            lineColor="#f2b35b"
            dashed
            xMode={mode === 'absolute' ? 'absolute' : 'hours'}
            xDomain={mode === 'absolute' ? absDomain : undefined}
            startMs={new Date(b.meta.start).getTime()}
            showPressure={false}
            ariaLabel={`${b.meta.name} ${b.meta.season} 风速曲线`}
          />
        ) : (
          <div className="compare-na">该风暴没有可比口径（CMA）的强度数据，不可比较</div>
        )}
      </div>
      <div className="compare-stats">
        <div>
          <span className="muted">峰值风速 (CMA) </span>
          <b className="cmp-a">{a.meta.maxCma !== null ? `${(a.meta.maxCma * KT2MS).toFixed(1)}` : '--'} m/s</b>
          <span className="muted"> vs </span>
          <b className="cmp-b">{b.meta.maxCma !== null ? `${(b.meta.maxCma * KT2MS).toFixed(1)}` : '--'} m/s</b>
        </div>
        <div>
          <span className="muted">记录时长 </span>
          <b className="cmp-a">{formatHours(a.meta.hours)}</b>
          <span className="muted"> vs </span>
          <b className="cmp-b">{formatHours(b.meta.hours)}</b>
        </div>
        <div>
          <span className="muted">CMA 缺测时次 </span>
          <b className="cmp-a">{a.meta.cmaMissing}</b>
          <span className="muted"> vs </span>
          <b className="cmp-b">{b.meta.cmaMissing}</b>
        </div>
      </div>
    </div>
  )
}
