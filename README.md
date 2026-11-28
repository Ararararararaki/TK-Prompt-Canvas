# TK Prompt Canvas 0.9.3

Windows 本地空间提示词工作台。画布、碎片、Entity、MOSS 编译、AI 描述与生成参数在同一个项目内维护。与 TK Dataset Studio 独立，旧项目只读。

左栏「人物」可从本地/在线 Animadex 拖入实际人物图片，在右栏「区域创作」扩写行为。图片反推仍先用 WD14；换人优先查 Danbooru 中文别名与标准角色标签，必要时通过现有 DSH 搜索池联网查证。最终描述用于独立文生图，具体写出姿态和构图。画布右边缘、下边缘和右下角支持拖动改输出尺寸，松手提交、Esc 取消，MOSS 与 PNG 同步更新。详见 [0.9.0 使用与实测](docs/RELEASE-0.9.0.md)。

0.9.1 修复人物库滚轮浏览导致整窗黑屏：`CharacterBrowser` 的滚动回调把 `e.currentTarget.scrollTop` 读在 `setState` 的 updater 里，React 下一帧执行时该对象已置空，抛 `TypeError: Cannot read properties of null (reading 'scrollTop')`；工程没有 ErrorBoundary，React 19 因此卸载整棵根。修复为先取值再更新状态，并加入「滚轮 60 次后 UI 仍挂载」的隐藏窗口回归。这与卡片数量无关：36,488 条索引按 40 条分页、虚拟列表只渲染 8 张卡。详见 [0.9.1 验证记录](docs/VERIFICATION.md)。

0.9.3 把「拦截=0 收入」落到反推与创作链路上：被 max_tokens 截断的 JSON、夹着说明文字的 JSON、缺 nodeId、缺细分框、中文描述、标签串、超长描述都不再让整份输出作废，而是能救则救、把问题记成可见的「已自动修正」提示。上一版 0.9.2 已先解决其中一类：反推与创作的区域描述必须是英文，但模型会把画布上的中文台词直接写进 description，旧逻辑一律拒收整份输出，只能反复重试。现在按句拆开、把中文片段移进 `text` 字段（应用时照旧写到节点文字），英文描述保留；只有整段都没有英文时才报错，并说明该怎么做。

## 启动与数据

双击桌面 **TK Prompt Canvas** 或项目内 **启动 TK Prompt Canvas.cmd**。启动器读取 `release/latest.json`；也可直接运行其指向的 `TK Prompt Canvas.exe`。移动便携包时保留整个 `win-unpacked`，其中已含 Python 和 CPU 推理依赖，无需另装 Node/Python。

项目根目录 `TK Prompt Canvas.exe` 是固定的 Windows 图形启动入口，桌面快捷方式直接指向它；不运行 PowerShell 脚本，不要求更改执行策略。它使用本机 Windows .NET Framework，清除子进程的错误 Electron Node 模式，异常会显示提示和 `launcher-error.log`。后续发布只更新 latest.json，快捷方式不再绑定旧版本目录。

本机正式数据默认在 **D:\TK_Prompt_Canvas_Data**，与发布包分开。可用 `--data=D:\其他目录` 或 `TK_CANVAS_DATA` 指定；开发默认项目内 `data`，测试使用独立目录。WD14 模型、LLM 连接与现有 ComfyUI 按需配置，不随应用分发模型或密钥。

## 区域、局部反推与完整提示词

先摆放漫画格和图片，再选图点击右栏 **LLM 细分**，由视觉模型生成图内人物、物件、文字的小 bbox，直接写入画布，之后可以改框、改词或撤销。也可使用画布框选工具手工画区。区域不切坏原图，跟随图片裁剪、缩放、旋转；被裁掉的部分不输出。

