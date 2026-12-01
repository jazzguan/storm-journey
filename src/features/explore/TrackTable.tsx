import { KT2MS, catLabel, type StormMeta, type StormTrack } from '../../data/types'
import { toCST } from '../../data/time'

/** 可访问数据表：图表的文字替代。列出全部记录点（含插值点），空值显示“缺失”而不是 0。 */
export default function TrackTable({ meta, track }: { meta: StormMeta; track: StormTrack }) {
  return (
    <div className="data-table-wrap">
      <div className="data-table-head">
        <span>
          全部 {track.t.length} 个记录点（北京时间 · CMA 风速 m/s · CMA 气压 hPa · JMA 风速 m/s）
        </span>
      </div>
      <table className="data-table">
        <caption className="sr-only">
          {meta.name} {meta.season} 逐时次记录表
        </caption>
        <thead>
          <tr>
            <th>#</th>
            <th>时间（北京时间）</th>
            <th>纬度</th>
            <th>经度</th>
            <th>风速 m/s</th>
            <th>等级</th>
            <th>气压 hPa</th>
            <th>JMA m/s</th>
            <th>性质</th>
            <th>记录</th>
          </tr>
        </thead>
        <tbody>
          {track.t.map((_, i) => (
            <tr key={i}>
              <td className="num">{i}</td>
              <td className="num">{toCST(new Date(new Date(meta.start).getTime() + track.t[i] * 3600 * 1000).toISOString())}</td>
              <td className="num">{track.lat[i].toFixed(1)}</td>
              <td className="num">{track.lon[i].toFixed(1)}</td>
              <td className="num">{track.cma[i] === null ? '缺失' : (track.cma[i] * KT2MS).toFixed(1)}</td>
              <td>{catLabel(track.cat[i])}</td>
              <td className="num">{track.cmaPres[i] ?? '缺失'}</td>
              <td className="num">{track.jma[i] === null ? '无原始记录' : (track.jma[i] * KT2MS).toFixed(1)}</td>
              <td>{track.nat[i]}</td>
              <td>{track.interp[i] ? '插值' : '原始'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
