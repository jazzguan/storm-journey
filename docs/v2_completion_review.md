# V2 完成度复核（最终）

复核基线：现有 storm-journey（V1）已实际启动并重跑验证——数据 25/25、功能 43/43 通过（`evidence/v2_review/`）。本次升级所有改动均经真实浏览器/真实数据复测。

## 模块完成度

| 模块 | V2 状态 | 说明 |
|---|---|---|
| 信息架构 | ✅ | 新增「风暴图谱」工作台，M2–M9 八页共享 F/S/H/C/t，全局筛选+撤销/重置 |
| M1 轨迹地图 | ✅ 保留 | CoastMap + 故事章节 |
| M2 多变量 | ✅ | 平行坐标轴刷选 + Pearson 相关热图 + 散点联动（走查刷选 0→289） |
| M3 降维近邻 | ✅ | z-score PCA（Jacobi）+ 载荷 + 解释方差 + 近邻距离贡献 |
| M4 层次 | ✅ | squarified treemap + 展开树 + 面包屑；温带/缺测单列；NaN 守卫已修 |
| M5 网络 | ✅ | 5° 网格迁移网络 + 邻接矩阵 + 边→风暴联动（走查 289→1） |
| M6 二维场 | ✅ | 真实 ERA5 标量填色 + 探针 + 风矢量 + 时间/层/变量；感知色带 |
| M7 三维湿度 | ✅ | three.js 光线步进体绘制 + 传递函数 + MIP + 切片；减少动效按需渲染 |
| M8 文本 | ✅ | 26 篇官方语料关键词时间线 + 原文高亮 + 来源追溯 |
| M9 证据 | ✅ | 来源/审计发现/验证状态 + 视图状态导出 |
| 数据 D1 | ✅ 审计修正 | F1/F2/F3 已修正并重建数据，25/25、43/43 复跑通过 |
| 数据 D2 | ✅ 真实 ERA5 | 17 时次 0.25° 37 层，RH 推导+交叉验证 7/7 |
| 数据 D3 | ✅ | 26 篇可追溯官方通报 |
| 视觉打磨 | ✅ | inferno/cividis 感知色带（OKLCH 单调）；对比度达标；900px 无溢出；减少动效 |
| 故事集成 | ✅ | 第二/三/四/五/终章深链到 vol/text/field/net/pca，实测 0 错误 |
| 性能实测 | ✅ | 首屏 DCL 474ms；场单时次 32ms；体绘制 17fps（SwiftShader 下限） |
| 生产构建 | ✅ | tsc + vite build 成功 |

## 验证证据（详见 validation.md）

- D1：`evidence/d1_audit_v2/audit.json`（8 项）；`evidence/v2_d1fix/`（25/25、43/43）。
- D2：`evidence/d2_fields/fields_validation.json`（7/7）+ `evidence/d2_probe/`（可获得性）；可复现脚本 `scripts/d2/`。
- 任务走查：`evidence/v2_walkthrough/`（T1–T9 全过，0 错误）。
- 图谱：`evidence/v2_atlas/final_run.txt`（8 页、0 错误、0→9）。
- 视觉：`evidence/v2_visual/`（color_audit.json、visual_check.json、截图）。
- 性能：`evidence/v2_perf/perf.json`。
- 故事深链：`evidence/v2_storylink/`。

## 文档齐套（docs/）

methods.md、interaction_contract.md、ai_failure_cases.md、validation.md、visual_encoding.md、insights.md、user_study_protocol.md（已设计未执行）、team_contributions.md（待真实成员认领）、data_audit.md、spot_check.md、final_report.md。

## 仍需真实成员完成（非 AI 可代做）

- 用户研究：按 `user_study_protocol.md` 招募 5–8 位同学执行（当前未执行）。
- 团队贡献：真实成员认领职责并复核签字（`team_contributions.md`）。
- 色觉缺陷模拟人工核对、最终答辩与 ZIP 提交（提交地址由用户确认，不自动外发）。

## 已知限制

- 场数据为利奇马关键窗口区域子集（非全球全程）；时间轴仅 17 时次可用。
- 体绘制帧率为软件渲染下限，真实 GPU 更高；未虚报。
- 相似性结论需明确特征与距离版本；相关≠因果；再分析非实测。