**LLM 提出图内小框，程序计算最终画布坐标。** 同源只复用分析，不代表同角色；跨格同角色各自保留区域。右侧「反推建议与参数」输入局部要求、选择范围和预设；「图层与身份」是另一个独立可调宽、可收起的侧栏。换角色先查只读本地 Anima 库，同名或不同作品需选择明确条目。它修改生成提示词，实际改图仍需预览并确认 ComfyUI 工作流。

底栏只负责结果。**图片结果** 显示真实拼图缩略图，点图或局部框即可编辑对应 **WD14 初步反推** 和 **LLM 最终反推**；失焦或 Ctrl Enter 保存修改。**完整提示词** 按区域分段并与画布联动，**复制完整 MOSS** 汇总当前有效区域及实时位置，直接用于对应的 MOSS 输入端。没有候选审核或公共风格输入。报错仅占工具行计数，点击查看限高详情。四种预设为：仅 WD14、WD14＋补充描述、WD14→自然语言、WD14→MOSS 区域描述；仅 WD14 不调用 LLM。改过的初始标签会用于下一次视觉反推。

详见 [0.7 结果区与模块职责](docs/RESULTS-0.7.md)。真实复杂图片、逐框误差及定向换角色证据见 [验证记录](docs/VERIFICATION.md)，模型请求成功不代表每个框和描述准确。

## AI 连接与指导词

“预制 Skill 组”与“指导词预设”的规则文本**直接取自本机 `~/.dsh/skills` 的官方 skill 原文**（`npm run sync:skills` 生成 `shared/ai-skill-sources.generated.ts`，`npm run check:skills` 校验是否过期），不是另写一份。预设可另存为、更新、删除（最多 100 条），内置只读；下拉下方显示来源 skill 的路径与 SHA-256。视觉与 Agent 编辑各有一套输入，互不覆盖。内置指导词预设收敛为 3 条：`builtin-default`、`builtin-moss-caption`（MOSS · 自然语言）、`builtin-moss-layout`（MOSS · Layout）。

默认 caption 与标签用英文，`uncertainty` 可用中文。图内细分返回相对当前裁切的归一化 xyxy 框，最终 MOSS 坐标由程序统一编译。每个目标先本机 WD14，再由同一个视觉 LLM 看局部图、原图上下文与区域元数据。WD14 按源摘要、裁剪、模型及阈值缓存，同源同裁剪复用。不同局部框分别打标，不把全图所有人物特征复制到每个区域。

**选图即见结果**：画布、底栏缩略图和图层共用选区，选中后底栏立即显示该图或区域的初始标签与最终描述。反推完成自动写回，修改和应用均走同一场景命令，支持撤销、保存和重开；已消费任务不会在撤销后被轮询重新应用。

“连接方式”有两种：**OpenAI 兼容直连**（`api`）与 **DSH 宿主桥接**（`bridge`，通过既有 `tk-annotate-bridge` 插件）。选择 OpenCode 时自动使用其会话桥接，并落定真实模型 ID；任务提交时冻结当前连接，避免已选模型被异步旧结果覆盖。桥接只连回环、不走代理。已用现有 0.2.4 bridge 和 `deepseek-v4.1-flash` 实测真实复杂漫画；未安装桥接时会明确报连接错误。

## 日常操作

