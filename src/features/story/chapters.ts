// 故事脚本：章节、播放范围、关键节点与文案
// 所有数字均来自 public/data/storms.json（IBTrACS v04r01）或已核实的公开资料（见文末来源）
import { KT2MS, type StormMeta, type StormTrack } from '../../data/types'
import { toCST, formatHours } from '../../data/time'

export interface KeyPoint {
  idx: number
  label: string
  text: string
  color?: string
}

export interface Chapter {
  id: 'prologue' | 'ch1' | 'ch2' | 'ch3' | 'ch4' | 'ch5' | 'final'
  kicker: string
  title: string
  /** 本章节播放的索引范围（含端点） */
  range: [number, number]
  /** 进入章节后是否自动播放 */
  autoPlay: boolean
  mapMode: 'single' | 'history' | 'compare'
  keyPoints: KeyPoint[]
  paragraphs: string[]
  notes?: string[]
  stats?: (m: StormMeta, t: StormTrack) => { label: string; value: string; sub?: string }[]
  bounds?: { minLon: number; minLat: number; maxLon: number; maxLat: number }
  /** 跳转到风暴图谱工作台的对应模块（深链） */
  atlas?: { tab: 'mv' | 'pca' | 'hier' | 'net' | 'field' | 'vol' | 'text' | 'evid'; label: string; hint?: string }
}

const fmt = (m: StormMeta, t: StormTrack, i: number) => toCST(new Date(new Date(m.start).getTime() + t.t[i] * 3600 * 1000).toISOString())
const ms = (kt: number | null) => (kt === null ? '缺测' : `${(kt * KT2MS).toFixed(1)} m/s`)

