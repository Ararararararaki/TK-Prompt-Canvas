# 数据模型 · schema v3

Project(schemaVersion, id, name, canvas, assets, nodes, entities, splits, prompt, generation, workspace, audit)。坐标以像素表示，左上原点，viewport 是 world-to-screen 变换。v1/v2 只读升级到 v3 内存模型；首次 v3 写入前校验并备份完整旧数据库。旧应用拒绝 v3，避免剥离新增素材元数据。

Asset(id,path,hash,width,height,name)：尺寸为 EXIF 定向后的源图。Instance 的 id 粘贴时更新，sourceAssetId 保持。Fragment 另含 fragmentId、parentFragmentId、sourceCropRect=[x,y,w,h]，归一化 0–1；重切割合成祖先裁切，不生成有损裁片。SplitRecord 保存父节点及 parentWorld，重组检查后代完整、锁定/隐藏和身份冲突。

Asset.metadata 可选，统一保存 description、tags、category、layoutLabel、默认 crop、preferredSize、来源/作者/许可。`asset-metadata` 场景命令只改模板，不改源路径、摘要或已放置实例。`shared/scene/assets.ts` 是模板实例化的唯一入口；文件导入、资源拖放和物件库复用它，复制描述与裁切，不推断 Entity。显式同步实例使用同一个原子命令批处理。

`tk-object-library/1` 是独立本地资源清单，不是 Project。主进程 ObjectLibraries 持有外部清单引用和已校验 ID；只读相对图片路径，拒绝目录穿越/链接越界。预览不修改场景，放置时才把 Asset 交给唯一场景命令。内置图片进入独立托管目录并校验原字节，避免依赖旧应用发布目录。外部图片维持只读引用。任务终止状态 `cancelled` 持久化，不可 resume；检查点和已接受素材保留。

Node 有 parentId、局部 x/y/width/height/rotation/scale/skew、opacity、blend、visible、locked、entityId、participates、description、layoutLabel 和 promptLocked。layoutLabel 为 object/character/text/reference；文字节点有实际 literal。组是局部坐标容器，不等于 Entity；同源只代表文件关系。Entity 必须由用户显式分配，可跨源图，不能由来源自动猜测人物。

SceneCommand 共享 schema，execute/executeBatch 产生审计并返回新场景。revision 为 projectId + 最后操作 ID；批处理在 Zustand 一次提交、一项 undo。UI、AI、Agent 共用。撤销恢复 scene，不删除资源。选择与 80 步 undo 只在本次会话。

workspace 保存视口、面板、主题、动效和网格；不进入生成几何。grid 为三分线，gridVisible 为真实网格，gridSnap 为网格吸附，snap 为对象吸附，gridSize=4–512px。显示抽稀和吸附步长分开，8px 屏幕磁吸半径。

generation 保存 workflowId、loraStack、positiveMode(global/MOSS)、negativePrompt、seed、includeTriggers、bindings、parameters。LoRA 项按完整相对路径识别，保留启用/顺序/model 与 CLIP 权重；组载入时复制当前内容，不依赖可变组名还原。工作流文件在本应用数据根按内容摘要存储，项目使用 ID 引用；迁移需携带服务数据。

AI 任务保存项目修订、节点/源图快照、WD14 模型与阈值、候选和每源请求清单。0.4 新增指导／附加输入、Skill 规则全文及版本快照、两级并发、来源失败与阶段时间，旧任务按缺省值展示。标签缓存键包含源摘要、模型/CSV 文件标识、阈值和 provider。每源一次视觉调用，候选必须完整覆盖该源已请求节点，禁止跨源 ID；审核复查修订、节点来源与摘要、原描述、节点及祖先锁。任务逐次快照串行写入，成功来源在部分失败时仍可显式审核应用。

GenerationJob 保存 id、promptId、状态、时间、宿主和图像数量；同一任务 JSON 另保留提交时 API graph。当前尚未关联不可变完整 Project、parentCommit 或永久资产快照，不能宣称可以恢复任意一次历史。AgentPlan 保存基准修订、命令、字段差异和审核状态；只读镜像不含绝对源路径或密钥。AgentAudit（`agent/audit/<时间戳>-<id>.json`）保存 transport、summary、dryRun、前后 revision、ops、编译后命令、status（applied/preview/failed）与 changed 摘要；它只记录发生过什么，不是第二份场景。

SQLite 最新完整 JSON 上限 64MiB；最多 20 份恢复修订累计约 32MiB（至少最新），空闲页过大回收；读取物理文件上限 512MiB。保存失败保留内存/恢复草稿，不覆盖未知数据库。永久 WorkCommit 与可编辑 TreePresentation 是后续独立模型，见 decisions/0003-work-history.md。
