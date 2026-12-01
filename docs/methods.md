# 数据与方法（V2）

本文件说明 storm-journey V2 的全部数据来源、口径、算法与验证。所有结论可回溯到 `data/`、`scripts/`、`evidence/`。

## D1 台风最佳路径

- 来源：IBTrACS v04r01，NOAA NCEI，`ibtracs.WP.list.v04r01.csv`（西北太平洋 WP 分支）。
  - URL：https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/v04r01/access/csv/ibtracs.WP.list.v04r01.csv
  - DOI：10.25921/82ty-9e16。原始文件 SHA-256 记录于 `public/data/storms.json` 的 `source.sha256`，`scripts/audit_v2.py` 重算比对一致。
- 范围：`TRACK_TYPE=main`、`BASIN=WP`、`SEASON>=1980`。共 1318 场、约 13 万记录点（以 storms.json 为准）。
- 强度主口径：CMA 2 分钟平均风速 `CMA_WIND`（m/s，前端按 kt 存储，1 kt=0.514444 m/s）；等级 `CMA_CAT`（GB/T 28591-2012，0–6 与 9）。次口径：JMA 10 分钟平均 `TOKYO_WIND`、中心气压 `TOKYO_PRES`/`CMA_PRES`。
- 原始/插值判定：`IFLAG` 为 15 位机构标志，官方顺序 1-USA、2-Tokyo、3-CMA、4-HKO…（见 `data/raw/IBTrACS_v04r01_column_documentation.pdf`）。
  - `cmaOrig[i] = IFLAG[2]=='O'`，`jmaOrig[i] = IFLAG[1]=='O'`。`'P'`=位置插值、`'I'`=强度插值，均不算原始。
  - **审计修正（F2）**：旧统计 `cmaMissingOrig` 误用“任意机构含 O”口径；按 CMA 机构位口径，CMA 原始时次缺测仅 19 个（任意口径 12,213）。前端“插值点”标记与审计表已按机构位区分。
- LANDFALL 语义（**F3**）：官方定义为“到下一时次（通常 3h）内最近陆地距离”，`=0` 表示未来 3h 内有登陆，`>0` 表示无。因此 `LANDFALL==0` 的**时次数**≠登陆次数。利奇马：22 个时次、3 个连续陆地段、官方公布 2 次登陆（温岭、黄岛）。前端统一标注“陆地段时次/段”，登陆次数以官方通报为准。
- 空值（**F1**）：缺测一律存 `null`，前端显示“缺测”。旧人工抽查表用 `(cma or 0)*KT2MS` 把 null 显示为 0.0，已修正。
- 派生量：轨迹长度=相邻点大圆距离和；最大转向=相邻段方位角最大变化；移速中位数=`STORM_SPEED`；最大 24h 增强=同 CMA 原始口径、严格 24h 配对的最大风速差（配对不足记 null）。

## D2 三维气象格点场（真实 ERA5）

- 来源：ERA5（Copernicus Climate Change Service / ECMWF），经 Google 公开 ARCO Zarr 桶 `gs://gcp-public-data-arco-era5` 免账号 HTTPS 读取（`ar/1959-2022-full_37-1h-0p25deg-chunk-1.zarr-v2`）。
  - 许可：Generated using Copernicus Climate Change Service information；署名 ECMWF/C3S。
  - 可获得性核实：CDS API 需账号（未使用）；NCEI 旧 GFS 分析场目录已 404（探测记录 `evidence/d2_probe/`）；ARCO 公开桶可达，实测 0.25° chunk 约 100MB、12MB/s。
- 子集：利奇马关键窗口 2019-08-08 00Z — 08-12 00Z，6h 间隔共 17 时次；区域 lon 108–140、lat 10–48；0.25°、37 压力层。变量 q、T、u、v、geopotential + 地面 10m u/v、msl、surface_pressure。
- 轴：lat 降序（48→10）、lon 升序（108→140）、level 升序（1→1000 hPa）。前端体绘制重排为 1000hPa 在下、南在下。
- **相对湿度推导**：ARCO 不提供 relative_humidity，由 q、T、p 按 ECMWF IFS 饱和水汽压公式计算：
  - 水面 es_w=611.21·exp(17.502·(T−273.16)/(T−32.19))；冰面 es_i=611.15·exp(22.587·(T−273.16)/(T+0.7))。
  - 混合相 alpha=clip((T−250.16)/(273.16−250.16),0,1)²；es=alpha·es_w+(1−alpha)·es_i。
  - qs=eps·es/(p−(1−eps)·es)，eps=0.621981；RH=100·max(q,0)/qs。
  - 验证：q=qs→RH=100%（自洽）；与独立 Magnus 公式暖区（T≥253K）交叉，中位差 0.036%、p95 5.3%（冷区混合相差异更大，已说明）。见 `evidence/fields_validation.json`。
  - RH 可>100%（冰面过饱和，最高约 141%），保留真值；微小负值钳为 0。
