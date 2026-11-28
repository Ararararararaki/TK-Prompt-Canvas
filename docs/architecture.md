# 架构与状态所有者 · 0.5

React 19 / TypeScript / Konva，Zustand 是唯一活动场景。共享纯命令执行器负责场景校验、原子批处理、审计、撤销前后状态；UI、AI 和 Agent 都使用它。Renderer 无 Node 权限，preload 仅暴露具名 allowlist，IPC 校验发送窗口/主 frame。生产 CSP、contextIsolation、sandbox、导航阻断和注册 ID 资源协议生效。

Electron main 持有 SQLite、源资产注册表、路径、剪贴板、工作流、任务、凭据、原生对话框。源图只读并核验摘要；图片显示使用代理，导出/WD14 使用原图。FolderImports 是独立资源摄取任务，分页进入资源库，UI 虚拟化而非把所有图片堆到画布。

ObjectLibraries 是可替换的外部物件清单适配器，索引存于本应用数据根；Renderer 只能使用注册 ID 预览或实例化。`Asset.metadata` 是项目内模板语义的唯一来源，`nodeFromAsset` 统一放置规则，右键编辑和可选实例同步仍进入公共命令。模板、同源图片与显式 Entity 身份相互独立。FolderImports 的 cancel 等当前只读文件操作收尾，随后终止，不删除原图或已归档素材。

持久化分为 project SQLite 与独立服务数据：imports 检查点、ai 设置/任务/证据、generation 工作流/组/预览/任务、agent 计划与执行审计（`agent/audit/*.json`，按文件名裁到 200 条）。它们不能成为第二份可修改场景。项目恢复修订有数量与字节预算，长期作品版本将另建模型。

Agent 只有一个能力层：`electron/agent.ts` 持有回环服务、能力自描述、执行与审计；`shared/agent/ops.ts` 把高层意图编译成规范命令；`shared/agent/contract.ts` 负责 schema、闸门与 capabilities 结构，HTTP 与 MCP 共用。MCP 是外层 stdio 适配器（`mcp/canvas_mcp.py`，纯标准库），不进主进程。画面快照必须由渲染进程的 Konva 出图（`src/agent/bridge.ts` → `canvasApi.exportOutput()`），主进程只做缩放与回传；没有渲染桥时「直接执行」恒为关闭。执行仍是同一批规范命令、一次一个 undo、逐条审计。详见 `docs/agent-interface.md` 与 ADR 0005。

Python 3.12.10 自有 runtime 使用 `-I -B` 启动，隔离用户包，JSON-lines 请求关联，受限输出、超时终止。worker-pool.ts 分别限制 WD14 / 视觉并发，来源流水处理，原图先 WD14 并缓存，视觉每次只看一个来源和它的碎片。控制 LLM worker 与视觉池分开，取消按请求 owner 终止，不打断自然语言 Agent。任务快照按 job 串行落盘，失败来源隔离、不自动重试。

底部工作台始终保留操作条。src/core/ai.ts 是设置草稿与只读任务缓存唯一所有者，AiStudio 和底栏复用 AiCandidates 审核、同一个场景 batch 与锁定／revision／源摘要检查。shared/ai-presets.ts 维护六组格式与辅助内容规则、规范快照和格式门禁；规则不会新建场景状态，不执行外部 Skill 脚本。schema 仍为 v3。

MOSS 为确定性共享编译器：场景→严格绝对 xyxy 草稿→官方 centered yxyx 目标 prompt。显示/编辑 schema 不能直接送给模型。LoRA 通过现有 Toolkit HTTP 与注册目录只读复用，组和本地图片覆盖由 Canvas 持有。

生成提交由 main 保存不可变 API 图，绑定当前项目/参数/连接指纹，预览 10 分钟有效，单次消费，无隐式重发。只有用户确认才 POST；任务取消针对自己的 prompt_id，结果保留原 PNG 字节和元数据后显式加入画布。现有 ComfyUI 主实例由用户绘世启动器管理。

外部 Electron HTTP 使用专用固定代理 session；外部 Python HTTP 显式 proxy 且 trust_env=False；回环直连。Civitai 图片重定向逐跳允许名单和大小限制，规避已复现的 Electron net.fetch manual 重定向行为。代理失败不转外网直连。
