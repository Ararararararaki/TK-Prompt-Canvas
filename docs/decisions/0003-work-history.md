# ADR 0003：长期作品历史与恢复修订分开

状态：提案，尚未实施数据库/树 UI，2026-11-03。

依据：研究 novelai_local_web 固定 d557be6 的作品版本/蓝图源码，见 research/novelai-work-tree.md。现有 Canvas 撤销仅会话有效，SQLite 修订受字节预算清理，GenerationJob 只保留图和状态，不能满足永久分叉探索。

建议新增不可变 WorkCommit：独立 id/workId/parentId、operation、created、note、projectSnapshotHash、generationSnapshotHash、outputAssets、provenance。树布局另存 TreePresentation：坐标、分组、折叠/隐藏、连线说明，不可改 parentId。大图按内容摘要去重，源资产快照必须明确可用/丢失/只引用状态。

节点在明确保存草稿、确认生成/成功结果或导入历史图片时记录；不每次鼠标移动/按键都生成永久节点。提交时捕获 parentCommitId、实际 API graph、实际种子和 LoRA 堆副本，不在异步完成时读取当前父节点。批量候选使用同一提交父节点。

完整快照包括场景/裁切/世界变换/Entity/手动锁、源摘要及可恢复资产引用、WD14 模型/阈值/标签、视觉模型/指导/证据、MOSS 编译器版本/输出、工作流哈希/绑定/API图、LoRA 精确路径/权重/触发词、结果 PNG 摘要。密钥、Bearer、主机私人配置不进入版本。

三种操作分开：应用参数（保留当前分支父节点）、从此继续（切换父节点后编辑）、恢复为新版本（追加还原提交）。恢复先展示字段差异/缺失资产，再一次场景 batch，可撤销；不隐式发起 WD14、LLM 或 GPU 生成。

分阶段：A 明确提交与永久存储/迁移/缺失资产测试；B 作品树浏览、分支与恢复；C 同步缩放的双图对比与结构化参数差异。沿用 React/Konva、共享命令与既有持久化边界；独立实现，不复制 AGPL/GPL 源码或引入 Next/MUI/Flask。