1. Ctrl I 导入多图；左侧标签栏右端的 **文件夹图标** 递归读取子目录，只归档到素材。进度占一条状态行，可暂停、继续或 **终止**；终止保留已导入素材，旧任务不再继续。Ctrl、Shift 多选后在选择行点击 **加入**。源文件只读，跳过目录链接，单任务最多 20,000 张。
2. 单击选择，Shift/Ctrl 多选，空白拖动框选。Space + 拖动平移，Ctrl + 滚轮以指针为中心缩放；变换柄缩放/旋转，右栏精确输入。图层支持排序、隐藏、锁定、分组。
3. 网格按钮启用吸附，箭头设置显示、4–512px 间距、对象吸附和三分线；磁吸半径 8px 屏幕距离，Alt 临时自由移动。显示抽稀不改变吸附间距。Ctrl C/X/V/D、Delete、Ctrl Z/Y，分组 Ctrl G / Ctrl Shift G。
4. 选择图片后切割：水平、垂直、网格，拖动分割线或输入百分比。裁切仅记录源图坐标，碎片可独立叠加、旋转、分组并重组；同源与同 Entity 分别选择，身份只由用户显式关联。
5. **右栏反推、底栏看结果**：在右侧选择范围、四种预设，填写该区域的反推建议，点 **开始反推**。高级设置选择 WD14 模型、LLM 与并发。全局范围仅处理已放在画布的对象；同来源局部图集中一次视觉请求，不发送整个叠图画布。初始标签提前显示，最终结果完成后自动写回；直接编辑、重跑或撤销，人工锁定受保护。
6. 底部 **完整提示词 / 区域编辑**：根据参与输出的区域、Entity、描述、标签和文字编译官方格式。可选择单图、多格漫画或拼贴；跨格身份不合并成一个大框。画布宽高需为 16 的倍数，旋转对象使用世界包围盒并提示。
7. **生成工作室**：连接用户已有 ComfyUI，读取 Anima Toolkit LoRA 资源库。真实预览图、搜索/分类、模型/CLIP 权重、启用/排序、LoRA 堆和保存组；也可选择本地预览图，另存到 Canvas 数据，不修改 LoRA。
8. 工作流页导入 **API 格式 JSON** 或读取该宿主历史工作流，配置正/负提示词、种子、LoRA 和参数输入绑定。先查看验证结果、修改项及最终 API JSON，再勾选核对并确认发送。场景或连接变化会使预览过期。仅取消本应用任务，完成后手动回收到画布，可撤销。
9. **Agent 与可编程接口**：底栏操作切到“Agent 编辑提示词／画布”，在指导词中输入要求，Ctrl Enter 或 **生成编辑计划**；它读取已应用的描述与场景文本，先展示差异，再由你确认应用，可一次撤销。

   顶部 **Agent 面板**（`Agent 计划与审核`）提供对外接口：鉴权回环 HTTP（capabilities / scene / execute / snapshot / plans / audit）与 MCP stdio 适配器。默认仍是**待审**模式；勾选「允许直接执行」后本会话内的 agent 请求才直接落到画布，关闭窗口或重启即复原。每次执行写审计，删除 / 改画布 / 写提示词三个动作各有独立开关；改生成配置、改项目名、导入外部素材永久禁止。`snapshot` 返回渲染进程出图的 PNG，所以 agent 能「改—看—再改」而不是盲拼。注册方式与工具清单见 `docs/agent-interface.md`，配好的 skill 在 `skills/canvas-collage/`。

10. Ctrl S 保存 `.tkcanvas`，Ctrl O 打开。schema 4 同时保存区域、标签、角色引用与构图类型。自动保存采用 SQLite 事务，最多保留 20 个恢复修订且累计约 32MiB，至少保留最新完整状态；旧 v1/v2/v3 首次写入 v4 前创建并校验独立备份。关闭等待任务停下与保存完成。

素材 **右键 → 编辑名称、标签与提示词**，也支持 Shift F10。编辑可撤销；新拖入对象继承描述和 MOSS 类型。已有实例默认独立，可显式勾选同步未锁定实例。MOSS bbox 由当前几何计算，无需手填。中央空画布引导已移除。

左侧 **物件** 页提供 1,281 张真实透明贴图，分为 27 类（家具、食物、植物、动物、交通、工具等），可中英文搜索、分类、拖放、右键编辑当前项目副本。`+` 连接外部 `*.tkassets.json` 本地物件清单；不会一次把整库加入场景。资源格式与示例见 [物件库说明](docs/object-libraries.md)。内置素材采用 Kenney CC0 / Microsoft MIT，中文关键词来源含 Unicode CLDR，完整许可随包保留。部分素材是原生低分辨率模型预览，适合摆放构图，未经伪高清放大。