- 地下层掩膜：p>surface_pressure 的格点置 NaN（透明）。位势高度=geopotential/9.80665（常数 g0 近似）。
- 前端格式：每时次一个 float16 二进制（`public/data/web_fields/era5_*.bin`）+ manifest.json（轴、偏移、单位、来源、许可）。全量 17 时次约 54MB，按需加载；demo 标记 5 个关键时次。
- 探针回查：web 二进制值与原始 npz 在 float16 容差内一致（850hPa/29N/124E：74.00 vs 73.97）。

## D3 文本语料

- 来源：中国气象局/中央气象台/中国天气网官方公开通报，26 篇有效（另排除 1 篇导航页）。每篇记录 docId、URL、发布日期、来源、正文 SHA-256、事件标签。见 `public/data/corpus/corpus.json`。
- **发布日期≠事件时间**：页面多为“仅日期”精度，不伪造小时；事件时间来自正文并单独标注（eventNote）。
- 处理：jieba 分词（自定义台风词典）+ 人为制定停用词与分析词典；原始词频、每千词频率、TF-IDF=(tf)·log((N+1)/(df+1))·1000；关键词时间线按发布日期聚合。词典与停用词版本化（`scripts/process_corpus.py`）。
-  caveat：词频只反映文本出现了什么，**不能推断实际受灾程度或社会情绪**。

## 算法

- 特征表（M2）：8 维（时长、长度、峰值风速、最低气压、移速中位数、原始覆盖率、最大24h增强、最大转向），定义见 `src/data/features.ts`。
- 相关（M2）：Pearson，成对完整样本，返回 r 与 n。相关≠因果。
- PCA（M3）：z-score 标准化 → 完整样本子集（排除缺测，报告 n 与排除数）→ 协方差矩阵 Jacobi 特征分解（固定迭代，可复现）→ PC1/PC2 得分、解释方差、载荷。近邻=标准化空间欧氏距离，逐维平方距离贡献分解。
- 层次（M4）：数据集→年代→年份→强度类别→风暴；squarified treemap，面积=风暴数，逐层计数可加。温带(9)与缺测单列，不排在超强台风之上。
- 网络（M5）：5°（可选 2.5/10°）网格，连续同格折叠为驻留；相邻格跳转成有向边，边权=不同风暴数（非时次数）；时间间隔>6h 不连边；自环排除。地理锚定网络+邻接矩阵联动，点击边→贡献风暴集合。
- 二维场（M6）：真实 ERA5 标量填色（顺序感知色带）+ 探针 + 风矢量箭头；时间/气压层/变量切换；缺测与地下层透明。
- 体绘制（M7）：three.js 光线步进，3D 纹理采样 RH，传递函数（颜色+不透明度随 RH）、步长、阈值窗、MIP、水平切片；垂直轴按气压。合成测试体（常量/线性梯度/高斯球，`test_volumes.bin`）仅用于算法验证，非真实数据。
- 文本（M8）：关键词时间线（发布日期）+ 原文高亮 + 来源追溯。

## 验证入口

- `scripts/audit_v2.py`：D1 独立审计（哈希、逐字段对照、IFLAG 口径、LANDFALL、maxCat9、空值格式、24h 配对）。
- `scripts/validate_fields.py`：RH 公式/Magnus 交叉/轴方向/探针/掩膜/范围/合成体。
- `scripts/atlas_check.py`：M2–M9 浏览器实测截图 + 控制台错误 + 联动。
- `scripts/validate_data.py`、`scripts/functional_test.py`：V1 数据 25 项、功能 43 项（复核期重跑通过）。