# 0.8.0 · 物件库、区域创作、结果详情

## 可使用的功能

- 左栏「物件」共有 **1,281 张不同 PNG、27 类、6 个库**。原有 16 个物件的 ID 和源图不变，新增 Fluent 812、Kenney 食物 198、家具 117、自然 79、太空 59。中英文名称/标签/分类搜索、虚拟列表、拖放及右键编辑继续使用已有素材实例化入口。仅浏览不复制图片；放入项目后才托管。
- 画布工具条「创作」可在没有原图的位置拖出区域。右栏「区域创作」输入要求并查角色库，直接由所选 LLM 扩写到该区域，不需要 WD14 模型。真实画布缩图只作空间上下文，模型不能写 bbox 或改其他区域。底栏提供可编辑创作结果和保留标签，完整 MOSS 随编辑、移动、缩放更新。
- 角色身份使用本地资料的标准 `id`，例如 `hoshino_(blue_archive)`；不能拿组合触发词 `hoshino (blue archive), blue archive` 代替。名称、作品、特征和触发词同时提供给模型。无结果、联网失败及多版本分别显示；未查实的角色不会伪造标准名称。
- 结果错误/提示点击后在视口 Portal 中显示，按剩余空间翻转、限制高度和滚动；继承当前主题，Escape 或点击外部关闭。信息不占常驻大块结果区。
- 从结果区打开「生图工作流」时选择完整 MOSS；纯文本模式明确标注不含 bbox。直接复制给 ComfyUI 仍复制官方编译结果，不依赖工作流绑定。

## 已实际验证

- `npm test`：148 项；`npm run build`：两套 TypeScript 与 Vite。
- 源码桌面：32 项，`test-results/desktop-1793775738337`；资源交互 8 项，`resources-1793775738337`。
- `npm run test:objects`：逐一解码所有 1,281 PNG，全部不同；检查 1,265 新图片源摘要、透明像素界、裁切和许可。`object-audit-1793775885435/results.json`。
- `npm run test:creation`：真实漫画、角色及文具分解图、人物与羊插画组成的既有复杂工程，32 个既有局部区域；新增星野创作框。实际 DSH 0.2.4 / OpenCode `deepseek-v4.1-flash`，无 WD14 配置，角色查本地 Anima 字典。已核对标准标签、粉发、异色瞳、光环、木椅及茶杯；其他区域不变。编辑、撤销/重做、拖动、完整剪贴板、保存/重开、弹窗两端均验证。最新源码证据 `creation-real-1793776326006`。
- 第一轮实测发现组合触发词冒充标准标签，修正后重跑。弹窗截图发现主题变量未跨 Portal，修正后重跑并加入背景样式断言。请求成功不能代替内容及截图检查。

## 保留 Merge 与 LoRA 的真实 bbox 对照

证据：`test-results/layout-diagnosis-1793774795395`。实际采用用户现有 Base-preserve Merge、完整 LoRA 堆与 Spectrum；1920×1280、30 步、CFG 3、种子 205120830837772，两次均运行成功。A 为原 18 物件，B 只交换人物和香蕉的 bbox，描述、模型及其他参数一致；未改用户工作流文件或中断任务。

实际图像 A 人物在右、香蕉在左，B 人物到左、香蕉到右，证明本配置能响应位置变化；**人物大小和其余 18 物件的精确位置并未严格还原，不能记为复杂布局效果通过**。正式输出的 `abs_centralized / yxyx` 是官方格式，不是坐标轴错误。

用户直接粘贴的历史链路为 Prompt Cards → String Router → CLIP。String Router 又在完整 JSON 后拼接额外文字，导致送入 CLIP 的全文不再是独立 Layout JSON。MOSS 编码器接受原始文本而非硬 JSON 解析，不能据此断言所有 bbox 完全失效；本次对照只把正式 Layout 直接送进 CLIP，保持 Merge/LoRA。建议完整 Layout 单独进入 MOSS 的正面文本输入，附加内容写入其 caption，而非拼在 JSON 外。没有修改宿主插件。

## 来源、边界与交接

物件原图来自 Microsoft Fluent UI Emoji（MIT）及 Kenney 官方 Food/Furniture/Nature/Space Kit（CC0）。中文关键词来源包括 Unicode CLDR 48（Unicode-3.0）。版本、每图摘要、原文件名和尺寸在 `objects/sources.lock.json`，许可随各包分发。415 张原生可见范围小于 128 像素，适合作为摆放构图素材；没有将小图伪装成高清抠图。获取脚本默认预演，外网仅显式 Clash 7890，无失败后直连。

`shared/creation.ts` 管理创作返回契约和角色名；`electron/ai.ts` 在已有队列、冻结连接、取消和持久化中运行 `create`，上下文 PNG 不写入任务文件。`shared/ai-results.ts` 继续检查归属、锁定和过期描述，再通过唯一场景命令直接应用。创作框使用已有 schema 5 的 region 节点，无新项目格式、无源图破坏。

`objects/catalog.json` 是内置六包索引；外部库继续采用原 `tk-object-library/1`。`electron/objects.ts` 是唯一目录/路径验证与实例化服务。`ViewportPopover.tsx` 和 `popover-position.ts` 不引入第二套 UI 框架。

本轮修改前备份及原文件 SHA-256：`.snapshots/object-expansion-1793772873841/manifest.json`。TK 打标器、Anima 和 ComfyUI 源码、正式工作流保持只读。正式发布与 Windows 包的最终证据以新 build 的 `acceptance.json` 为准。
