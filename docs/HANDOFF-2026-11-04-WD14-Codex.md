# WD14 / LLM 任务接管 · 2026-11-04

## 所有权与范围

用户要求先查看 DSH 完成情况，再介入原对话交接，由 Codex 接手。目标仍是按原 TK Prompt Agent 的逻辑，让 LLM 参考 WD14 并保留有依据的原始词条。此记录不表示词条保留已经完成。

DSH 原会话：`session-0313db19-e002-45e9-8623-c9d177c4f473`，标题「WD14 打标预制技能组交接」，注册工作区 `D:\TK_Prompt_Canvas`。经用户授权，在原 Chrome 对话发送接管消息并点击“插话发送”。DSH 回复明确停止写入、停止新增打包及 LLM 重试，将任务交给 Codex；最终原生 `list_workspace_sessions` 返回 `running:false`。已有子代理任务显示已完成 / 待命，无新任务派发。

正式应用仍运行旧包 `build-2026-11-03T10-58-15-471Z`，正式数据 `D:\TK_Prompt_Canvas_Data`。本轮未关闭或更新它，未修改源项目、图片、模型或用户配置。不要把 Electron 的 GPU / 渲染子进程当成遗留测试主实例。

## 当前完成与验证

源码及 latest.json 为 0.5.6，最新包 `release/build-2026-11-03T16-14-13-555Z/win-unpacked`。已独立校验 exe / app.asar SHA256，详见 VERIFICATION。DSH 用修改时间声称源码与包一致；本轮没有逐文件比对，不采用时间先后作为内容一致的证明。

DSH 已实现的相关路径：`electron/ai.ts`、`shared/ai.ts`、`shared/ai-presets.ts`、`src/components/AiStudio.tsx`、`src/components/AiCandidates.tsx`，以及 `shared/moss/adapter.ts`、`NodeStatus.tsx`、`Inspector.tsx` 与对应测试。更早变更还涉及指导词预设、桥接传输和 Agent 能力层，保留全部现有内容，不从 0.4 快照覆盖。

Codex 独立复跑 `npm.cmd test`：25 文件 / 119 测试通过；renderer 与 electron 两套 `tsc --noEmit` 均通过。未重新 build / package / desktop，也未启动新真实 LLM 请求。

最后一次真实任务 ID `16ee49d2-093d-47c4-93e6-1d4b77935fc7`，原始 job `.cache/live-data/ai/jobs/16ee49d2-093d-47c4-93e6-1d4b77935fc7.json`，日志 `.cache/live-056b.log`。独立读取确认 `completed`、7/7 来源、7 候选、7 summary、0 failure，所有请求均 completed；日志为 7/7 英文、场景不变。该任务由 DSH 在接管消息前启动，接管期间自然完成。

不要采用 `.cache/live-056z.log` 的 `LIVE DONE` 作为成功证据：该日志最终 job 仍 running，只有 3 候选并存在 2 failure。进程 exit 0 也不等于模型任务成功。

## 已定位的词条保留差距

当前 `electron/ai.ts` 的 `visionMessages()` 给同一来源的原图和碎片联系表加入 `wd14Candidates.characters/tags/scores` 与 `wd14Usage`，候选通用词按分数取前 80。`tagResultSchema.characters` 已保留 CSV category 4 结果。同源碎片共享一次视觉请求，不能改成整张叠图反推，也不能把整图角色强塞给每块碎片。

返回解析把 `item.description` 过格式门，tags 取 `normalizeTags(item.tags) ?? tags.result.tags`。这个回退会使用整图词条，不能视为每个碎片都有这些属性的证明。`AiCandidates.tsx` 应用时只写 `description/layoutLabel/text`；tags 仅在候选卡中展示，没有写入节点，也没有因此进入 MOSS 编译输入。

原项目只读参考：

- `E:\claude program\ComfyUI-Anima-Batch-LoRA\services\prompt_agent\image_expansion.py`：`character_references()`、`retain_character_names()`，以及 `expand_image()` 返回前处理 `retained_names`、copyrights 的分支。
- 同目录 `moss.py`：`retain_moss_names()` 将缺失的角色 / 作品名称保留在全局 prose 或 Layout summary.caption 中，保持局部文字和 bbox 不变。
- 同目录 `interrogation.py`：`InterrogationService.expand()` 的身份保留 / 替换分支；原始标签与扩写结果分开保留。

Canvas 当前没有对应的“LLM 返回后保留身份名称”处理，仅在请求中要求优先沿用候选拼写；因此“已传入 WD14”不等于“已实现原节点词条保留逻辑”。DSH 称 tags 不落节点是唯一断点，本次源码核查不支持“唯一”这一判断。

后续小步范围：先确定来源级身份与节点可见证据的归属，再实现返回后保留与审核应用。避免盲目合并全部 WD14 标签、伪造置信度、修改用户锁定项或由同源自动关联 Entity；不复制 GPL 项目代码到 MIT 应用。验收需要覆盖：LLM 漏掉有效身份名称、同源多碎片、多人物身份不明、用户明确替换身份、审核后保存重开与 MOSS 输出。

## 其余遗留与证据边界

- 当前桥接分支串行；单批 7/7 不能单独证明并发是失败主因。保留 API 模式的既有并发能力，后续需有控对照后再调整桥接并发。
- 空正文重试正则与截断预算已有修正及单元测试。中文偶发、空正文偶发是否长期稳定仍未证明。
- 0.5.6 正式包桌面和九组回归尚未跑；旧 31 / 68 项不能复用为本版新验收。release/verification.json 和 README、ai-skills、包内文档仍有旧版叙述，不能宣称同步发布完成。
- 本轮只补接管与验证文档，没有功能代码变更或发布。修改前的 HANDOFF / VERIFICATION / TOOLS 在 `.snapshots/handoff-20261104/`，manifest 记录 SHA256，三份备份均已逐字节摘要比对通过。