export function buildChapters(m: StormMeta, t: StormTrack): Chapter[] {
  const peakIdx = t.cma.reduce<number>((best, v, i) => ((v ?? -1) > (t.cma[best] ?? -1) ? i : best), 0)
  const firstCmaIdx = t.cma.findIndex((v) => v !== null)
  const firstCmaIdxFallback = firstCmaIdx > 0 ? firstCmaIdx : 0
  const tsIdx = t.cma.findIndex((v) => v !== null && v * KT2MS >= 17.2)
  const tyIdx = t.cma.findIndex((v) => v !== null && v * KT2MS >= 32.7)
  const supIdx = t.cma.findIndex((v) => v !== null && v * KT2MS >= 51)
  const lf = m.landfallEpisodes
  const last = t.t.length - 1
  const lf0 = lf[0] ?? 59
  const lf1 = lf[1] ?? 73
  // 第二次登陆之后：首次降到热带低压级（< 17.2 m/s）、CMA 最后一次给出强度、最后一条记录
  const tdIdx = t.cma.findIndex((v, i) => i >= lf1 && v !== null && v * KT2MS < 17.2)
  const tdAt = tdIdx > 0 ? tdIdx : Math.min(last, lf1 + 13)
  const cmaLastIdx = t.cma.reduce<number>((b, v, i) => (v !== null ? i : b), firstCmaIdxFallback)
  const lf1Next = Math.min(last, lf1 + 1)
  const toKmh = (kt: number | null) => (kt === null ? '--' : (kt * 1.852).toFixed(0))

  return [
    {
      id: 'prologue',
      kicker: '序章',
      title: '海面之上',
      range: [0, 6],
      autoPlay: true,
      mapMode: 'single',
      keyPoints: [
        {
          idx: 0,
          label: '首条记录',
          text: `${fmt(m, t, 0)}，${t.lat[0].toFixed(1)}°N、${t.lon[0].toFixed(1)}°E。此时还没有 CMA 风速记录，仅有 JMA 的位置与气压。`,
          color: '#4fd1e8',
        },
      ],
      paragraphs: [
        '在广阔的海面上，一场风暴开始留下记录。',
        `2019 年 8 月，西北太平洋。数据里，这条轨迹的第一条记录出现在 ${fmt(m, t, 0).slice(0, 10)} ${fmt(m, t, 0).slice(11)}（北京时间），菲律宾吕宋岛以东约 1,300 公里的洋面上。此时还没有强度记录，只有 JMA 给出的位置和 ${t.pres[0] ?? '--'} hPa 的中心气压；两天后 CMA 首次给出的风速只有 ${ms(t.cma[firstCmaIdx])}，属于热带低压级。`,
        '沿着它的轨迹，我们将看到它如何移动、变化，并最终走向消散。这条轨迹来自 NOAA 的 IBTrACS 最佳路径数据集，每一个点都是气象机构对风暴中心位置的事后估计，而不是风圈、降雨或灾害范围。',
      ],
      notes: [
        '本项目的主角是 2019 年第 9 号台风“利奇马”（LEKIMA）。中央气象台于 8 月 4 日下午对其编号，而 IBTrACS 中 JMA 的记录更早——这就是“机构记录”与“官方编号”在时间上的差别。',
      ],
      stats: (mm) => [
        { label: '主角', value: `${mm.season} 年 · 利奇马`, sub: 'IBTrACS SID ' + mm.sid },
        { label: '记录时段', value: `${toCST(mm.start).slice(0, 10)} — ${toCST(mm.end).slice(0, 10)}`, sub: '北京时间' },
        { label: '记录点', value: `${mm.n} 个`, sub: `其中原始时次 ${mm.origPoints} 个` },
      ],
      bounds: { minLon: 120, minLat: 8, maxLon: 144, maxLat: 28 },
    },
    {
      id: 'ch1',
      kicker: '第一章',
      title: '风暴初现',
      range: [6, tsIdx > 0 ? tsIdx + 2 : 24],
      autoPlay: true,
      mapMode: 'single',
      keyPoints: [
        {
          idx: firstCmaIdx,
          label: 'CMA 首次给出强度',
          text: `${fmt(m, t, firstCmaIdx)}，中心附近最大风速 ${ms(t.cma[firstCmaIdx])}（热带低压级）。`,
          color: '#6f93b8',
        },
        ...(tsIdx > 0
          ? [
              {
                idx: tsIdx,
                label: '达到热带风暴级',
                text: `${fmt(m, t, tsIdx)}，风速 ${ms(t.cma[tsIdx])}，这是它被“命名”的强度门槛。`,
                color: '#4fc0c9',
              },
            ]
          : []),
      ],
      paragraphs: [
        `最初两天，它移动得很慢：数据里的移速只有 ${toKmh(t.spd[firstCmaIdx])} 公里/小时左右，方向缓慢转向西北。强度从 ${ms(t.cma[firstCmaIdx])} 起步，几乎没有变化。`,
        `转折发生在 ${fmt(m, t, firstCmaIdx).slice(0, 10)}：CMA 开始持续给出强度估计，并在此后不到一天的时间里把风速从热带低压级推到热带风暴级。`,
        '右侧曲线上的每一个实心点都是机构的原始记录；空心小点是 IBTrACS 在 3 小时间隔上的插值，用于让轨迹连续，并不是观测值。',
      ],
      stats: (_mm, tt) => [
        { label: '首个 CMA 强度', value: ms(t.cma[firstCmaIdx]), sub: '2 分钟平均风速' },
        { label: '首条记录位置', value: `${t.lat[0].toFixed(1)}°N ${t.lon[0].toFixed(1)}°E`, sub: '菲律宾以东洋面' },
        { label: '当前移速', value: `${tt.spd[Math.max(0, tsIdx)] ?? '--'} kt`, sub: 'IBTrACS 由相邻位置差推算' },
      ],
      bounds: { minLon: 122, minLat: 8, maxLon: 142, maxLat: 26 },
    },
    {
      id: 'ch2',
      kicker: '第二章',
      title: '穿越海洋',
      range: [tsIdx > 0 ? tsIdx + 2 : 24, lf0],
      autoPlay: true,
      mapMode: 'single',
      keyPoints: [
        ...(tyIdx > 0 ? [{ idx: tyIdx, label: '加强为台风级', text: `${fmt(m, t, tyIdx)}，风速 ${ms(t.cma[tyIdx])}。`, color: '#f3a23e' }] : []),
        ...(supIdx > 0 ? [{ idx: supIdx, label: '加强为超强台风级', text: `${fmt(m, t, supIdx)}，风速 ${ms(t.cma[supIdx])}，中心气压 ${t.cmaPres[supIdx] ?? '缺测'} hPa。`, color: '#e8414f' }] : []),
        {
          idx: peakIdx,
          label: '强度峰值',
          text: `${fmt(m, t, peakIdx)}，${t.lat[peakIdx].toFixed(1)}°N ${t.lon[peakIdx].toFixed(1)}°E，CMA 风速 ${ms(t.cma[peakIdx])}，中心气压 ${t.cmaPres[peakIdx] ?? '缺测'} hPa；同一时次 JMA 的 10 分钟平均风速为 ${t.jma[peakIdx] !== null ? ms(t.jma[peakIdx]) : '无原始记录'}（10 分钟平均通常低于 2 分钟平均）。`,
          color: '#e8414f',
        },
        {
          idx: Math.max(0, lf0 - 1),
          label: '逼近海岸',
          text: `${fmt(m, t, Math.max(0, lf0 - 1))}，距最近陆地约 ${t.d2l[Math.max(0, lf0 - 1)] ?? '--'} km，风速 ${ms(t.cma[Math.max(0, lf0 - 1)])}。`,
          color: '#f2b35b',
        },
      ],
      paragraphs: [
        `进入东海以东海面后，它的强度快速上升：从台风级到超强台风级只用了不到两天，并在 ${fmt(m, t, peakIdx)} 前后达到峰值。`,
        `路径在这一章里也能看出变化：前半段朝西北移动，${fmt(m, t, Math.round((peakIdx + lf0) / 2)).slice(5, 10)} 之后逐渐转向偏北，向浙江沿海靠近。数据能告诉我们它何时转向、转向多大，但不能告诉我们为什么。`,
        '曲线上的气压虚线来自 CMA 中心气压，风速来自 CMA 2 分钟平均最大风速，二者属于同一机构、同一套最佳路径分析。',
      ],
      stats: (mm) => [
        { label: '峰值风速', value: ms(mm.maxCma !== null ? mm.maxCma : null), sub: `CMA ${mm.maxCma} kt` },
        { label: '最低中心气压', value: `${mm.minCmaPres ?? '--'} hPa`, sub: 'CMA' },
        { label: '轨迹长度', value: `≈ ${mm.lengthKm.toLocaleString()} km`, sub: '相邻记录点大圆距离之和' },
      ],
      bounds: { minLon: 116, minLat: 14, maxLon: 140, maxLat: 36 },
      atlas: { tab: 'vol', label: '在三维湿度场中查看利奇马', hint: '真实 ERA5 相对湿度体绘制 · M7' },
    },
    {
      id: 'ch3',
      kicker: '第三章',
      title: '靠近陆地',
      range: [lf0, lf1 + 3],
      autoPlay: true,
      mapMode: 'single',
      keyPoints: [
        {
          idx: lf0,
          label: 'IBTrACS 首次登陆标记',
          text: `${fmt(m, t, lf0)}，${t.lat[lf0].toFixed(1)}°N ${t.lon[lf0].toFixed(1)}°E，最近陆地距离为 0，风速 ${ms(t.cma[lf0])}。中央气象台公布的登陆时间为 8 月 10 日 01:45 前后，地点为浙江省温岭市城南镇沿海，登陆时 52 m/s、930 hPa。最佳路径记录与官方事件时间存在数小时的分辨率差异。`,
          color: '#f2b35b',
        },
        {
          idx: Math.min(last, lf0 + 2),
          label: '登陆后减弱',
          text: `登陆后强度快速下降：${fmt(m, t, lf0).slice(5)} 为 ${ms(t.cma[lf0])}，到 ${fmt(m, t, Math.max(lf0, lf1 - 1)).slice(5)} 已降至 ${ms(t.cma[Math.max(lf0, lf1 - 1)])}，此后以热带风暴级穿过江苏、进入黄海。`,
          color: '#f3a23e',
        },
        {
          idx: lf1,
          label: 'IBTrACS 再次登陆标记',
          text: `${fmt(m, t, lf1)}，${t.lat[lf1].toFixed(1)}°N ${t.lon[lf1].toFixed(1)}°E。官方公布：8 月 11 日 20:50 前后在山东省青岛市黄岛区沿海第二次登陆，登陆时 23 m/s、980 hPa（热带风暴级）。数据中相邻的 ${fmt(m, t, lf1Next).slice(11)} 时次，CMA 风速 ${ms(t.cma[lf1Next])}、气压 ${t.cmaPres[lf1Next] ?? '缺测'} hPa。`,
          color: '#f2b35b',
        },
      ],
      paragraphs: [
        '穿过浙江、江苏后，它从江苏沿海进入黄海，再在山东半岛南部第二次登陆。两段“位于陆地”的区段，在数据里表现为最近陆地距离为 0 的连续时次。',
        '这一章有两个时间要分清：曲线和地图上的时间是最佳路径记录的时次（北京时间，3 或 6 小时间隔）；文字里的“01:45”“20:50”是中央气象台公布的登陆时间。两者不完全对齐是正常的。',
      ],
      notes: ['登陆信息来源：中国气象局政府门户网站 / 中央气象台 2019-08-10、2019-08-11 通报（链接见“数据与方法”）。'],
      stats: (mm) => [
        { label: 'IBTrACS 陆地段数', value: `${mm.landfallEpisodes.length} 段`, sub: '最近陆地距离为 0 的连续时次' },
        { label: '位于陆地的时次', value: `${mm.landfalls} 个`, sub: '3 小时分辨率' },
        { label: '官方登陆', value: '2 次', sub: '浙江温岭 · 青岛黄岛' },
      ],
      bounds: { minLon: 114, minLat: 24, maxLon: 128, maxLat: 40 },
      atlas: { tab: 'text', label: '查阅官方登陆通报原文', hint: 'CMA / 中央气象台通报 · M8' },
    },
    {
      id: 'ch4',
      kicker: '第四章',
      title: '一场风暴的终点',
      range: [lf1 + 3, last],
      autoPlay: true,
      mapMode: 'single',
      keyPoints: [
        {
          idx: tdAt,
          label: '减弱为热带低压',
          text: `${fmt(m, t, tdAt)}，CMA 风速 ${ms(t.cma[tdAt])}。中央气象台的实时业务于 8 月 13 日 14 时对其停止编号。`,
          color: '#6f93b8',
        },
        {
          idx: cmaLastIdx,
          label: 'CMA 最后一次强度记录',
          text: `${fmt(m, t, cmaLastIdx)}，CMA 风速 ${ms(t.cma[cmaLastIdx])}、气压 ${t.cmaPres[cmaLastIdx] ?? '缺测'} hPa。这是 IBTrACS 事后分析里 CMA 给出的最后一个强度值，比实时停止编号晚了约一天。`,
          color: '#4fc0c9',
        },
        {
          idx: last,
          label: '最后一条记录',
          text: `${fmt(m, t, last)}，${t.lat[last].toFixed(1)}°N ${t.lon[last].toFixed(1)}°E，性质标记为 ${t.nat[last]}（温带气旋），中心气压 ${t.pres[last] ?? '缺测'} hPa。这是数据里的最后一条记录，不等于物理意义上的消散。`,
          color: '#9fb0c2',
        },
      ],
      paragraphs: [
        '第二次登陆之后，它在山东半岛和渤海湾一带缓慢移动、持续减弱。这里有两个“终点”要分清：中央气象台的实时业务在 8 月 13 日 14 时停止编号，但 IBTrACS 中的 CMA 事后分析（最佳路径）把热带低压阶段继续记录到 8 月 14 日 20 时；此后只有 JMA 以温带气旋性质记录位置和气压，直到最后一条记录。',
        '曲线末段的缺口正是这种来源差异造成的：CMA 停止给出强度后，风速曲线断开，而不是补零。JMA 的气压仍然连续，直到它判定风暴转为温带气旋。',
      ],
      stats: (mm) => [
        { label: '记录时长', value: formatHours(mm.hours), sub: `首末记录间隔，共 ${mm.hours} 小时` },
        { label: '记录点数', value: `${mm.n} 个`, sub: `原始 ${mm.origPoints} · 插值 ${mm.n - mm.origPoints}` },
        { label: 'CMA 风速缺测', value: `${mm.cmaMissing} 个时次`, sub: '主要位于编号前与停止编号后' },
      ],
      bounds: { minLon: 114, minLat: 30, maxLon: 128, maxLat: 42 },
      atlas: { tab: 'field', label: '查看真实 ERA5 环境场', hint: '调节风速阈值，比较两个时次的等值线与格点占比 · M6' },
    },
    {
      id: 'ch5',
      kicker: '第五章',
      title: '当一条轨迹汇入历史',
      range: [0, 1],
      autoPlay: true,
      mapMode: 'history',
      keyPoints: [],
      paragraphs: [
        '把镜头拉远。这里显示的是同一数据集里 1980–2024 年西北太平洋有主轨迹记录的全部风暴——1,318 条轨迹，96,547 个记录点。',
        '它们并不等于所有风暴：2025–2026 年的风暴在当前版本中仍为临时轨迹，未被纳入；1980 年以前的记录因观测能力与口径差异也未纳入。',
        '利奇马是其中一条。在这张图里，它并不特殊——每一个季节都有风暴沿着相似的海域生成、加强、转向或登陆。',
      ],
      notes: ['轨迹按各风暴最大强度着色（CMA 等级）。可随时切换到“自由探索”按年份、月份、强度筛选，或比较任意两条轨迹。'],
      stats: () => [],
      bounds: { minLon: 100, minLat: 0, maxLon: 180, maxLat: 62 },
      atlas: { tab: 'net', label: '在迁移网络中看历史路径', hint: '5° 网格迁移网络 · M5' },
    },
    {
      id: 'final',
      kicker: '终章',
      title: '另一场风暴',
      range: [0, 1],
      autoPlay: false,
      mapMode: 'compare',
      keyPoints: [],
      paragraphs: [
        '换一场风暴，路径与强度变化会有哪些不同？这里把利奇马与另一条真实轨迹并排比较：地图上是两条路径，曲线按“距首条有效记录的小时数”对齐，而不是按日历日期——两场风暴发生在不同年份，不会同时发生。',
        '如果切换为“各自发生时间”，横轴会变成各自的北京时间；如果某条轨迹没有可比较口径的强度数据，界面会显示“不可比较”，而不是把缺失当作零。',
      ],
      stats: () => [],
      bounds: { minLon: 105, minLat: 8, maxLon: 150, maxLat: 45 },
      atlas: { tab: 'pca', label: '在降维空间找相似风暴', hint: 'z-score PCA + 近邻 · M3' },
    },
  ]
}