**区域创作**：画布工具条点击“创作”，拖出目标位置；在独立右栏输入创作要求，可查本地角色库并选择作品/版本，点击“扩写创作”。无参考图片时直接走 LLM，不运行 WD14；当前真实画布作为空间上下文，模型不能改几何。标准角色标签写入描述和标签，结果可在底栏修改，移动区域后完整 MOSS 坐标同步更新。

四种预设集中管理输出契约（`canvas-skills/3`），高级设置可查看有效规则、组合辅助规则。失败来源可在紧凑详情中查看和单独重跑，成功结果直接保留。区域建议和结果保存在项目，模型与并发保存在本应用设置。底栏收起后仅保留结果工具行；**生图工作流** 仍先预览、核对再确认发送到现有 ComfyUI。

## 开发与验证

```powershell
Set-Location -LiteralPath 'D:\TK_Prompt_Canvas'
npm ci --proxy=http://127.0.0.1:7890 --cache .cache/npm
npm test
npm run build
npm run build:launcher
npm run test:launcher
npm run test:desktop
npm run test:regions
npm run test:direct-results
npm run test:real-regions
npm run test:integrations
npm run test:ai
npm run test:agent
npm run lint:skills
npm run test:generation
npm run test:complex
npm run test:workbench
npm run dev
npm run package:dir
```

`test:regions` 使用真实漫画与 CPU WD14，视觉部分是协议夹具，只验绑定。`test:direct-results` 使用已有真实复杂图并调用真实 WD14 / OpenCode，验证当前直接写回与编辑链路。generation 脚本发送到隔离协议服务器，不向用户宿主生成。旧版 AI/workbench/complex 脚本含旧审核契约，不作为 0.7 验收入口。详细条件见 [TOOLS](docs/TOOLS.md)，证据见 [VERIFICATION](docs/VERIFICATION.md)，接续入口见 [HANDOFF](docs/HANDOFF.md)。

## 当前边界

已实现递归导入和虚拟资源列表；没有持续文件监听。单次批量上画布最多 500 张，但尚未承诺数千对象场景帧率。源图按路径引用，项目不内嵌原图；跨机器迁移需一起携带原图与受管理图片，尚无批量重定位界面。

WD14 当前随包使用 CPU，模型只读引用；未验证 CUDA。WD14 每批最多 500 个来源；视觉每批最多 200 个来源、2000 个对象、每源 64 个对象。视觉输出上限及有限重试受提供商配置约束，不完整输出会报具体错误。已验证 WorkBuddy 与 OpenCode 既有桥接；其余模型是否支持图像仍取决于服务。

当前工作流接入要求 API JSON；不会执行自定义脚本或自动改造未知图。LoRA 堆绑定现有 `TK Batch LoRA Loader` 的语法输入，缺节点/输入、底模不匹配等会阻止发送。实际 ComfyUI 主实例由绘世管理，本应用不另起主实例。任务提交状态不明时不自动重试，防止重复生成。

LLM 细分每个目标最多 32 个矩形区域，精度受模型影响，可以直接校框和修改描述；没有像素分割或自动漫画格检测。任意遮罩/多边形切割、原图重定位和长期作品分支树尚未实现。会话撤销、恢复修订与永久作品历史是不同概念；作品树调研见 [研究与扩展建议](docs/research/novelai-work-tree.md)。

单次切割最多 64 块；单图 256MB / 128×1024² 像素，显示代理最长 2048px，PNG 导出最多 64×1024² 像素。场景 JSON 上限 64MiB，读文件物理上限 512MiB。Windows 包未商业签名。

自有代码 MIT。保留已复用 MIT / Apache-2.0 源码声明，内置 CPython PSF 与各 Python wheel 许可；Sharp 原生库含 LGPL 组件。完整清单与许可见 `THIRD-PARTY-NOTICES.md`、`licenses`。
