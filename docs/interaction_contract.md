# 交互契约（共享状态）

所有分析模块（M2–M9）经 `src/app/store.tsx` 的单一状态联动，避免各画各的。

## 状态字段

| 记号 | 字段 | 含义 |
|---|---|---|
| F | `F: FilterState` | 全局筛选：y0/y1 年份、months 月份、q 名称/编号、minCat 最低强度、landfallOnly 仅陆地段 |
| S | `S: string[]` | 选择集（SID）。空=未刷选，此时高亮回退到筛选集 F |
| H | `H: string` | 主角风暴（默认利奇马） |
| C | `C: string` | 对照风暴 |
| hover | `hover` | 瞬态悬停（不入历史） |
| t | `t: number\|null` | 事件时间（相对主角起点小时） |
| field | `field` | 场参数：variable/level/timestep/vectors |
| past | `past` | 撤销栈（F+S 快照，最多 20） |

## 动作

- `filter`：改 F（入栈）。
- `select`：set/add/toggle 选择集 S（入栈）。平行坐标刷选、网络边点击、树图风暴点击均派发此动作。
- `clearSelection`：清空 S。
- `focus` / `compare`：改 H/C。
- `hover`：瞬态。
- `time` / `field`：改 t / 场参数。
- `undo`：弹出栈顶恢复 F+S。
- `resetFilters`：F 回默认。
- `resetAll`：F+S+H+t 全重置。

## 联动规则

1. 高亮集合 = S 非空 ? S : F 筛选集（`useActiveSids`）。
2. 任一模块刷选/点选 → 其它模块同步高亮（平行坐标、散点、PCA、树图、网络、地图）。
3. 筛选 F 变化 → 所有模块的样本范围同步收缩。
4. 场时间 timestep 由 M6/M7 共享；M7 体与 M6 切片同一时次。
5. 撤销/重置全局生效。

## 筛选语义（与自由探索一致，`src/data/filters.ts`）

- 年份闭区间；月份按起报月；q 匹配中/英文名、编号、SID。
- minCat>0 时排除缺测与温带(9)。
- landfallOnly 按 `landfallEpisodes.length>0`（IBTrACS 陆地段，非官方登陆次数）。