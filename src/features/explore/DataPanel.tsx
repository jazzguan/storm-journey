import { Modal } from '../../components/ui'
import { CATEGORY_DEFS, type StormDataset } from '../../data/types'
import { formatHours } from '../../data/time'

export const CMA_SOURCES = [
  { label: '中央气象台：超强台风“利奇马”在浙江温岭市城南镇登陆（2019-08-10）', url: 'http://www.cma.gov.cn/2011xwzx/zdbk/jdbkxw/201908/t20190810_532548.html' },
  { label: '中央气象台：“利奇马”于 11 日 20 时 50 分前后在青岛市黄岛区沿海登陆（2019-08-11）', url: 'http://www.cma.gov.cn/2011xzt/2019zt/2019tf/20190808/2018070902/202111/t20211103_4137649.html' },
  { label: '中央气象台：超强台风“利奇马”的一生（2019-08-14，含 13 日 14 时停止编号）', url: 'http://www.cma.gov.cn/2011xwzx/2011xqxxw/2011xzytq/201908/t20190814_533010.html' },
]

export default function DataPanel({ data, onClose }: { data: StormDataset; onClose: () => void }) {
  const s = data.stats
  return (
    <Modal title="数据与方法" onClose={onClose} wide>
      <h4>1. 数据来源</h4>
      <ul>
        <li>
          轨迹与强度：NOAA NCEI <b>IBTrACS v04r01</b>（International Best Track Archive for Climate Stewardship），西北太平洋子集文件 <code>{data.source.file}</code>，下载于 2026-11-24（服务器文件更新时间 2026-11-22 14:59 UTC）。
        </li>
        <li>
          文件校验：{data.source.bytes.toLocaleString()} 字节，SHA-256 <code className="mono">{data.source.sha256}</code>
        </li>
        <li>
          DOI：10.25921/82ty-9e16；引用要求：Knapp et al. (2010, BAMS) 与 Gahtan et al. (2024) 两条文献，详见 IBTrACS 产品页。数据对研究与教育用途开放（WDC / WMO Resolution 40 框架）。
        </li>
        <li>
          登陆事件文字（时间、地点、强度）：中国气象局政府门户网站 / 中央气象台通报（见第 7 节链接）。这些信息仅用于叙述，不参与任何计算。
        </li>
        <li>海岸线：Natural Earth 50m land（公有领域），仅作地理参照。地图为 Web Mercator 投影，比例尺随纬度变化。</li>
      </ul>
      <h4>2. 覆盖范围</h4>
      <ul>
        <li>
          海域：西北太平洋（BASIN = WP）；季节：{data.scope.seasonMin}–{data.scope.seasonMax}；只保留 TRACK_TYPE = main 的主轨迹。
        </li>
        <li>
          风暴 {s.storms.toLocaleString()} 个，记录点 {s.points.toLocaleString()} 个，其中 IBTrACS 插值时次 {s.interpolatedPoints.toLocaleString()} 个，原始时次 {s.originalPoints.toLocaleString()} 个。
        </li>
        <li>
          2025–2026 年的风暴在当前版本中仍为 PROVISIONAL / US-PROVISIONAL 轨迹，未纳入；1980 年以前的记录因观测能力与机构口径差异未纳入。
        </li>
      </ul>
      <h4>3. 变量与单位</h4>
      <table>
        <thead>
          <tr>
            <th>界面中的量</th>
            <th>IBTrACS 字段</th>
            <th>机构 / 口径</th>
            <th>原始单位 → 显示</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>位置、时间</td>
            <td>LAT, LON, ISO_TIME</td>
            <td>IBTrACS 综合位置；UTC</td>
            <td>度；展示时换算为北京时间（UTC+8）并标注</td>
          </tr>
          <tr>
            <td>风速（主）</td>
            <td>CMA_WIND</td>
            <td>中国气象局，2 分钟平均最大风速</td>
            <td>kt → m/s（×0.514444）</td>
          </tr>
          <tr>
            <td>强度等级、色阶</td>
            <td>CMA_CAT</td>
            <td>GB/T 28591-2012 等级</td>
            <td>0–9；色阶阈值 17.2 / 24.5 / 32.7 / 41.5 / 51.0 m/s</td>
          </tr>
          <tr>
            <td>中心气压</td>
            <td>CMA_PRES</td>
            <td>中国气象局</td>
            <td>hPa</td>
          </tr>
          <tr>
            <td>对照风速</td>
            <td>TOKYO_WIND（= WMO_WIND，当 WMO_AGENCY=tokyo）</td>
            <td>JMA，10 分钟平均</td>
            <td>kt → m/s；仅在原始时次取值</td>
          </tr>
          <tr>
            <td>距陆地、陆地段标记</td>
            <td>DIST2LAND, LANDFALL</td>
            <td>IBTrACS 基于海岸线掩膜推算</td>
            <td>km；LANDFALL=0 表示到下一时次最近陆地距离为 0</td>
          </tr>
        </tbody>
      </table>
      <h4>4. 清洗规则</h4>
      <ul>
        <li>丢弃 TRACK_TYPE ≠ main、BASIN ≠ WP、SEASON &lt; 1980 的行；丢弃坐标或时间无效的行（本次为 0）。</li>
        <li>风速 &lt; 0 的值视为缺测；空单元格一律视为缺测（null），不填零、不插值。</li>
        <li>IFLAG 中无 “O” 的时次视为 IBTrACS 插值点，前端以空心点标出；峰值统计优先使用原始时次。</li>
        <li>lat/lon 保留 2 位小数，风速取整 kt。全部规则与逐行过滤统计见 <code>docs/data_audit.md</code>，逐字抽查见 <code>docs/spot_check.md</code>。</li>
      </ul>
      <h4>5. 缺失与可比性</h4>
      <ul>
        <li>
          CMA 风速缺测：全部时次 {s.cmaMissingPoints.toLocaleString()}（{((s.cmaMissingPoints / s.points) * 100).toFixed(1)}%）；其中 CMA 机构位原始时次（IFLAG 第 3 位为 “O”）缺测 {s.cmaMissingOriginalPoints.toLocaleString()} 个。缺测多出现在编号前（热带低压阶段）与停止编号后（温带转化阶段）。
        </li>
        <li>
          JMA 风速在 JMA 机构位原始时次（IFLAG 第 2 位为 “O”）的缺测 {s.jmaMissingOriginalPoints.toLocaleString()} 个，早年热带低压阶段常无风速值。
        </li>
        <li>比较视图只比较 CMA 口径的风速；某条轨迹没有任何 CMA 风速时显示“不可比较”。</li>
        <li>2 分钟平均（CMA）与 10 分钟平均（JMA）不可直接比较大小；本项目不把二者放在同一曲线上。</li>
      </ul>
      <h4>6. 不能从这些数据推断什么</h4>
      <ul>
        <li>轨迹点是风暴中心估计位置，不代表风圈、降雨、云图或灾害范围；地图上没有风场，任何光晕与底纹均为装饰。</li>
        <li>数据能说明何时转向、何时达到峰值，不能说明原因；跨年比较受观测能力、机构方法与统计口径变化影响，本项目不做气候趋势结论。</li>
        <li>“最后一条记录”不等于物理消散；IBTrACS 陆地段标记（LANDFALL==0，表示未来 3h 内临近陆地）与官方公布的登陆次数、时间、地点存在分辨率差异，不可直接当作登陆次数。</li>
      </ul>
      <h4>7. 故事中引用的官方资料</h4>
      <ul>
        {CMA_SOURCES.map((x) => (
          <li key={x.url}>
            <a href={x.url} target="_blank" rel="noreferrer">
              {x.label}
            </a>
          </li>
        ))}
        <li>
          <a href="https://www.ncei.noaa.gov/products/international-best-track-archive" target="_blank" rel="noreferrer">
            IBTrACS 产品页、字段文档（v04r01 column documentation）与技术说明
          </a>
        </li>
      </ul>
      <h4>8. 等级色阶</h4>
      <div className="legend">
        {CATEGORY_DEFS.map((c) => (
          <span key={c.cat} className="legend-item" title={c.range}>
            <i style={{ background: c.color }} />
            {c.label} {c.range}
          </span>
        ))}
      </div>
      <p className="muted" style={{ marginTop: 8 }}>
        记录时长按首末记录时间差计算（利奇马：{formatHours(300)}），记录点数包含插值时次。
      </p>
    </Modal>
  )
}
