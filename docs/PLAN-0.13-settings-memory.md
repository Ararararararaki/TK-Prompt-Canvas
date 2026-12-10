# 0.13 计划：方案继承 + 设置记忆 + 主图队列可管

> 来源：用户 2026-12-10 提出的四个痛点（截图见会话）。
> 目标版本 0.13.0。本文件是实施前的计划，完成后结论写入 `docs/VERIFICATION.md`。

## 0. 用户原话与痛点编号

1. **粘贴新图不保留原有设置** — 「直接粘贴进入的图片不会保留原来的换人物等所有设置」。
2. **扩写 Skill 默认恒为 layout，无记忆** — 「每次我都要进行切换，没有设置记忆」。
3. **顶部主图队列（胶片条）不可删除、范围不可调、可视性操作性不足**。
4. **附加参考 + 额外修改同样丢失** — 「附加参考也一样会丢失，所以也是要持久化」。

## 1. 已定位的根因（实测证据）

| 现象 | 根因 | 位置 |
|---|---|---|
| 1 + 4 | 粘图/上台走 `ensurePuzzleImageBoard()`，只创建一个裸 `transform` 组（label「方案 A · 换人物」+ role + anchorId），**不复制**角色、replaceTarget、参考图边、`instruction`（额外修改）、`promptOptions` | `src/core/graph-puzzle.ts:341`；调用点 `GraphCanvas.tsx:1058`、`GraphPuzzleStage.tsx:393/522`、`AssetBrowser.tsx:996` |
| 2 | 项目 `graphPromptDefaults` 被存成 `{"skill":"layout","layoutSize":{"width":1840,"height":1232}}`（实测取自 `recovery.tkcanvas`，出现 21 次），而无 `promptOptions` 的节点一律回落项目默认 → 新组/新节点都是 layout；改单节点不写回默认，所以下张图又变回 layout | `GraphCanvas.tsx:516`、`QuickImagePrompt.tsx:194`、`shared/prompt-graph.ts:503`、`electron/ai.ts:407` |
| 3 | 胶片条 `.puzzle-filmstrip` 只有「切换/拖放/新增」三种行为，没有删除、没有折叠、没有显示范围/密度控制 | `GraphPuzzleStage.tsx:1162-1225`、`graph-puzzle.css:54` |

## 2. 设计原则

- **一条根**：新主图/新方案组从「当前正在用的方案」继承，而不是从零开始；UI 偏好落到 localStorage 记忆。
- **透明可撤销**：继承来的内容是可编辑的真实节点/边，一次 `command` 原子入栈（Ctrl+Z 一步回退）；删除主图同样可撤销。
- **可有可见开关**：继承默认开，可在队列条上一键关掉（想要干净新图时）。
- **不改既有语义**：节点显式 `promptOptions` 仍然优先；只有「跟随默认」的节点改设置时才把新值写回项目默认（避免污染显式配置）。

## 3. 实施项

### A. 新主图继承当前方案（痛点 1 + 4）
- `graph-puzzle.ts` 抽出 `buildGroupClone(graph, sourceGroupId, targetImageNodeId, at, labelSuffix)`（从现有 `clonePuzzleGroupToImage` 提炼，两者共用）。
- `ensurePuzzleImageBoard(asset, role, forceLibrary, inheritGroupId?)`：
  - `inheritGroupId === null` → 明确不继承；
  - 省略 → 读 `usePuzzleStagePrefs().inheritNewBoard`，按「舞台当前组 → 最新主图首组」解析来源；
  - 继承时在**同一次** `promptGraph` 提交里建 参考图节点 + 克隆组 + 参考图边。
- 继承内容：角色/替身目标（replaceTarget）、参考图与用途（clothes/expression/light/background/composition/free）、`instruction`（额外修改）、`promptOptions`（扩写 Skill / 模型 / WD14 / Layout 尺寸）。

### B. 扩写 Skill 设置记忆（痛点 2）
- 新增 `src/core/graph-prompt-prefs.ts`：localStorage `tk-graph-prompt-prefs-v1`，存 `{ skill }`（上次选择的扩写 Skill），带字段校验。
- `GraphPromptSettings` 选择 Skill 时立即 `rememberGraphSkill()`（跨项目、跨重启）。
- 节点详情/快捷底栏 `onChange`：若该节点此前**跟随项目默认**（`promptOptions` 为空），同时把新设置写回 `workspace.graphPromptDefaults` —— 这就是「记忆」，下次新建的方案组/节点直接用；若节点已有显式配置则只改该节点。
- 兜底：项目没有默认值时用记忆值（新项目也能延续上次选择）。

### C. 主图队列可删 + 可调范围（痛点 3）
- 新增 `src/core/puzzle-stage-prefs.ts`：`tk-puzzle-stage-prefs-v1`，存 `{ inheritNewBoard, filmstripCollapsed, filmstripRange, filmstripDensity }`。
- 每张主图加「×」删除（`removePuzzleBoard()`：删参考图节点 + 其全部方案组 + 关联边，并级联清理仅被这些组使用的辅助提取链/角色节点；多组共用的节点保留），单步可撤销，落后单行提示。
- 队列条加三个紧凑控件：折叠/展开、显示范围（全部 / 最近 6 / 12 / 24，当前主图始终常显）、密度（紧凑缩略图 / 标准）。全部持久化。

### D. 其他
- 舞台把 `activeBoardId` / `activeGroupId` 发布到 `usePuzzleBus`，供粘贴链路读取「当前方案」。
- 新增单测覆盖：继承字段完整性、`inheritGroupId:null` 不继承、`removePuzzleBoard` 不误删共享节点、撤销一步还原。
- 更新 `docs/HANDOFF.md`、`docs/VERIFICATION.md`、`package.json` 版本 0.13.0。

## 4. 验收（按 AGENTS.md）

1. `npm test`（含新单测）
2. `npm run build`
3. `npm run test:desktop`（隔离 data 目录，隐藏窗口）
4. 真实界面走查：首次使用 / 连续粘 3 张图 / 切换 Skill 后重启 / 删主图后撤销 / 折叠与范围切换后重启保持 / 显式配置节点不被默认污染
