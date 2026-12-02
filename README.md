# 风暴之迹 · Tracing the Storm

> 叙事驱动的台风多尺度可视分析系统 —— 跟随 2019 年台风「利奇马」，读懂 1980–2024 年西北太平洋 1,318 场风暴。

基于 **React 19 + TypeScript + Vite + Three.js** 的前端可视化项目，数据来自 **IBTrACS v04r01**（NOAA NCEI 最佳路径）、**ERA5 再分析**（Copernicus / Google ARCO 公开 Zarr）、**中央气象台等官方通报文本**与 **Natural Earth 海岸线**。

![首页](docs/shots/desktop_01_home.png)

## 快速开始

课堂演示可从「风暴图谱 → 二维场」开始，固定参照时次，比较不同风速阈值的等值线与有效格点占比。随后在「迁移网络」切换矩阵排序，回查同一条边的风暴名单。操作顺序、课程讲义页码、核验数据与截图见[课堂展示指南](docs/课堂展示指南.md)。

环境要求：**Node.js ≥ 20.19**（推荐 22 LTS）、npm。

```bash
git clone https://github.com/jazzguan/storm-journey.git
cd storm-journey
npm install
npm run dev
```

浏览器打开 http://127.0.0.1:5173/ 即可。

> 数据已随仓库提供（`public/data/`，约 61 MB），**clone 后无需任何数据准备步骤**。
>
> ⚠️ 不要直接双击 `index.html` 或 `dist/index.html`：页面用 `fetch` 读取 JSON/二进制，`file://` 协议会被浏览器拦截。预览生产构建请用 `npm run preview`。

## 功能一览

| 模块 | 说明 |
| --- | --- |
| **首页** | 1,318 条历史轨迹铺底，主角「利奇马」高亮；一键进入故事 / 探索 / 图谱 |
| **故事模式（7 章）** | 序章 → 风暴初现 → 穿越海洋 → 靠近陆地 → 一场风暴的终点 → 终章，约 4–6 分钟；支持暂停、跳过、← → 切章，每章深链到对应分析模块 |
| **自由探索** | 名称/年份/SID 搜索、年份与月份、强度等级、陆地段筛选；单场详情、轨迹表、强度-气压双轴曲线；**播放**（倍速）、**定位**、**双风暴对比** |
| **风暴图谱（M2–M9）** | 多变量平行坐标、PCA 降维近邻、层次树图、迁移网络、二维气象场、三维湿度体、文本档案、证据链 |
| **数据与方法** | 数据口径、缺测说明、机构位解释、来源与限制（`Ctrl/⌘ + D` 随时打开） |

图谱八个页签与故事章节、探索选中状态共享同一份「选中风暴」状态，跨模块联动高亮。

### 课堂演示：两个可以现场操作的实验

**二维场阈值实验**：拖动风速阈值，等值线随 Marching Squares 重算，同时给出达标格点数与占比；把 08/08 固定为参照后切到 08/10，两个时次按同一阈值一起重算并显示相差多少个百分点；点击地图可放大到一个真实网格，看四角采样值和等值线从哪两条边穿过。

![850 hPa 风速场与同阈值参照](docs/shots/field_threshold_comparison.png)

**迁移网络矩阵重排**：邻接矩阵支持「经过场数」与「从西到东」两种排序，切换后同一条有向边（如 132.5°E 12.5°N → 127.5°E 12.5°N，191 场）仍与地图箭头、风暴名单对应；矩阵标签按实际网格大小取中心坐标（2.5°/5°/10° 均可）。

![重排后的邻接矩阵](docs/shots/network_matrix_order.png)

完整五分钟讲稿、讲义页码与可复算数字见 [课堂展示指南](docs/课堂展示指南.md)。

## 数据说明

| 数据 | 内容 | 规模 / 范围 |
| --- | --- | --- |
| **D1 最佳路径** | IBTrACS v04r01，西北太平洋 main 轨迹 | 1980–2024，1,318 场，96,547 个记录点，SID 唯一标识 |
| **D2 气象格点场** | ERA5 再分析（ARCO Zarr，免账号），利奇马窗口 | 2019-08-08—12，17 时次，0.25°，37 层，lon 108–140 / lat 10–48 |
| **D3 文本语料** | 中央气象台 / 中国天气网等官方通报 | 26 篇，含 docId、URL、发布日期与正文哈希 |
| **D4 地理参照** | Natural Earth 50m 海岸线 | Web Mercator 投影 |

口径要点（详见 [`docs/methods.md`](docs/methods.md)、[`docs/data_audit.md`](docs/data_audit.md)）：

- 强度按 **IFLAG 机构位**解析，缺测保留为 `null`，不填零；kt → m/s 用 `0.514444`。
- 「陆地段时次」≠「登陆次数」：利奇马 IBTrACS 陆地段 3 段 22 时次，官方登陆 2 次。
- ERA5 为**再分析**（模式重建），不是实拍；相对湿度由 IFS 饱和公式推导并与 Magnus 公式交叉验证。
- 轨迹是风暴中心记录点，不代表风圈或影响范围。

## 目录结构

