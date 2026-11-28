# novelai_local_web：作品树调研与 Canvas 扩展

2026-11-03 只读研究，固定提交 `d557be6a501957e2962d4ad271102ca6eb91a30a`。结论：值得优先吸收“作品分支 + 完整快照 + 对比恢复”交互；保留本项目 Electron/React/Konva 架构，独立实现。当前版本尚无作品树 UI。

## 证据与采用范围

官方仓库：https://github.com/YILING0013/novelai_local_web 。根和 next_nai_web/LICENSE 为 AGPL-3.0，nai_flask/LICENSE 为 GPL-3.0，已读原文。本轮只分析源码/概念，没有复制任何代码、图标或界面资源到产品；Next15/MUI6/Flask 不适合为这项功能整体迁入。

已读固定版本文件：

- [使用文档](https://github.com/YILING0013/novelai_local_web/blob/d557be6a501957e2962d4ad271102ca6eb91a30a/docs/work-versions-and-smart-gallery.md)：区分普通图库、作品提交、当前创作节点与选中节点、参数应用和分支继续。
- [后端版本存储](https://github.com/YILING0013/novelai_local_web/blob/d557be6a501957e2962d4ad271102ca6eb91a30a/nai_flask/api_utils/image_versions.py)：work/version/image/asset 与 blueprint 分表，图片 SHA256 内容寻址快照和事务追加。
- 前端 `gallery/versionBlueprint.mjs`、`VersionBlueprintCanvas.js`：拓扑布局、缩略图比例、坐标/折叠展示；`versionDiff.mjs`、`versionSnapshot.mjs`：提示词和参数差异、编辑态快照。
- `ai-painting/utils/versionWorkspace.mjs`、`Generation/versionGeneration.test.mjs` 与 `nai_flask/tests/test_image_versions.py`：提交上下文、分支/恢复/资产及序列测试。仅阅读测试，未宣称运行完整第三方应用。

关键观察：它保存有意义的提交（成功生成、显式提示词草稿、加入图片或恢复），并非每按一次键创建版本。参数/图片/父子关系与可拖动蓝图布局分开；恢复参数、切换创作父节点、追加历史还原是不同操作。实际生成种子与手动空种子草稿也区分。这些边界比树形外观更值得借鉴。

## 适配本项目

| 扩展               | Canvas 的具体价值                             | 实现要点                                                                          |
| ------------------ | --------------------------------------------- | --------------------------------------------------------------------------------- |
| 永久作品提交与分支 | 同一构图分别试 LoRA/提示词/布局，保留所有路径 | 新建 WorkCommit，不依赖会清理的 SQLite 恢复修订；提交时固定父节点                 |
| 完整创作快照       | 还原画布碎片、身份和生成输入                  | Project + 源摘要/资产 + WD14/视觉证据 + MOSS 编译 + 实际 API图/种子 + LoRA 堆副本 |
| 字段级对比         | 看清什么变化导致结果变化                      | 几何/crop/Entity、描述、WD14 模型阈值、MOSS框、模型/LoRA/权重、采样参数分别显示   |
| 图片前后比较       | 同步缩放看局部差异                            | 并排/滑杆，默认比较父节点，也可任意选两图；大图不内联到文本 diff                  |
| 可编辑树布局       | 长期研究时整理路径而不改历史                  | 节点坐标/分组/连线思路独立存储，选中状态与下次生成父节点分开                      |
| 智能资源集         | 在现有递归图库内找相近提示词/模型             | 保存筛选条件而非复制资产；提示词相似不代表视觉相似或同 Entity                     |

优先级建议：先完成永久提交/恢复和结果关联，再树浏览与双图对比，最后相似提示词与动态集合。前两项直接服务 Canvas 的构图探索；不在第一步引入新的图布局框架或外部数据库。

本项目需要比图片生成器多存“来源语义”：同源碎片共享 WD14 与一次视觉请求，Entity 由人工确认；版本中保留这些关系和请求证据。不能将两个画面相似的节点自动合并为同人物，也不能把整个合成画布的反推当来源描述。

当前可接入点：shared/model 的 Project、shared/scene 的 revision/executeBatch；electron/generation 的不可变预览图/任务；electron/ai 的来源请求清单；AssetRegistry 的摘要/原文件核验。缺口是永久 parentCommit、完整场景及外部资产快照、任务与作品提交的关联、对比/恢复 UI。方案见 ADR0003，不把现有任务列表称为作品树。

验收应包含：异步生成期间切分支仍落到原父节点；批次候选同父节点；旧快照缺图明确报错；密钥不入快照；移动蓝图不改生成参数；恢复不自动请求模型；恢复一个 undo；删除作品前审查引用且保留独有原图。NovelAI 专属权重语法和参数名不直接搬入 MOSS/Comfy。
