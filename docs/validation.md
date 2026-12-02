# 验证与证据（V2）

本文件汇总本次升级的**实际**验证。所有结果均由可复现脚本在真实浏览器/真实数据上运行得到，日志与截图存于 `evidence/`。旧日志不作为本次通过依据。

## 1. 数据映射检查（D1，独立路径）

`scripts/audit_v2.py` 不依赖 `build_data.py` 的清洗函数，直接解析原始 CSV 与 `storms.json` 逐字段对照。8 项检查见 `evidence/d1_audit_v2/audit.json`。据此定位并修正三处真实缺陷（见 `ai_failure_cases.md` F1/F2/F3）：

- F1 抽查表空风速被格式化为 0.0 → 改为“缺测”。
- F2 “原始时次”误用任意机构含 O 口径 → 改按机构位（CMA=IFLAG[2]，JMA=IFLAG[1]）。修正后 CMA 机构位原始缺测=19（任意口径为 12,213）。
- F3 LANDFALL==0 时次数被误读为登陆次数 → 统一标注“陆地段时次/段”，登陆次数引用官方通报（利奇马 2 次）。

修正后重建数据并重跑：

| 检查 | 结果 | 证据 |
|---|---|---|
| 数据校验 `validate_data.py` | 25/25 | `evidence/v2_d1fix/validate_data.txt` |
| 功能测试 `functional_test.py` | 43/43 | `evidence/v2_d1fix/functional_test.txt` |

## 2. 气象场算法交叉验证（D2）

`scripts/d2/validate_fields.py`，7/7 通过，`evidence/d2_fields/fields_validation.json`：

1. RH 公式自洽：q=qs → 100%。
2. IFS 饱和公式 vs 独立 Magnus：暖区 RH 差异中位数 0.036%（p95 5.306%，max 19.10%，n=407,602）。
3. 坐标轴方向：lat 48→10 降序、lon 108→140 升序、level 1→1000 升序。
4. 探针回查 850hPa(29N,124E)：web=74.000 vs src=73.969（float16 舍入内）。
5. 地下层掩膜：p>sp 置 NaN，NaN 24,140/730,269。
6. 变量范围：RHmax 141.5%（冰面过饱和，保留）、windmax 56.5 m/s、T∈[187,306]K。
7. M7 合成测试体（常量/梯度/球）独立生成，用于轴向/前后/透明度核对。

可获得性核实见 `evidence/d2_probe/`：CDS 需账号（未用）；NCEI 旧 GFS 分析场目录 404；最终用免账号公开 ARCO ERA5 Zarr（实测 chunk≈100MB、12MB/s）。

## 3. 跨模块任务走查（T1–T9，真实浏览器）

`scripts/task_walkthrough.py`，全部通过，0 控制台错误，`evidence/v2_walkthrough/`（截图+`walkthrough.json`）：

| 任务 | 操作 | 实际结果 |
|---|---|---|
| T1 移动变化 | 故事第二章节点 | 加强为台风级/超强台风级/强度峰值/逼近海岸 |
| T2 筛选比较 | 平行坐标刷选 | 选中 0 → 289 |
| T3 相似解释 | PCA 投影+近邻 | 解释方差/载荷/距离贡献（截图） |
| T4 网络回溯 | 邻接矩阵选边 | 选中 289 → 1（跨模块联动） |
| T5 场读值 | 二维场探针 | 真实格点值+单位/层次/时间（截图） |
| T6 关键词回查 | 文本时间线 | 16 条带来源/日期文档 |
| T7 层次组织 | 树图下钻 | 面包屑+计数（截图） |
| T8 三维结构 | 体绘制 | canvas 渲染成功 |
| T9 证据可信 | 证据工作台 | 来源/审计/验证条目 |

图谱八页渲染与联动另见 `evidence/v2_atlas/final_run.txt`（8 页全渲染、0 错误、选中 0→9）。故事深链见 `evidence/v2_storylink/`（第二章→M7 三维湿度，0 错误）。