```
storm-journey/
├─ src/
│  ├─ features/
│  │  ├─ story/       故事模式与章节脚本
│  │  ├─ explore/     自由探索、筛选、对比、轨迹表
│  │  ├─ atlas/       图谱八页（M2–M9）
│  │  ├─ map/         通用 Canvas 地图（轨迹/海岸线/标记/交互）
│  │  ├─ field2d/     二维气象场
│  │  ├─ volume/      Three.js 三维湿度体
│  │  ├─ text/        文本档案
│  │  └─ evidence/    证据链
│  ├─ data/           数据加载、类型、筛选、格式化
│  ├─ app/store.tsx   跨模块共享状态
│  └─ styles/         全局与图谱样式
├─ public/data/       前端直接加载的数据（已构建，勿删）
│  ├─ storms.json     轨迹与元数据（约 7 MB）
│  ├─ web_fields/     ERA5 场二进制 + manifest
│  ├─ corpus/         26 篇文本语料
│  └─ ne_50m_land.geojson
├─ scripts/           数据构建与验证脚本（Python）
├─ docs/              报告、方法、验证、证据与截图
└─ evidence/          各轮验证的原始输出与截图
```

## 常用命令

```bash
npm run dev        # 开发服务器 http://127.0.0.1:5173
npm run build      # 类型检查 + 生产构建 → dist/
npm run preview    # 预览生产构建 http://127.0.0.1:4173
npm run typecheck  # 仅类型检查
```

Windows 离线展示：先 `npm run build`，再双击 `启动展示.cmd`。它用 Python 内置服务器托管 `dist/` 并自动打开浏览器（仓库不含 `dist/`，需本地构建一次）。

重建轨迹数据（**可选**，需要原始 CSV，未随仓库提供）：

```bash
# 从 NOAA NCEI 下载 IBTrACS v04r01 西北太平洋 CSV，放到 data/raw/
python scripts/build_data.py --raw data/raw/ibtracs.WP.list.v04r01.csv --out public/data
```

## 验证与复现

需要 Python 3.10+、本机已安装 Chrome：

```bash
pip install playwright numpy
# 先启动 npm run dev
python scripts/validate_data.py        # 数据一致性 25 项
python scripts/functional_test.py      # 端到端功能 43 项
python scripts/atlas_check.py          # 图谱八页渲染与联动
python scripts/task_walkthrough.py     # T1–T9 任务走查
python scripts/explore_play_check.py   # 探索播放推进
python scripts/explore_locate_check.py # 定位（播放后/播放中）
python scripts/color_audit.py          # 色带单调性与对比度
python scripts/visual_check.py         # 响应式与减少动效
python scripts/perf_check.py           # 首屏与体渲染性能
python scripts/check_course_demo.py    # 课堂演示数字独立复算（纯 Python，不需浏览器）
python scripts/check_field_network.py  # 二维场阈值实验 + 迁移矩阵重排（24 项）
```

当前基线：功能测试 **43/43**、数据校验 **25/25**、图谱 **0 控制台错误**、T1–T9 **全通过**、二维场/迁移网络专项 **24/24**、生产构建成功。

## 文档

| 文档 | 内容 |
| --- | --- |
| [final_report.md](docs/final_report.md) | 最终报告（Problem → Data → Task → Design → AI → Validation → Insight） |
| [课堂展示指南.md](docs/课堂展示指南.md) | 五分钟课堂演示脚本、课程讲义页码、可复算数字 |
| [methods.md](docs/methods.md) | 数据来源、口径、算法与设计权衡 |
| [validation.md](docs/validation.md) | 全部验证项与证据路径 |
| [data_audit.md](docs/data_audit.md) | D1 轨迹审计（8 项）与口径修正 |
| [visual_encoding.md](docs/visual_encoding.md) | 视觉编码与感知校验 |
| [interaction_contract.md](docs/interaction_contract.md) | 交互契约与共享状态 |
| [insights.md](docs/insights.md) | 4 条由数据支持的发现 |
| [ai_failure_cases.md](docs/ai_failure_cases.md) | AI 协作中的真实失败与修正（F1–F4） |
| [user_study_protocol.md](docs/user_study_protocol.md) | 用户研究方案（已设计，未执行） |
| [team_contributions.md](docs/team_contributions.md) | 团队分工 |

## 已知限制

- 气象场为利奇马关键窗口的区域子集（17 时次），不是全球全时段。
- 体渲染帧率为无头软件渲染下限，真实 GPU 会更高。
- 相似性是「已定义特征 + 指定算法」下的相似，不代表物理等同。
- 再分析数据非实测；时间对应不证明因果。
- 样本为 1980–2024 西北太平洋 main 轨迹，不是「所有台风」。

## 数据来源与致谢

- IBTrACS v04r01 — NOAA National Centers for Environmental Information
- ERA5 — Copernicus Climate Change Service / ECMWF，经 Google Public ARCO Zarr 获取
- Natural Earth 50m 海岸线
- 文本语料来自中央气象台、中国天气网等官方公开通报，仅用于课程研究

本项目为课程作业，非预报系统，不提供实时避险建议。
