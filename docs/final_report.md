# 风暴之迹 V2 · 最终报告（证据链）

> 叙事驱动的台风多尺度可视分析系统。本报告按 Problem → Data → Task → Design → AI → Validation → Insight 组织，所有结论指向可复现脚本与证据。

## 1. 问题（Problem）

核心问题：在统一数据口径与明确样本范围内，利奇马的路径和强度演变与哪些历史风暴相似或不同？这些差异如何分别在轨迹记录、再分析气象场与公开文字资料中得到描述和核验？

边界：不是预报系统，不提供实时避险建议。轨迹、再分析场、文本是不同性质证据，时间对应不证明因果。“相似”是已定义特征与算法下的相似。

## 2. 数据（Data）

四类真实数据，来源契约见 `methods.md` 与 `data_audit.md`：

- **D1 最佳路径**：IBTrACS v04r01，1980–2024 西北太平洋 main 轨迹，1,318 场、96,547 点。SID 唯一身份；机构强度按 IFLAG 机构位解析；null 保留不填零；kt→m/s 用 0.514444；LANDFALL 按官方定义。
- **D2 气象格点场**：真实 ERA5（Google 公开 ARCO Zarr，免账号），利奇马窗口 2019-08-08—12、17 时次、0.25°、37 层、区域 lon108–140/lat10–48。q/T/u/v/位势+地面气压；RH 由 IFS 饱和公式推导并与 Magnus 交叉验证；地下层掩膜。可获得性核实：CDS 需账号、NCEI 旧 GFS 目录 404（`evidence/d2_probe/`）。
- **D3 文本语料**：26 篇 CMA/中央气象台/中国天气网官方通报，含 docId/URL/发布日期/正文哈希；发布日期与事件时间分开；jieba 分词+人为词典+TF-IDF。
- **D4 地理参照**：Natural Earth 50m 海岸线，Web Mercator。

## 3. 任务（Task）

T1–T9 见 `validation.md` 走查表，全部真实浏览器执行通过。九模块 M1–M9 各有明确用途，共享状态 F/S/H/C/t（`interaction_contract.md`）。

## 4. 设计（Design）

方向 C：叙事 + 共享分析工作台（备选 A 地图仪表盘、B 全滚动叙事的权衡见 `methods.md`）。故事每章深链到对应分析模块，状态连续。视觉编码与感知验证见 `visual_encoding.md`：类别离散色相、连续色带感知均匀（inferno/cividis/RH）、OKLCH 亮度单调、正文对比度达标。

## 5. AI 协作与失败修正（AI）

真实失败案例 F1–F4（`ai_failure_cases.md`）：

- F1 空风速格式化为 0.0 → 缺测。
- F2 原始时次口径混用（任意机构 vs 机构位，12,213 vs 19）→ 按机构位。
- F3 LANDFALL 时次误读为登陆次数（22 时次/3 段 vs 官方 2 次）→ 陆地段语义。
- F4 树图首帧宽度 0 产生 NaN（17 条控制台错误）→ 守卫，复测 0 错误。

方法论：独立 CSV 路径对照（不依赖同一清洗函数自证）；公式交叉验证；渲染捕获控制台错误+联动断言。

## 6. 验证（Validation）

见 `validation.md`：D1 审计 8 项 + 25/25 + 43/43；D2 场 7/7；T1–T9 走查 0 错误；图谱 8 页 0 错误联动 0→9；色彩对比度/单调性；响应式/减少动效；性能实测；生产构建成功。用户研究**已设计未执行**（`user_study_protocol.md`）。

## 7. 发现（Insight）

4 条经真实数据支持的发现（`insights.md`）：陆地段时次≠登陆次数；机构位口径显著改变缺测叙事；ERA5 湿度体可见垂直层次但非云水/外形；样本范围与温带处理决定“最强”判断。待验证假设（相似性）未写成结论。

## 8. 运行与交付

```bash
npm install
python scripts/build_data.py        # 重建轨迹数据（需 data/raw CSV）
npm run dev                          # http://127.0.0.1:5173
npm run build                        # 生产构建
python scripts/validate_data.py      # 25 项
python scripts/functional_test.py    # 43 项
python scripts/atlas_check.py        # 图谱八页实测
python scripts/task_walkthrough.py   # T1–T9 走查
```

场/体/文本数据已在 `public/data/web_fields/` 与 `public/data/corpus/`；D2 可复现脚本在 `scripts/d2/`。

## 9. 仍需真实成员完成

用户研究执行、团队贡献认领与复核签字、色觉缺陷模拟人工核对、答辩与 ZIP 提交（提交地址由用户确认，不自动外发；截止 2027-01-07）。

## 10. 已知限制

场为关键窗口区域子集（17 时次）；体绘制帧率为软件渲染下限；相似性需明确特征版本；相关≠因果；再分析非实测；样本非“所有台风”。