## 4. 视觉与感知验证

`scripts/color_audit.py`（`evidence/v2_visual/color_audit.json`）：

- 正文对比度（vs 背景 #04080f）：text-1 17.58、text-2 10.59、text-3 6.29，均 ≥ WCAG AA 4.5。
- 连续色带 OKLCH 亮度单调性：WIND（inferno）、RH、T（cividis）均单调递增。修正前 WIND/T 为光谱色带、亮度非单调（高值反而更暗），已替换为感知均匀色带。

`scripts/visual_check.py`（`evidence/v2_visual/visual_check.json`）：桌面 0 错误；900px 窄屏无横向溢出；减少动效下体绘制按需渲染正常（canvas=1，0 错误）。

## 5. 性能实测（真实硬件，headless SwiftShader）

`scripts/perf_check.py`（`evidence/v2_perf/perf.json`）：

- 首屏 DOMContentLoaded 474ms、load 477ms。
- storms.json 7.36MB：75–163ms；海岸线 1.6MB：13–15ms。
- 场按需加载：manifest 7KB/6ms；单时次 era5 bin 3.1MB/32ms。
- 体绘制帧率 17fps（SwiftShader 软件渲染下限，真实 GPU 更高；未虚报）。

## 6. 构建

`npm run build`（tsc --noEmit + vite build）成功；产物 index.js 911.93KB（gzip 257.06KB，含 three.js）。

## 7. 用户实验状态

**已设计、未执行**。见 `user_study_protocol.md`。无真实参与者，不声称满意度或泛化结论；以本文件的数据/算法验证与任务走查满足“至少一种实质验证”的硬要求。

## 8. 课堂演示扩展（多人协作合并，2026-12-02）

队友以压缩包提交分支 `classroom-demo-20261202`（提交 `6d04be0`），已快进合并入 `main`，保留原作者提交记录。新增：二维场阈值实验（等值线 + 达标占比 + 固定参照比较 + 单元四角放大）、迁移矩阵两种排序与网格中心坐标修正、`docs/课堂展示指南.md` 与 Windows 离线启动脚本。

**数字独立复算**（`scripts/check_course_demo.py`，直接读发布用 float16 二进制与 `storms.json`，不经前端）：

| 时次 / 层级 | 阈值 | 达标格点 | 占比 |
|---|---|---:|---:|
| 2019-08-08 00 UTC / 850 hPa | ≥ 20 m/s | 2,796 / 19,737 | 14.17% |
| 2019-08-08 00 UTC / 850 hPa | ≥ 30 m/s | 71 / 19,737 | 0.36% |
| 2019-08-10 00 UTC / 850 hPa | ≥ 20 m/s | 2,086 / 19,737 | 10.57% |
| 2019-08-10 00 UTC / 850 hPa | ≥ 30 m/s | 193 / 19,737 | 0.98% |

5° 网格边 132.5°E 12.5°N → 127.5°E 12.5°N：191 场不同风暴（同一条边正向 191、反向 6，方向未被合并）。

**界面专项**（`scripts/check_field_network.py`，24/24，0 控制台错误，`evidence/v2_merge/`）：

- 阈值 20→30 m/s 等值线路径重绘（15,288→1,064 字符），占比同步 14.17%→0.36%。
- 08/08 固定为参照后切到 08/10：参照按同一阈值重算为 0.36%，当前 0.98%，相差 +0.62 个百分点。
- 点击地图出现四角采样值与跨边交点（Marching Squares 现场例）。
- 矩阵标签：5° 为 `.5` 中心、2.5° 出现 `.25/.75`、10° 为整十（旧版固定乘 5 的坐标错误已修正）。
- 重排「经过场数 → 从西到东」后，同一条边仍为 191 场且保持高亮，地图箭头与名单未错位。

**回归**：`functional_test.py` 43/43、`atlas_check.py` 0 错误、T1–T9 全通过、`tsc` 与 `npm run build` 成功；生产构建（`npm run preview`）下二维场读数与矩阵标签一致。