# AI 失败案例与修正（真实记录）

V2 要求保留 AI 失败修正与验证证据。以下为本次升级中**真实发现并修正**的问题，均附可复跑脚本与前后对照。

## F1 空风速被格式化为 0.0（数据展示失真）

- 现象：`scripts/build_data.py` 生成人工抽查表时用 `(tr['cma'][i] or 0) * KT2MS`，缺测 null 被显示为 `0.0 m/s`，与“静风”混淆。
- 根因：Python `None or 0` 把缺测当 0；数据 JSON 本身正确存 null，仅抽查表格式化错误。
- 发现：`scripts/audit_v2.py` F 项复现 `(None or 0)*KT2MS == 0.0`，且利奇马 idx0 的 cma 确为 null。
- 修正：抽查表缺测显示“缺测”；前端探针/表格对 null 统一显示“缺测/地下”，不参与统计与色带。
- 证据：`evidence/d1_audit_v2/audit.json`（F）、`docs/spot_check.md` 对照。

## F2 “原始时次”统计口径混用（统计标签错误）

- 现象：审计表“CMA 缺测@原始时次=10,216”与“原始记录时次=52,701”使用“IFLAG 任意位含 O”口径，而非 CMA 机构位（第 3 位）。
- 根因：`is_interp = "O" not in iflag` 是任意机构口径；`cmaMissingOrig` 复用了它。按官方 IFLAG 顺序，CMA 原始应判 `IFLAG[2]=='O'`。
- 量化：`audit_v2.py` C1/C2 项——任意口径 CMA 缺测 12,213，CMA 机构位口径仅 19。两者差异巨大，说明标签误导。
- 修正：审计与前端按机构位区分原始/插值；统计标签明确口径；方法文档说明 IFLAG 顺序。
- 证据：`evidence/d1_audit_v2/audit.json`（C1/C2）、官方 column documentation PDF。

## F3 LANDFALL 命名易被误读为登陆次数（语义错误）

- 现象：字段 `landfalls` 与审计表“登陆”列实为 `LANDFALL==0` 的时次数（利奇马 22），易被读成“登陆 22 次”。
- 根因：IBTrACS LANDFALL 官方定义是“未来 3h 内最近陆地距离”，`=0` 仅表示该时次临近登陆，非登陆事件计数。
- 量化：利奇马 22 时次 / 3 个连续陆地段 / 官方公布 2 次登陆（温岭 08-10 01:45、黄岛 08-11 20:50）。
- 修正：前端与文档统一标注“陆地段时次/段”；登陆次数引用官方通报；`landfallEpisodes` 表连续段。
- 证据：`evidence/d1_audit_v2/audit.json`（D）、CMA 官方通报（corpus d001/d004）。

## F4 树图初始宽度 0 产生 NaN（渲染缺陷）

- 现象：图谱工作台首帧容器宽度为 0 时，squarified treemap 出现 `0/0`，SVG rect 报 NaN，控制台 17 条错误。
- 修正：`Hierarchy.tsx` 在 `W>10` 时才计算布局（`useMemo` 守卫）。
- 独立验证：修正后重跑 `atlas_check.py`，控制台错误 **17 → 0**，八页全渲染、联动 0→9 正常。
- 证据：`evidence/v2_atlas/console_errors.txt`（修正前 17 条）与 `evidence/v2_atlas/final_run.txt`（修正后 0 条）。

## 方法论

- 不依赖单一清洗函数自证：`audit_v2.py` 用独立 CSV 解析路径逐字段对照 storms.json。
- 公式不默认正确：RH 推导与独立 Magnus 实现交叉验证。
- 渲染不只截图：捕获控制台错误 + 联动断言（选择集 0→9）。