# 运行验证记录 · 0.12.1

## 0.12.1 · 底部复用栏可自由拉高与多行网格（已打包切换 `latest.json`）

- 正式成品 `release/build-2026-12-05T14-20-47-017Z/win-unpacked/TK Prompt Canvas.exe`（`EXE SHA-256: 174858510915DCE54BDEC894624E873EE73B1910C22E68FF00A0BCB58E9CFDEF`），`release/latest.json` 已切换至 0.12.1，旧 0.12.0 指针逐字节备份在 `release/build-2026-12-05T14-20-47-017Z/previous-latest.json`。
- `npm.cmd test`（42 文件 / 211 项）、`npm.cmd run build`、源码与成品 `test:puzzle`（12/12，新增真实鼠标拖拽顶部调整条拉高复用栏、多行卡片网格展示及重开持久化高度验证）全部通过，原生实拍截图已目检（[多行拉高复用栏截图](../test-results/puzzle-stage-1796480270233/01-puzzle-stage-dock-nodes.png)，成品验收目录 `test-results/puzzle-stage-1796480479374`）。

## 0.12.0 · 成品包验收（米色默认主题 + 拼图舞台 + 直读工作流节点复用底栏 + 资源栏翻新）

- 正式成品 `release/build-2026-12-05T05-13-11-730Z/win-unpacked/TK Prompt Canvas.exe`（`EXE SHA-256: 71A76EDD3A86F51325F83D09E297003C60DEBA1C39A848B9C3B7F2931F304F39`），`release/latest.json` 已切换至 0.12.0，旧 0.11.13 指针已逐字节备份在 `release/build-2026-12-05T05-13-11-730Z/previous-latest.json`（`SHA-256: 9FCD0B9EA5087F2637303D4441AABDBD70350094F1BF58DB1D89A30A638E88D0`）。正在运行的正式旧窗口保持原状，由用户方便时重启切换。
- 成品包隐藏原生窗口全量验收 88 项全通过（`TK_CANVAS_BACKGROUND_TEST=1` + `TK_CANVAS_TEST_EXE` + 独立临时数据目录）：
  - `test:puzzle` 12 项通过（米色暖纸默认主题 + 拼图舞台 + 直读画布节点复用 + 自动历史 + 全图批量快换 + 翻新资源栏 + 重开恢复，见 `test-results/puzzle-stage-1796447634187`）。
  - `test:assets` 5 项通过（见 `test-results/asset-management-1796447792749`）。
  - `test:desktop` 33 项通过（含浅色/深色主题切换、缩小窗口、SQLite 持久化与异常恢复，见 `test-results/packaged-1796447848784`）。
  - `test:graph-settings` 15 项通过（见 `test-results/graph-prompt-settings-5Y9dQb`）。
  - `test:workflow-input` 23 项通过（见 `test-results/workflow-input-1796448335389`）。
- 源码单测与米色主题原生截图验收：
  - `npm.cmd test` 通过（42 个测试文件、211 项），`npm.cmd run build` 通过。
  - 米色主题实拍原生截图逐张目检通过（[拼图舞台与画布节点底栏](../test-results/puzzle-stage-1796447422146/01-puzzle-stage-dock-nodes.png) · [全图批量快换栏](../test-results/puzzle-stage-1796447422146/03-puzzle-dock-batch.png) · [米色暖纸节点连线](../test-results/puzzle-stage-1796447422146/04-nodes-sync.png)）。
- 限制说明：本轮成品未推送至 GitHub Releases；未在真实外部 LLM / ComfyUI 出图服务上实跑生图；既有旧脚本 `test:resources` / `test:workbench` 仍预设启动进入「场景排版」视图（非本次改动引入）。

## 0.11.13 · 成品包验收、连线边缘自动平移与画廊高像素图修复

- 候选成品包 `release/build-2026-11-28T10-36-47-518Z/win-unpacked/TK Prompt Canvas.exe` 完整性校验通过：65 个代码文件与 1,299 项资源与源码构建逐字节一致（`sha256Exe: 1cf9422b11ca03f0e015651a64bf3bd7e32366a4b9c923a2ec99aa9457893ecc`，详见构建目录 `artifact-integrity.json`）。
- 成品包隐藏原生窗口验收全通过（`TK_CANVAS_BACKGROUND_TEST=1` + `TK_CANVAS_TEST_EXE` + 独立临时数据目录）：
  - `test:graph-settings` 15 项通过（正文预设、来源搜索、节点预设与重开恢复）。
  - `test:workflow-input` 23 项通过（含节点上方中键平移与远距拖线边缘自动平移直连）。[结果](../test-results/workflow-input-1795862426799/results.json)
  - `test:gallery-feed` 10 项通过。[结果](../test-results/gallery-feed-MRozOI/results.json)
  - `test:desktop` 33 项通过。[结果](../test-results/packaged-1795862722778/results.json)
- `release/latest.json` 已切换至 0.11.13，上一版（0.11.12）指针逐字节备份在构建目录 `previous-latest.json`。正在运行的正式旧窗口保持原状，由用户方便时重启切换。

## 源码回归 · 连线边缘自动平移与画廊高像素图修复

- `npm.cmd test` 通过，共 41 个测试文件、208 项。新增单测在 `tests/gallery-feed.test.ts` 验证 7200×7200（约 51.8MP）与 6400×6000（38.4MP）高像素画廊原图的悬浮预览、导入与切换均不再触发 `Input image exceeds pixel limit`，超出 2.68 亿像素上限时返回中文提示。`npm.cmd run build` 通过（`tsc` + `vite build`）。
- `npm.cmd run test:workflow-input` 隐藏原生回归通过 23 项。新增远距连线验证：先平移在屏幕外右侧 1500px 处插入处理节点，再从参考卡传出端口一次拖动到画布右边缘自动平移视口、拉出边缘区即停并落点直连，验证视口左移且一次拖线完成连接。[结果](../test-results/workflow-input-1795861168968/results.json)
- `npm.cmd run test:gallery-feed` 隐藏原生回归通过 10 项。[结果](../test-results/gallery-feed-iKEQiC/results.json)
- `npm.cmd run test:gallery` 隐藏原生回归通过。[结果](../test-results/gallery-1795861465443-uwjlun/results.json)
- `npm.cmd run test:desktop` 隐藏原生回归通过 33 项。[结果](../test-results/desktop-1795861714385/results.json)

## 工作流预设、来源搜索与中键平移

- `npm.cmd test` 通过，共 41 个测试文件、207 项。新增单测覆盖两种预设、名称和长度上限、正文可选、仅编辑正文即可运行、删除预设保留原文，以及旧 AI 配置、并发保存和失败重试。`npm.cmd run build` 通过，Vite 提示主包超过 500 kB。项目格式仍为第 7 版。
- `npm.cmd run test:graph-settings` 隐藏原生验收通过 15 项。实际操作「额外修改」「本步要求」「补充要求」，核对输入框仍聚焦时模型收到正文的最后一段字。验证了替换、追加、编辑、快速更新、二次删除、清空、保存失败后重试、两个来源入口鼠标和键盘接线、节点预设增改删与撤销、直接添加和拖入，以及重启后在另一项目继续使用。[结果和模型请求记录](../test-results/graph-prompt-settings-62WpO5/results.json) · [正文预设截图](../test-results/graph-prompt-settings-62WpO5/instruction-presets.png) · [来源搜索截图](../test-results/graph-prompt-settings-62WpO5/source-search.png) · [节点预设截图](../test-results/graph-prompt-settings-62WpO5/node-presets.png)
- `npm.cmd run test:workflow-input` 隐藏原生回归通过 22 项。实测在图像、节点标题、端口、缩放手柄、禁用及生图按钮上中键拖动，仅改变视口，保留节点和连线。[结果](../test-results/workflow-input-1795858137327/results.json)
- `npm.cmd run test:desktop` 隐藏原生回归通过 33 项。实测场景图片、绘制中的覆盖层、已保存的局部区域均可中键平移，选区、节点和绘制数据保持原样。旧指导词预设、原生关窗保存与项目恢复均通过。[结果](../test-results/desktop-1795858171073/results.json)
- `npm.cmd run test:gallery-feed` 隐藏原生回归通过 10 项，包含画廊节点搜索框上的中键平移、画廊分页和重开记忆。[结果](../test-results/gallery-feed-DC9WXP/results.json)
- `npm.cmd run test:gallery` 隐藏原生回归通过 16 项，另验证了换人物卡片搜索选择多个来源、单独的替换对象、停用后恢复及重启保留。验收加载了本机 WD14 ONNX 与 CSV，视觉模型请求走回环测试服务。修正了早期重跑中发现的懒加载时序、旧控件选择器，以及关窗时未编辑的设置覆盖磁盘配置的问题。[结果](../test-results/gallery-1795858406527-w6KcRD/results.json) · [多人物接线截图](../test-results/gallery-1795858406527-w6KcRD/multiple-wired-identities.png)
- 各次原生验证使用 `TK_CANVAS_BACKGROUND_TEST=1`、独立数据目录与本机回环服务。截图由实际 Electron 窗口后台截图产生。未发布、升级或操作正式窗口，也未调用外部模型或提交生图任务。

## 0.11.12 · 项目资源显示模式、批量框选删除与节点图片存入素材

- 40 个测试文件、200 项单测与构建通过；新增 `tests/asset-management.test.ts` 覆盖 `asset-remove`（`detach` / `unused-only` / `cascade` 与锁定节点保护）、`asset-library`、`add` 重入库、`guardCommands` 删除权限校验及 `%` 文件名登记与裁切另存。
- 源码与成品隐藏原生窗口 `scripts/verify-asset-management.cjs` 5 项通过：验证标准网格（默认完整比例 `contain`）/ 铺满裁切 `cover` / 紧凑小图 / 详细列表切换与排序持久化重启恢复、批量框选拖拽多选与 `Ctrl+Z` 撤销、删除已引用素材时的保留节点移出（`detach`）确认与从节点一键存回素材、关闭「节点新图自动存入素材」后右键存入与在素材中定位、源文件离线兜底与一键选离线清理。原生截图位于 `test-results/asset-management-1795753680386`（源码）与 `test-results/asset-management-1795754339081`（成品）。
- 源码隐藏回归：`test:workflow-input` 20 项通过（`test-results/workflow-input-1795753741932`），`test:gallery-feed` 9 项通过（`test-results/gallery-feed-tcQMfs`），`test:desktop` 32 项通过（`test-results/desktop-1795754009186`）。
- 候选成品包 `release/build-2026-11-27T04-38-23-232Z/win-unpacked` 隐藏原生通用桌面回归 32 项通过（`test-results/packaged-1795754422704`）且资源管理 5 项通过。`release/latest.json` 已切换至 0.11.12，原指针已备份为同目录 `previous-latest.json`。旧窗口保留运行由用户方便时重启。说明：旧脚本 `test:gallery` 在 `img.decode()` 存在既有懒加载时序竞态，已由 `test:gallery-feed` 9 项覆盖画廊连续浏览与悬浮预览回归。

## 0.11.11 · Layout 编译失败时查看模型正文

- 39 个测试文件、194 项单测和构建通过。候选包为 `release/build-2026-11-23T12-29-27-576Z`。
- 成品的原生工作流侧栏验收 8 项通过。受控直连服务先返回普通文字、再返回破损 JSON 时，处理卡片能切换查看两次原文并复制各自正文。快捷反推的重试遇到 503 时，首次正文仍可查看。原有已编译结果保留，重启可恢复节点失败正文，重新编译成功后清除。见 `test-results/graph-prompt-settings-MvUM13` 的报告和界面截图。本轮使用本机测试服务和合成图。
- 同版成品的原生通用桌面回归 32 项通过，见 `test-results/packaged-1795437001398/results.json`。

## 0.11.10 · 图源缺少大尺寸预览的修正

- 在 0.11.9 的 Safebooru 原生截图中发现有图源仅提供缩略图与原图。最终版本悬浮时用原图生成受限的预览图，列表维持按需取缩略图。真实 Toolkit 的同次测试测得缩略图宽 200 像素，悬浮预览宽 960 像素。继续滚动从 24 张到 48 张，再重开侧栏，搜索、图片与滚动位置恢复。见 `test-results/gallery-feed-live-yLLwBu`。
- 最终包画廊回环 9 项通过。画廊节点滚动定位缩略图后仍能打开悬浮预览，预览在窗口范围内，Esc 仅关闭预览，保留节点的已选输出。见 `test-results/gallery-feed-C3IfgR` 的记录和原生截图。
- 源码 39 文件 194 项单测及构建通过。发布包 `release/build-2026-11-23T11-11-25-852Z`。同版候选的节点侧栏回环 6 项、工作流 20 项和桌面 32 项通过，分别见 `test-results/graph-prompt-settings-iKfOta`、`test-results/workflow-input-1795431866326`、`test-results/packaged-1795432074069`。最后一轮只调整悬浮框的高度上限并重测画廊。真实 DSH Agent 反推记录见下方。一次与打包并行的单测中，模型并发夹具的瞬时峰值低于预期，原样重跑通过。

## 0.11.9 · 尺寸、画布操作、画廊与现有 Skill

- 39 个测试文件、194 项单测及构建通过。原生隐藏窗口的工作流回归 20 项通过，覆盖滚轮、Ctrl 框选、放置与接线、单线断开、空白右键按指针落点、节点键盘菜单、场景及输出尺寸。见 `test-results/workflow-input-1795430473009/results.json`。
- 同一成品的原生桌面通用回归 32 项通过，包括工作区持久化、重启恢复、导出和恢复故障回退。见 `test-results/packaged-1795430473210/results.json`。
- 画廊回环在真实窗口通过 7 项，包括悬浮取预览图、缓存命中、关闭预览、续页去重、失败重试、取消请求、按图源及节点恢复。真实 Toolkit 的 Safebooru 以 `scenery` 从 24 张连续浏览到 48 张，打开悬浮预览，关掉并重开侧栏后仍在原位置。见 `test-results/gallery-feed-EG3slJ/results.json` 和 `test-results/gallery-feed-live-dtmfND` 的记录和原生截图。
- 节点与快速反推共用现有 Skill 引用。成品回环原生界面 6 项覆盖选用 DSH 文件、原文件内容变更即时读取、引用 Layout 样例、切换 WD14、无效草稿重试、项目默认和重开恢复。见 `test-results/graph-prompt-settings-4z7Qfo`。此轮没有执行所选 Skill 中列出的脚本，主文件和可选的 Layout 样例提供给模型。
- 旧包遇到 DSH 上游 503 熔断时显示泛用 `SERVER`。本机桥接已热加载诊断，回归覆盖模型拒绝、服务内容过滤、503 熔断倒计时、上游地址脱敏和临时会话清理。代理恢复后，首轮 Gemini 成功返回文本，但输出仍引用原图。最终包调整 Layout 生成和重试说明后，Gemini 4 Argon 与 Grok 4.7 都经真实 DSH Agent 编译了 Layout，验证未新增 DSH 对话或摘要文件。见 `test-results/graph-prompt-settings-p4KrBU`。使用隔离项目和合成参考图，未执行 ComfyUI 生图。
- 发布包 `release/build-2026-11-23T10-40-18-529Z`。启动指针的原版本备份、打包源码与资源校验分别见构建目录的 `previous-latest.json` 和 `artifact-integrity.json`。

## 0.11.8 · 节点侧栏、MOSS Layout 和 DSH 模型

- 源码单测 39 文件、194 项与构建通过。最终候选包 `release/build-2026-11-23T09-47-19-740Z` 的 6 项侧栏验收通过。用原生隐藏窗口打开旧项目，检测模型、建自定义 Skill、关闭及恢复 WD14、指定 Layout 尺寸、用官方编译器修复无效坐标稿后输出、设置项目默认并从其他节点和右键快捷入口复用，重开确认分别保留。报告及原生截图见 `test-results/graph-prompt-settings-3Cl7A7`。其中 WD14 的启停在回环夹具下核对实际标签调用次数。
- 真实 OpenCode Go 直连的 Grok 4.7、Gemini 4 Argon 都成功走完看图换人并编译成尺寸为 1152 × 768 的 Layout。报告见 `test-results/graph-prompt-settings-9qTMhh/results.json`。该测试使用同版代码的 09:44 候选包，最终编译包调整了侧栏间距和状态文案。
- 获授权后更新 DSH Web profile，在既有 OpenCode Go 提供商下登记 `grok-4.7`、`gemini-4-argon`。原 profile 备份为 `cordis.patch.yml.before-tk-opencode-20261123`，SHA-256 与写入前逐字节匹配。DSH 原进程完成热加载，模型列表同时返回原有 DeepSeek 和新增模型。最终 Canvas 包走 `mode: "agent"`，真实 Grok 和 Gemini 均返回可编译的换人 Layout，重启隔离应用后恢复选项。核对 DSH 会话和会话摘要目录，新增 Canvas 对话文件为零。报告与原生截图见 `test-results/graph-prompt-settings-Ncqsc9`。测试图为合成图，未提交 ComfyUI 生图。
- 同一成品的通用桌面回归 32 项通过，见 `test-results/packaged-1795427369238/results.json`。模型列表回环回归通过，覆盖切换 URL 和密钥、迟到响应、404、空模型列表及手工 ID，见 `test-results/model-picker-1795427599554-5M6o7u/results.json`。
- 最终成品两次真实视觉反推都识别出合成图上的红圆和蓝色方块，在 `test-results/model-picker-1795427368873-5tRZc3/data/ai/jobs` 保留已完成任务与纯文字结果。首次重启后再次检测模型列表超过脚本的 30 秒等待；用独立的原生测试重跑连接检测和重启刷新通过，读取到 OpenCode Go 30 个模型，恢复 Gemini 选择和图片能力标记，见 `test-results/model-picker-1795427599554-aWacW7/results.json`。
- 相邻工作流入口 19 项通过，包括拖放、切换处理方式、三条输入单独断开、选中输出运行、结果复制和角色名查找。见 `test-results/workflow-input-1795427599554/results.json`。成品 64 个代码文件和 1,399 个后端、文档、许可证及其他资源与源码逐字节匹配，详见构建目录 `artifact-integrity.json`。
- 正式启动器读取 `release/latest.json`，本次入口指向 0.11.8。上一版指针逐字节备份在构建目录 `previous-latest.json`。正式工作数据及现有窗口保留，由用户方便时从原启动器重开。DSH 配置已热加载，宿主无需重启。

## 0.11.7 · 画廊连续浏览与恢复

- 侧栏与画廊节点共用按需连续加载。前端记录实际加载页索引、游标和滚动位置，主进程只保存已浏览分页及图片地址元数据，不预抓未浏览页或原图。跨页图片去重，旧请求有实际取消入口，失败续页不吞掉已加载结果，刷新失败也保留旧图。旧版分页记录仍可从原页继续，已浏览页可直接跳转。
- `npm test` 39 文件 192 项通过，构建通过；隐藏原生桌面回归 32 项通过，见 `test-results/desktop-1795366296838`。首次并行单测曾在既有 AI 任务持久化处遇到一次 `rename EPERM`，未改 AI 模块，原样重跑全部通过。
- 新增隐藏原生图库验收 6 项通过，见 `test-results/gallery-feed-rRgbK4/results.json`。实际操作三页滚动得到去重后 70 张，核对失败重试不重复游标请求、刷新失败保留 70 张、已浏览页跳转、来源切换与侧栏重开精确恢复滚动。关闭重开应用后，即使图源发现接口暂时返回 503，已浏览分页不重放搜索请求，缓存图片键仍能经取图接口解码；筛选、未提交草稿、选择均保留。另验证真实 HTTP 请求被新搜索取消、节点停用恢复保留独立搜索与输出。原生截图为同目录 `continuous-gallery.png` 和 `gallery-node-resumed.png`。
- 既有图库完整回归通过，见 `test-results/gallery-1795366721061-wqBj85/results.json`，包括角色提示词接线、右键与双击预览、关闭按钮、快捷反推、筛选、搜索历史、节点与侧栏切换和重启。图库重开现在复用缓存，因此旧测试要求相同搜索至少发两次的断言改为仅发一次。
- 候选成品 `release/build-2026-11-22T17-04-53-505Z` 的新增图库 6 项全部通过，见 `test-results/gallery-feed-8Tz7aA/results.json`。另用同一成品隐藏原生界面，只读访问真实 Safebooru，普通分级关键词 `scenery` 从 24 张续至 48 张；旧图保留、无重复、缩略图解码及侧栏重开位置恢复均通过，见 `test-results/gallery-feed-live-0Ee5hO/results.json` 与原生截图 `real-source-continuous.png`。真实远端结果与回环夹具的失败恢复测试分开记录，其他远端源以及长期超大列表压力未在本轮实测。
- 同一成品隐藏原生通用桌面回归 32 项通过，见 `test-results/packaged-1795367156549/results.json`，包含首次使用、导入、编辑、保存重开、原生关闭、损坏恢复和源文件不变。成品 1,299 项资源、63 个代码文件与源码构建字节比对全部匹配，见构建目录 `artifact-integrity.json`。本轮没有向真实图站提交图片，没有运行 LLM 或 GPU，也没有改动 ComfyUI。缓存仅为分页元数据，图源发现失效时恢复成功不等于完全离线取图。
- 发布入口为 `release/build-2026-11-22T17-04-53-505Z/win-unpacked/TK Prompt Canvas.exe`，`release/latest.json` 定向切换至 0.11.7；旧入口逐字节备份在同目录 `previous-latest.json`，其 SHA-256 为 `17c0f9a2cdf9f65ed2bde0a5254c41ad302f97df295bf598b26a7ab62f61585e`。发布前指针和文档另备份于 `.snapshots/before-gallery-feed-release-20261123`。正式数据与正在使用的 0.11.6 窗口保持原状，由用户方便时关闭后从原启动器重开；没有运行要求可见窗口的旧启动器验收脚本。

## 0.11.6 · 工作流接线换人

- 换人卡共用一套来源解析逻辑。保存的项目无需迁移即可读已有角色选择和连线。单个或多个人物处理结果、文字卡和角色资料均能用作新身份；服装和背景等其他来源保留其参考用途。连线可用可见特征指定目标。按线检查用途与目标变动会更新结果；停用卡退出执行，恢复卡保留配置。
- 最终打包版用合成三人场景、真实 WD14、本机 DSH Agent 和 OpenCode Go `deepseek-v4.1-flash`，点卡片「生成本步词」。两条人物线的接入顺序与画面顺序相反。实际输出把紫发分给左侧黑夹克，把绿发分给右侧红外套，保留中间黄衣人物的棕发和桌边位置。模型首句把三人概括为站立，后文正确写出中间人物坐着，说明姿势文字仍需复核。验收未提交生图。DSH 新增会话文件、摘要缓存均为零。原图、实际结果和隐藏窗口截图见 `test-results/wired-mapping-live-Eep0Za`。
- 最终打包版画廊回归 16 项，另外实测从右侧接入人物节点与画廊原图、直接生成、接入第二条人物词、填写替换对象、复用连线、停用恢复、关闭重开。回环服务核对两条人物词、各自替换对象与 WD14 原图数据送入同一次请求，见 `test-results/gallery-1795281364538-oJTaJo/results.json`。同包工作流回归 19 项通过，见 `test-results/workflow-input-1795281478750/results.json`，桌面回归 32 项通过，见 `test-results/packaged-1795281364606/results.json`。
- 38 文件、189 项单测和构建通过。成品 1,299 项资源与 62 个代码文件校验通过。启动入口已指向 `release/build-2026-11-21T17-15-28-834Z`，旧入口逐字节备份为该目录下的 `previous-latest.json`。正式窗口由用户自行重开。

## 0.11.5 · 画廊原图预览

- 旧版打包窗口复现画廊节点右键「放大查看」无法打开。菜单和预览渲染在画布外，鼠标事件仍沿 React 组件树交给画布，触发了画布的指针捕获。现在画布只接收实际位于画布里的手势，并给悬浮菜单和预览排除 Windows 窗口拖动区域。
- 隐藏成品窗口实测侧栏画廊、项目素材、画廊节点内的在线图与项目素材。用回环服务提供测试图片，核对预览解码的是原图，并通过真实点击验证右键打开、双击、查看当前输出图、点 X 和按 Esc 关闭。画廊回归 16 项通过，包含切换来源与重开，见 `test-results/gallery-1795277792510-hdZ2Pr/results.json`。普通图片引用节点也通过点 X 关闭的回归，工作流输入回归 19 项通过，见 `test-results/workflow-input-1795277792172/results.json`。
- 38 文件、188 项单测和构建通过。打包版桌面回归 32 项通过，见 `test-results/packaged-1795277792269/results.json`。1,299 项资源与 62 个代码文件校验通过。启动入口已更新到 `release/build-2026-11-21T16-15-53-860Z`，旧入口逐字节备份为该目录下的 `previous-latest.json`。正式窗口由用户自行重开。

## 0.11.4 · DSH Agent 临时会话

- DSH 0.2.1-rc.2 的真实宿主通过已登记的 `dsh-tk-canvas-agent` 1.0.0 支持内存会话。测试定位到宿主自定义系统提示需要 `cwd`，由每次 Agent 自己的作用域提供，宿主提示词文件沿用原配置。
- 隐藏成品包用合成图、真实 WD14 和 DSH 的 OpenCode Go `deepseek-v4.1-flash`，实际点「生成本步词」和参考卡右键「快速反推」。两个结果均描述左侧红圆和右侧蓝色图形。正常运行与无效提供商触发的宿主失败结束后，新增会话文件和摘要缓存均为零。报告与截图见 `test-results/dsh-agent-cWHrMm`。共享附件缓存与用量日志沿用 DSH 设置。
- 38 文件、188 项单测与构建通过。单独的插件测试覆盖成功、失败、并发、客户端断开，以及普通 DSH 会话仍走原来的存储。成品包后台桌面回归 32 项通过，报告见 `test-results/packaged-1795272178685/results.json`。包内 1,299 项资源、62 个代码文件和两份 Python 桥接文件与源码一致。正式 AI 设置保持原值。启动入口指向 `release/build-2026-11-21T14-41-19-416Z`，原入口逐字节备份为该目录下的 `previous-latest.json`。

## 0.11.3 · 记住画廊状态和缩略图快捷操作

- 隔离的开发版和成品包从旧版搜索历史读取数据，验证按图源独立恢复搜索草稿、已提交关键词、筛选、页码、滚动位置和节点的输出图。覆盖切换标签与图源、折叠恢复节点、隐藏重开侧栏、关闭再启动，以及图源服务暂时不可达后刷新。旧历史可以直接重搜、逐条删除或按源清空。
- 成品包用真实本机 Toolkit 的 Safebooru、Civitai 和 Danbooru 测试实际取图、全尺寸预览、双语搜索、筛选和恢复。D 站图库切到素材页再返回仍保留关键词、高清壁纸筛选和搜索历史。记录与截图在 `test-results/gallery-live-1795256979733-ORRJ7f`。
- 成品包测试侧栏鼠标右键和 Shift+F10、素材右键、画廊节点的同一反推面板。对未归档的侧栏在线图调用真实本机 WD14，校验视觉请求的原图、WD14 初始标签、默认角色与换人输入。视觉接口由回环测试服务响应，其返回的提示词可查看，项目素材和节点列表保持原值。完整证据在 `test-results/gallery-1795256979758-oul3vu`。
- 38 文件、187 项单测与构建通过。一次并行单测出现已有导入测试的 Windows 临时目录清理竞态，重跑全套通过。成品包后台桌面回归 32 项通过，证据在 `test-results/packaged-1795256979736/results.json`。1,299 项资源和 62 个代码文件与源码一致。正式启动入口指向 `release/build-2026-11-21T10-28-52-988Z`，旧入口逐字节备份在该目录的 `previous-latest.json`。

## 0.11.2 · 检测连接后直接选择模型

- 隐藏的开发版与打包版复用真实 OpenCode Go 静态连接，在模型留空时读取到 31 个实际模型。输入 Grok 后直接选择并保存 `grok-4.7`，仅写入隔离设置。打包版截图和结果见 `test-results/model-picker-1795253539811-qdcNhl`。本轮只查模型列表，未向 Grok 提交图片。
- 打包版回环回归覆盖空模型查询、按名称搜索、API 鉴权、输入类型标签、重复与无效条目、切换 URL 和密钥后的旧响应、404、空列表及手动 ID。结果见 `test-results/model-picker-1795253539811-3esDij/results.json`。首次并行验收共用了毫秒时间戳目录，现改用独立临时目录，并行重跑通过。
- 38 文件、187 项单测和构建通过，后台桌面回归 32 项通过，报告 `test-results/desktop-1795253418029/results.json`。打包版 1,299 项资源、62 个代码文件和两份修改的 Python 文件与源码匹配。启动入口指向 `release/build-2026-11-21T09-30-17-315Z`，旧入口逐字节备份为该目录的 `previous-latest.json`。

## 0.11.1 · 视觉空正文恢复

- 从正式恢复数据库只读提取用户截图中的 834a025d…jpeg 原图、达妮娅身份及原有两条连线，以隔离隐藏窗口操作。修复前用当时的 OpenCode Go / DeepSeek V4.1 Flash 实际得到一次结果，未重现那次上游空正文。截图提示由直连接口空正文错误产生，原失败请求的结束原因未知。
- 修复后开发版和打包版各实跑普通换人卡、快捷换人，共四条真实结果都带 `denia_(wuthering_waves)`。普通卡实际 WD14 返回 `hatsune_miku`，正常保留原图构图、窗口和绿色进度条，输出改用达妮娅身份。普通卡实测用时 43.327 秒和 86.61 秒。结果、截图见 `test-results/live-replacement-1795251712585` 与 `test-results/live-replacement-1795251790132`。
- 独立打包回归覆盖 JSON 空正文并报长度上限（同模型重试时预算 4096→8192）、流式只返回思考（同预算重试一次）、两次空白（显示模型名与原因）、明确内容过滤（直接报告），以及快捷反推设置入口、复制和加入工作流。确认重试保留图片和两种输入、思考内容不会显示为提示词。证据 `test-results/gallery-1795251790083/results.json`。
- 38 文件、187 项单测与构建通过，后台桌面回归 32 项通过，报告 `test-results/desktop-1795251712806/results.json`。候选包 1,299 项资源和 62 个代码文件匹配。发布指向 `release/build-2026-11-21T09-01-52-299Z`，旧入口以 `previous-latest.json` 备份。验收配置和工作流更改都在隔离目录。

## 0.11.0 · 画廊节点、快捷反推与项目默认值

- 画廊节点复用 Toolkit 画廊前后端，增加项目素材入口。包内验收实际点选、预览、分页、换图源与从当前节点接线，确认更换图片保留同一个节点 ID 和既有连线。右键素材直接换人，中文输入「达妮娅」选到 Denia，默认方式和角色可在同面板保存及复用。
- 后台隔离项目使用真实本机 WD14 ONNX 和回环视觉 API 测试服务。断言发出的请求含图片、WD14 标签以及分开的 ORIGINAL_FRAME 和 NEW_IDENTITY，角色标准标签写入可编辑结果。验证复制、按需加入文字节点，和待生成时画布卡片数保持不变。报告及截图在 `test-results/gallery-1795250769290`。联网视觉模型输出内容与 MOSS 出图未纳入本次回归。
- `npm test` 38 文件、187 项通过，构建通过。工作流输入真实指针回归 19 项通过，见 `test-results/workflow-input-1795250447552/results.json`。打包版后台桌面回归 32 项通过，见 `test-results/packaged-1795250769439/results.json`。发布包匹配 1,299 个资源和 62 个代码文件。
- 启动入口指向 `release/build-2026-11-21T08-45-17-727Z`，旧入口备份为该目录的 `previous-latest.json`，与替换前的 SHA-256 一致。正式窗口由用户自行重开。

## 0.10.9 · 可选反推连接与 OpenCode Go 直连

- 现用 TK Toolkit Prompt Agent 的静态直连会发送 `x-opencode-session`。Canvas 的旧实现未带该请求头，并据历史 400 将提供商强制切至桥接。现以独立实现补充该请求头并移除按提供商强制切换。连接设置草稿和检测结果独立于正式配置。
- DSH 宿主回环 3080 关闭。最终包在后台实际运行一次「完整提取」，经 WD14 再用 OpenCode Go 的 `deepseek-v4.1-flash` 看图，正确描述测试图并写回提示词，证据 `test-results/reflection-opencode-1795246008462/results.json`。
- 同包后台实际读取 OpenCode Go 模型目录成功。测试连接、预览桥接、编辑手动连接及关闭面板均不改变配置文件字节，证据 `test-results/vision-connection-options-1795246072427/results.json`。
- `npm test` 38 文件、187 项通过，构建通过。打包校验 1,299 项资源和 62 个代码文件，并单独比对 3 个 Python 连接模块。
- 后台桌面回归 32 项通过，证据 `test-results/packaged-1795245989003/results.json`。启动入口更新至 `release/build-2026-11-21T07-25-44-851Z`，原入口以 `previous-latest.json` 保存在该目录。发布前后正式 AI 配置的 SHA-256 相同，当前正式窗口由用户自行重开。

## 2026-11-21 · 图片反推连接恢复

- 正式 AI 设置使用 `opencode-go` 的 DSH 宿主桥接时，回环 3080 未监听，现用 Python worker 复现 `推理或配置读取失败（ConnectError）`。正式设置只切换传输、提供商和模型至 WorkBuddy 直连 `cn:deepseek-v4.1-flash`。旧设置字节备份 `D:/TK_Prompt_Canvas_Data/ai/settings.json.backup-before-workbuddy-20261121-151114-885`。
- 3080 关闭期间，正式包隐藏窗口使用隔离设置副本，在「完整提取」节点实际通过 WD14 和真实 WorkBuddy，正确识别测试图中间的蓝色方块并写回提示词。证据 `test-results/reflection-workbuddy-1795245164967/results.json`。

## 0.10.8 · 完整生图历史模板

- 选用 2026-11-21 13:56（上海）的原始成功记录 `e6a7273f-d89f-4322-8b18-6d8cc8e91c58`，输出 `2026-11-21/moss_00022_.png`，实读 PNG 为 3680 × 2080。保留 MOSS Base+SFT INT8 Balanced 1.00、原始 LoRA 串 38 条（4 条非零）、原文本编码、负向词、主采样、Spectrum、跳层引导、两段种子、4x-AnimeSharp 模型与 Ultimate SD Upscale 二采放大。
- 最终包后台实测从「读取最近出图」选模板、无需接线预览和确认，向隔离测试服务发送原始 24 节点 API 图、30 节点 ComfyUI 编辑器布局及输出目标 `["49", "116"]`，逐字段相等。另从文字卡「下一步 → 生图」实际提交，差异只有 `8.text`。测试使用既有宿主的实际 `/object_info`，两次 `/prompt` 由测试服务接收。证据 `test-results/history-workflow-1795242526335/results.json`。
- `npm test` 共 38 文件、186 项通过，构建通过。包内 1,299 项资源、62 个代码文件哈希匹配。原有通用文生图流程用同包复测 4 项通过，证据 `test-results/generation-1795242523797/results.json`。
- 同包后台桌面回归 32 项通过，工作流画布回归 19 项通过。证据 `test-results/packaged-1795242955306/results.json` 和 `test-results/workflow-input-1795243025966/results.json`。桌面脚本已按当前界面识别 DSH 桥接就绪和宿主不可用两种实际状态。
- 正式数据目录已安装「完整历史 · moss_00022_.png」。启动入口指向 `release/build-2026-11-21T06-28-00-716Z`，旧入口备份 `previous-latest.json` 经字节哈希核对。正式窗口留给用户自行重开。

## 0.10.7 · 双语联想、分级与图源筛选

- `npm test` 38 文件、185 项通过，`npm run build` 通过。最终包资源 1,299 项、代码 62 项哈希匹配。隐藏打包版桌面回归 32 项，证据 `test-results/packaged-1795238123612/results.json`。同包工作流回归 19 项，证据 `test-results/workflow-input-1795238123587/results.json`。
- 隔离图库验证 9 项，覆盖切换图源后只有一个筛选入口、保留光标两侧标签、四档分级多选请求、排除分级不符结果、组合筛选和重置。证据 `test-results/gallery-1795238123513/results.json`。
- 真实 Toolkit 2.37.0 画廊验证 9 项。多标签中补全「莱瓦汀（明日方舟）」后保留前后标签，直接搜索亦返回标准标签；人物页补全「达妮娅（鸣潮）」。实点「高清壁纸」并核对首张横图超过 400 万像素。实际成功记录 `test-results/gallery-live-1795238292659/results.json`。一次并行在线测试中，中文联想等待超时，独立复测通过。
- 真实宿主另验 Safebooru、Yande.re、Konachan 的安全分级、最低 10 分和评分倒序（各 5 条），Pixiv 全年龄周榜与最低收藏，Civitai 本周收藏排序。D 站分级组合用受控数据确认，在线验证使用普通分级。GIF 是图片筛选，MP4、WebM 和 ZIP 不进入位图画廊。
- 启动入口已指向 `release/build-2026-11-21T05-14-45-293Z`。`previous-latest.json` 与旧入口字节哈希一致，正式窗口由用户自行重开。

## 0.10.6 · 图片反推与节点落点

- 工作流原来把图片直接交给视觉 LLM。现在图片或其裁剪区先跑 WD14，再把标签和图发给 LLM。单测覆盖 WD14 前置、裁剪一致、缓存、完整提取保留角色名、只取构图不传入角色名、缺少模型时显示错误，以及纯文本工作流不需要 WD14。旧图像结果的缓存签名随之更新。
- 打包版使用截图所对应的 832 × 1216 原图与用户当前配置实测。模型 `wd-eva02-tagger-2026-canary.onnx` 在 0.85 角色阈值下返回 `aemeath_(wuthering_waves)`，实际 DeepSeek V4.1 Flash 提示词保留该标签。独立三模型比较里，同图仅 Canary 返回该角色，另外两个本地模型在测试的 0.10 诊断阈值也没有角色候选。该张图约 0.98 是模型分数。证据 `test-results/wd14-graph-original/result.json` 与 `comparison.jsonl`。
- `npm test` 37 文件、181 项通过，`npm run build` 通过。最终包资源 1,299 项、代码 61 项哈希匹配。隐藏打包版生图回归 4 项通过，证据 `test-results/generation-1795202811558/results.json`，使用本地模拟宿主。
- 最终包隐藏窗口通过 19 项工作流测试。实测缩放后从左栏拖到被占用的坐标，首张卡仍按落点放置。多个导入请求分别保留落点。处理卡按指定位置创建、自动接线，Esc 可取消，视口不变。证据 `test-results/workflow-input-1795203037140/results.json`。同轮真实 Toolkit 画廊通过拖图后在指定落点加入引用并接表情卡，证据 `test-results/gallery-live-1795202847805/results.json`。
- 最终包桌面回归 32 项通过，证据 `test-results/packaged-1795203037213/results.json`。启动器已指向 `release/build-2026-11-20T19-29-48-031Z`，旧指针 `previous-latest.json` 经原字节哈希核对。原图实测包和正式包的 WD14、图执行 IPC 与预加载代码逐字节一致。现有正式窗口留待用户自行重开。

## 0.10.5 · Ctrl 框选、拖图用途与画廊搜索

- `npm test` 37 文件、181 项通过，`npm run build` 通过。最终包资源 1,299 项、代码 61 项哈希匹配。
- 打包版隐藏窗口通过 16 项工作流操作。实际 Ctrl 加左键框选两节点，框选不移动视口。拖标题两节点一起移动并保留连线，Delete 批量删除和撤销均通过。右下角尺寸调整及撤销继续通过。证据 `test-results/workflow-input-1795201724229/results.json`。
- 真实 Toolkit 2.37.0：实际从画廊拖入图片，选择参考表情后创建引用卡和表情处理卡。点击加入画布选择换人物后，验证导入图片确实连接到换人物原图。D 站输入「花」出现「花 flower」，输入 `standin` 后按 `standing` 取图并保留原输入。真实证据 `test-results/gallery-live-1795201723999/results.json`，隔离协议证据 `test-results/gallery-1795201723965/results.json`。
- 生图节点协议回归 4 项通过，证据 `test-results/generation-1795201724399/results.json`。本轮验收没有提交 GPU 任务。
- 打包版桌面回归 32 项通过，证据 `test-results/packaged-1795201724292/results.json`。Pixiv 真实联想接口同步确认能返回标签及释义。启动器已指向 `release/build-2026-11-20T19-07-49-872Z`，旧指针由 `previous-latest.json` 保留并核对哈希。正式窗口由用户自行重开。

## 0.10.4 · 节点尺寸、停用和项目画廊

- `npm test` 37 文件、181 项通过，`npm run build` 通过。测试覆盖尺寸与停用字段存盘、停用支线不传旧结果和原图、恢复后下游重新计算。
- 打包版隐藏窗口通过 15 项工作流操作。拖节点右下角改宽高、撤销、点击节点原始位图、用眼睛停用并折叠、Ctrl+M 恢复和保留原线均通过。证据 `test-results/workflow-input-1795200676860/results.json`。
- Toolkit 2.37.0 既有绘世宿主 8188 只读接入。六源均返回实际列表和 HTTP 200 的缩略图。真实打包版完成 Safebooru 搜图、原图预览、只归档、复用同一素材再入画布，并验证 Civitai 切源浏览。证据 `test-results/gallery-live-1795200676560/results.json`。隔离协议样本另外覆盖图源筛选、游标前后翻页及精确原图宽度，证据 `test-results/gallery-1795200676541/results.json`。
- 生图节点协议回归 4 项通过，证据 `test-results/generation-1795200676984/results.json`。使用受控 ComfyUI 模拟服务，没有提交 GPU 任务。最终包资源 1,299 项、代码 61 项哈希匹配。
- 打包版桌面回归 32 项通过，证据 `test-results/packaged-1795200676903/results.json`。启动器已指向 `release/build-2026-11-20T18-50-48-337Z`，旧入口 `previous-latest.json` 经哈希验证。正式窗口留待用户重启。

## 0.10.3 · 画布生图节点、滚轮缩放与单线断开

- `npm test` 37 个文件、180 项通过，`npm run build` 通过。模拟 ComfyUI 请求核对换人结果接文生图时只提交文字，接图生图时确认后才上传原图。也覆盖直接接入原图和图生图缺少原图。
- 最终打包版在隐藏窗口通过 13 项画布操作，实测普通滚轮围绕鼠标缩放、从三路输入中单独断开一条和撤销。证据 `test-results/workflow-input-1795197689291/results.json`。
- 最终打包版在隐藏窗口通过 4 项生图操作，覆盖新建并连接生图卡、选模板、预览、确认后提交及回收 PNG。证据 `test-results/generation-1795197689620/results.json`。该流程使用本地模拟 ComfyUI，本次未运行 MOSS 真机采样。
- 隔离开发版桌面回归通过 32 项。证据 `test-results/desktop-1795197387029/results.json`。最终包资源 1,299 项、代码 59 项哈希匹配。
- 启动器已指向 `release/build-2026-11-20T18-00-13-555Z`。旧入口备份 `previous-latest.json` 经哈希验证，正式窗口留待用户重启。

## 0.10.2 · 处理卡与连线

- `npm test` 37 个文件、180 项通过，`npm run build` 通过。覆盖旧输出卡和处理卡直接输出，后者的换人图生图取原图比例、长边 1536；明确阻止新建原图直入仅接收文字的输出卡。
- `npm run test:workflow-input` 在隔离数据与隐藏打包版窗口通过 11 项。实测同一处理卡切换完整提取、构图、换人，原图连线保持；可选输出创建、点击整卡接线、从输入端反向拖线、在线上右键断开、拖到空白处新建分支、键盘运行与复制。人物卡用隔离双语索引检验中文查询和无图时的姓名、英文名、作品显示。证据 `test-results/workflow-input-1795196210367/results.json`。
- 隐藏打包版 `npm run test:desktop` 32 项通过。证据 `test-results/packaged-1795196209389/results.json`。启动器已指向 0.10.2，原指针保存在候选包旁的 `previous-latest.json` 并校验字节一致。正式窗口未重启。
- `node scripts/verify-package.cjs` 检查资源 1,299 项、代码 59 项，哈希全匹配。外部人物库本轮完成选型、在线样本和档案字段核验，尚未集成外部立绘。详见 [人物库选型](CHARACTER-SOURCES.md)。本轮未请求生图，先前的换角图由对应历史记录证明。

## 0.10.1 · 网页拖图、节点操作与换角

- Electron 45.2.1、Playwright 1.64.1、Chrome x64。Chrome 无界面加载 AITag，实查图库缩略图的 draggable 为 false，作品详情图为 true。对详情图发起鼠标拖动，浏览器实际提供 text/uri-list 和 text/html。Electron 后台单独重放网页拖放数据，实际经本机 Clash 代理取回 CDN 图像。该检查不抢占桌面，也未模拟两个可见 Windows 窗口之间的鼠标拖放。
- 通用网页图像在工作流和场景排版按实际落点导入，保存为可重新打开的 managed 素材。带链接包裹的 HTML 优先读图片地址。拒收只返回网页的链接及内部地址。AITag 公开 CDN 请求使用图库来源地址。需要浏览器会话权限或仅暴露 blob 地址的图片可以使用浏览器「复制图片」与画布 Ctrl+V。
- npm test 共 37 文件、180 项通过，构建通过。npm run test:desktop 通过 32 项。npm run test:workflow-input 在隔离的打包版验证右键、复制节点保留上游、F2、Delete、撤销、键盘菜单、Ctrl+Enter、Ctrl+C 和换角项目重开。
- 达妮娅示例使用本地现有绘世 ComfyUI 8188，把用户原图接入 LoadImage → VAEEncode → KSampler。MOSS Base+SFT Balanced 1.00、原五 LoRA、重绘 0.62、1536 × 880，实际运行无 LoRA 加载警告。图保留俯拍、双手抓外套、柜体分布和湿地砖，加入深色内搭，整体色温变冷，柜门细节经过重绘。交付工程所保存的是已提交的手工校订提示词和实际出图区。

## 0.10.0 · 无限工作流、换人和原图生图

- `npm test` 共 37 文件、180 项通过。覆盖 DAG 环路、缓存失效与保留、旧项目迁移、原图裁剪与延迟上传、确认提交和 LoRA 绑定。 `npm run build` 通过。
- 最终打包版在后台完成桌面回归 32 项，正式启动入口已指向 0.10.0。上一版入口备份与对应版本文件保留。
- 使用正式工程的隔离副本，以其 3 张已存素材和新增的达妮娅外观参考，实际通过隐藏 Electron 窗口完成四图提取、换人改写、组合、双输出、配方复用、复制、保存和重开。视觉和组合运行采用原有 DSH 桥接配置。修改输出画幅与模型描述一致，保持模型提示词原样。原始正式工程在测试前后 SHA-256 相同。
- 实测单图「换人物」能自动建立原图、身份与输出链接。源图锁定默认包括取景、相对位置、姿势、服装和背景。换人提示词以新角色的脸、发型和发饰为替换目标，输出尺寸长边 1536。
- 在绘世现有 ComfyUI 实跑四图纯文本、整图图生图、两种局部遮罩，与一次合回。整图路径有手指和衣褶偏差；手绘遮罩局部重绘有发顶截断。先整图生成再使用羽化遮罩合回解决了截顶，遮罩外精确匹配缩放原图。最终 0.10.0 包另在画布内导入 API 模板、预览、确认并实跑，核对实际采样的原图、提示词、五个 LoRA 和 1136 × 1536 PNG。各图和参数位置见用户交付的 `TK-Prompt-Canvas-实施验收-20261119/验收与用法.md`。

---

# 历史验证 · 0.9.3

## 0.9.3 · 「拦截=0 收入」：格式问题不再作废整份输出

用户指令（原话）：「探查还有没有拦截的隐患，拦截=0收入，错误起码还有参考价值」。

改法：把原来「格式不合预期 → 抛错 → 这一路白跑」的链路换成「能救则救 + 记成可见提示」。具体落点见 `docs/HANDOFF.md` 的 0.9.3 段；核心是新增 `shared/json-salvage.ts`（截断/围栏/前后说明文字都能救）、`normalizeAiDescription()`（坐标、结构残留、超长、标签串、中文只记 issue），`electron/ai.ts` 的 `parse()` 补齐缺 nodeId、跳过未知/重复 nodeId、`finish !== "stop"` 记提示、单来源只回整图摘要时把 caption 落到该节点；`backend/worker.py` 与 `backend/bridge.py` 不再因为 `finish != stop` 或结束帧缺失丢掉已经收到的正文。

本轮实测（全部真实执行）：

| 项目           | 命令                                                                     | 结果                                                  |
| -------------- | ------------------------------------------------------------------------ | ----------------------------------------------------- |
| 类型检查       | `npx tsc --noEmit -p tsconfig.json` / `-p tsconfig.electron.json`        | 均 exit 0                                             |
| 构建           | `npm run build`                                                          | 通过（仅 chunk 体积提示）                             |
| 单元           | `npx vitest run`                                                         | **36 文件 / 170 项通过**                              |
| 格式           | `npx prettier --check`                                                   | 通过                                                  |
| 成品桌面回归   | `TK_CANVAS_TEST_EXE=<0.9.3> npm run test:desktop`                        | **32 项 PASS**（`.cache/desktop-093d.log`）           |
| 成品人物库回归 | `npm run test:characters`                                                | **8 项 PASS**（`.cache/char-093b.log`）               |
| 包完整性       | `node scripts/verify-package.cjs release/build-2026-11-04T13-07-43-641Z` | resources 1299 / codeFiles 57 / **allMatch true**     |
| 真实数据直播   | `TK_LIVE_TRANSPORT=bridge node scripts/verify-live.cjs`                  | 7/7 完成、7/7 英文 Layout、几何不变（见下文警告证据） |

本轮验证边界（不 pretend）：

- 新增的「已自动修正」面板（`PromptDock.tsx`）没有独立的自动化断言：要触发它必须先让真实模型返回一份「可救的坏输出」，靠桩数据测不到渲染路径，所以只做人工可见性检查。
- `backend/worker.py` 里 `finish != 'stop'` 的放行靠代码审查与 `tests/ai-retry.test.ts` 的截断场景覆盖；没有单独发一次被 `max_tokens` 截断的真实请求去复现。
- 语义正确性仍未验证：这些改动只保证「不丢」，不保证「描述准确」。
- 成品桌面回归连跑 4 次里有 2 次撞到与本改动无关的偶发超时（一次「水平切割」按钮在点击前被重渲染、一次未被并发占用时的 `switch-workbuddy` 未及时出现），单独复跑均 32/32 通过；这两个 flake 已记录，未用重试掩盖。

---

# 历史 · 0.9.2

0.9.1 只修一个实际缺陷：**人物库滚轮浏览导致整窗黑屏**。用户报告「鼠标滚轮浏览人物卡片，整个 UI 直接完全黑屏」，并怀疑是三万多张卡片同时加载所致。

根因与卡片数量无关。`src/components/CharacterBrowser.tsx` 的滚动监听写成了
`onScroll={(e) => setView((v) => ({ ...v, top: e.currentTarget.scrollTop }))}`——
`setView` 的 updater 由 React 在下一帧渲染时才执行，那时 `e.currentTarget` 已被置空，读 `.scrollTop` 抛 `TypeError: Cannot read properties of null (reading 'scrollTop')`。工程里没有 ErrorBoundary，React 19 在渲染期抛错会卸载整棵根，于是整个界面黑屏，而不是局部报错。素材页（`AssetBrowser.tsx:139`）与物件页（`ObjectBrowser.tsx:187`）都是先 `const top = e.currentTarget.scrollTop` 再 setState，写法正确，只有人物库这一处错。

隐藏窗口探针证据（`.cache/probe-character-scroll.cjs`，真实 36,488 人物索引 `E:/claude program/ComfyUI-Anima-Batch-LoRA/anima_animadex.json.gz`）：修复前一次滚轮后 `#root` 子节点 1→0、`.character-card` 8→0、`crashes []`、`navs []`、窗口仍 `destroyed:false`（排除 GPU 崩溃与页面重载）；修复后 60 次滚轮保持 root 1 子节点、8 张卡、滚动位置生效、零 pageerror。「三万张同时加载」不成立：本地索引分页 `slice(offset, offset+limit)` 每次 40 条、虚拟列表只渲染 8 张卡；预览缓存是 297×445 PNG。

修复为「先在事件里取值，再 `setView((v)=>({ ...v, top }))`」，并补了一条隐藏窗口回归（滚轮 60 次后断言 React 根仍有子节点、卡片仍存在、滚动真的生效、无 pageerror），防止再次整窗卸载。

## 0.9.2 · 创作「莫名被拦截」修复

现象（用户截图与任务文件）：创作 3 个区域、进度 1/3，报「Kisaki (Blue Archive)：创作模型未返回英文区域描述，请重新扩写；中文文字应放在 text 字段」。取证 `D:/TK_Prompt_Canvas_Data/ai/jobs/13d57acf-9d3d-43d8-88dc-2cdc6334c691.json`：`create` 任务 2 个 item、1 个失败，失败请求 `nodeIds:["3707f58a-6f9d-4ee2-ab61-e106cd182cea"]`；同任务成功 item 的 `text` 已经是「今天也要加油……先吃点心吧！」，说明画布中文本来就走 `text` 字段，被拒的是 `description` 里混进来的中文整句。

改法：`shared/prompt-output.ts` 新增 `separateCjk()` 与 `hasCjk()`，按句（`。！？.!?` 与换行）切开，把含中日文的片段摘出来、英文部分保留；创作（`shared/creation.ts`）与反推 Layout（`electron/ai.ts`）都走同一个 helper。中文片段追加进 `text`（不覆盖已有文字，上限 4000 字），并在结果项标记 `repaired`。只有**整段都没有英文**时才报错，文案说明该怎么改。这样「重复重试同一份输出」的死循环消失，同时英文描述的质量门（MOSS Layout 要求英文）没有被放宽。

验证：`tests/creation.test.ts` 追加 6 项断言（中文整句移入 text、已有 text 追加不覆盖、全中文报「没有英文内容」、纯英文 `repaired` 为假、无句号也能整块摘出、`hasCjk("キサキ")` 为真），全量 `npx vitest run` **35 文件 / 162 项通过**；`tsc --noEmit` 双工程通过；`npm run build` 通过；正式包 `release/build-2026-11-04T10-57-31-986Z/win-unpacked` 上真实数据直播（bridge + opencode-go，7 张图）**7/7 完成、7/7 英文 Layout**，`skill` 为 `canvas-skills/4`、来源含 `moss-image-prompt-enhancer` 与 `moss-layout-reference`。

边界：这次的拆分只处理「中文混进英文描述」这一种；如果模型整段只给标签串或空描述，仍按原规则拒收。反推里被移出的中文会写进区域 `text` 字段，界面上以文字元素显示，不参与英文 Layout caption。

| 检查                      | 实际结果                                                                              | 证据                                                   |
| ------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| 单元 / 类型 / 构建        | 35 文件 / 157 项通过，`tsc` 双工程与 Vite 通过                                        | npx vitest run                                         |
| 源码隐藏桌面通用回归      | 32 项通过                                                                             | .cache/desktop-091.log                                 |
| 源码真实人物 / 查库 / LLM | 8 项通过（新增「Wheel scrolling the 36k character list keeps the whole UI mounted」） | .cache/characters-after-fix.log                        |
| 成品包内容一致性          | 1,299 个资源文件、56 个编译文件逐字节一致                                             | build-2026-11-04T09-51-59-951Z/artifact-integrity.json |
| 成品 exe / asar           | `e576636f…` / `564b7b5f…`，目录 645,911,194 字节                                      | 本轮命令输出                                           |

修复前同一探针是在**成品 0.9.0 包**上跑的，修复后源码与成品都要能通过；`scripts/test-capture.cjs` 也改成按窗口真实可见性选择原生抓图，不再依赖脚本自身 `process.env`（打包场景下曾退回 `page.screenshot` 并 30s 超时）。

## 历史 · 0.9.0

Windows 成品已通过：隐藏桌面 32、真实人物 7、画布尺寸 3、后台窗口 1 项。成品目录 `release/build-2026-11-04T08-36-09-023Z`；全部 56 个编译文件与 1,299 个物件资源文件逐项一致。验收时正式 0.8.0 窗口保持运行，发布不自动重启。

本轮实现人物素材库拖放、Danbooru 优先的角色查证、复用 DSH 搜索池、独立文生图构图描述及画布边缘拖动尺寸。接口、来源及内容准确性边界见 [RELEASE-0.9.0.md](RELEASE-0.9.0.md)。未修改原 TK、Anima 或 ComfyUI，未重启、显示或激活正式窗口。

| 检查                   | 实际结果                                                                                                  | 证据                                                     |
| ---------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| 最终单元 / 类型 / 构建 | 35 文件 / 157 项通过，TypeScript 与 Vite 通过                                                             | test-results/final-unit-0.9.0.log、final-build-0.9.0.log |
| 隐藏桌面通用回归       | 32 项通过                                                                                                 | desktop-1793780754836                                    |
| 真实人物 / 查库 / LLM  | 7 项通过；真实复杂漫画与实际 WD14 / OpenCode；“鸣潮的达妮娅”走真实 DSH 搜索再核实 Danbooru                | characters-real-1793780525661                            |
| 画布尺寸               | 3 项通过；拖动、撤销重做、MOSS 尺寸、实际 PNG 像素、保存重开                                              | canvas-resize-1793779888638                              |
| 不占前台               | visible / focused / focusable 均 false                                                                    | background-1793779882501                                 |
| Windows 成品           | 发布前再次运行隐藏包内测试并逐字节核验；实际明细见所选 build 的 acceptance.json / artifact-integrity.json | release/latest.json 指定的 build                         |

schema 6；v1–v5 首次保存前生成并校验 `.before-v6-*` 备份。中文别名、标准角色标签和资料来源持久化。运行中的旧版窗口留给用户方便时自行关闭重开，不在后台擅自迁移正式数据。当前用户要求不占前台，因此本轮不运行显示原生窗口的启动器交互测试，仅核验发布指针、固定启动器及快捷方式目标。

模型内容与程序绑定分开验收：实际局部换人保留了 39 个 WD14 初始词，最终词保留 `denia_(wuthering_waves)`；局部写回未扩散到其他框。首轮模型有手部归属错误，改进提醒后能分别描述人物，但栏杆朝向和被遮挡手臂仍需人工核对。没有把请求成功记成视觉完全准确；本轮没有新发 GPU 生图，既有严格布局限制继续保留。

## 历史 · 0.8.0

本轮明细见 [RELEASE-0.8.0.md](RELEASE-0.8.0.md)。148 单元、源码桌面32、资源8、真实 PNG 全量审计1,281、真实复杂画布 / 角色查库 / OpenCode 创作 / Portal 共4个核心验收通过。修复了真实测试发现的标准角色标签与 Portal 主题问题后重跑；包内验证以新 build/acceptance.json 为准。

ComfyUI 两次真实生成保留原 Merge、完整 LoRA 和 Spectrum，均成功且人物/香蕉有位置响应；其他物件位置和尺寸并不严格还原，效果验收未完全通过。完整报告、API 图、图片和摘要在 `test-results/layout-diagnosis-1793774795395`，未修改宿主工作流文件。

## 历史 · 0.7.1

## 0.7.1 官方 Skill / 精确角色标签 / 真正可点击的完整 Layout · 2026-11-04

用户指出的三个实际错误已分别修复，不能用旧 0.7 的 DOM 测试结论覆盖：全局 header 拖动样式吞掉底栏点击；最终描述只写英文姓名而未保留精确角色 token；自定义处理预设被错误标为官方 Skill。职责与来源见 [RESULTS-0.7.1.md](RESULTS-0.7.1.md)。修改前 166 文件校验备份在 `.snapshots/canonical-layout-1793767748495/manifest.json`。

正式包：`release/build-2026-11-04T05-04-28-952Z/win-unpacked`，固定根启动器、cmd、桌面快捷方式均经 latest 指向 0.7.1。旧 0.7.0 包保留；切换前 manifest 字节备份为本 build 的 `previous-latest.json`。51 个 desktop/dist 编译文件和四个官方源文件与包内逐字节/哈希相同，证据 artifact-integrity.json。

| 检查                                           | 实际结果                                                                                                             | 证据                                       |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| 单元 / 类型 / 构建 / 格式                      | 30 文件 / 144 项、双侧 TypeScript、Vite、format:check 均通过                                                         | 本轮命令输出                               |
| Skill 原文一致性                               | check:skills 通过；主文件与 Layout 完整进入实际模型调用消息                                                          | tests/ai.test.ts、tests/ai-presets.test.ts |
| 正式三图的隔离副本                             | 4 项；精确角色、原生 no-drag 样式、结果切换、实际剪贴板、单图编辑隔离、保存重开；TS 输出与原装官方 Python 编译器相同 | canonical-layout-1793768715802             |
| 包内桌面                                       | 32 项通过                                                                                                            | packaged-1793768715790                     |
| 真实复杂漫画 + 真实 CPU WD14 + OpenCode bridge | 8 项通过；6 目标、局部初始词、仅 WD14 零 LLM、实际模型、保留与编辑、复制、撤销重做和重开                             | direct-real-1793768765213                  |
| 三条实际启动链                                 | 根 exe、cmd、桌面 .lnk 均通过                                                                                        | launcher-1793768868031                     |

复杂漫画额外使用真实编辑入口，为女孩区域人工确认 hoshino_(blue_archive)，再发给实际 LLM。仅该区域的最终描述及标签保留标准 token，其他区域没有串入此身份。这不是宣称 WD14 自动识别了该角色，也不是通过生成验证了换角外观。原始模型结果和真实截图单独保留；视觉描述准确性不能等同于请求成功。另一次开发验证 `direct-real-1793768489974` 的 7 项也通过；前一次失败停留在完整视图，验收脚本已显式选择图片结果页后检查初始编辑框，没有把切换视图误记为推理失败。

skill-check 扫描两份 Skill，0 error、1 warning：官方 description 使用 Use for 而非工具偏好的 Use when。保留官方原文，不为消除风格警告改写上游文件。其安全扫描报告 0 findings，不能据此宣称全面安全审核完成。

正式桌面已实际切换：先创建并逐字节验证 16 文件备份 `D:\TK_Prompt_Canvas_Data\.backups\before-0.7.1-1793769276515`。旧窗口显示已保存，用正常 Alt+F4 退出；不强杀。从固定根 exe 启动后，sky 选中实际 0.7.1 子窗口 9050340，确认 119 素材 / 3 对象。原生点击完整提示词后，正式编辑区显示完整 Layout 和 columbina_(genshin_impact)、hikari_(blue_archive)、nozomi_(blue_archive)。原生打开 OpenMOSS 查看窗，确认 SKILL.md 与 layout.md 的上游提交、完整哈希和原文展开入口。查看窗保留打开供用户核对。

正式 recovery 和实际已保存项目的 id、assets、nodes、regions、entities、canvas、prompt 与备份一致；13 个设置/任务文件字节哈希不变。只通过派生显示恢复旧描述的角色标准写法，没有批量改写正式内容，也没有对正式图启动模型或生成。当前正式三图输出另以官方 Python 编译器复核。完整结论在本 build 的 acceptance.json。

本轮 sky 正常输入已可用：先激活目标、用带截图的当前状态提供坐标几何，操作后等渲染再重取；不把一次即时快照的旧 accessibility 树当失败。嵌套 HTML 模态层会挡住标题栏按钮；正常 Alt+F4 关闭窗口有效。历史 GetCursorPos 拒绝访问记录仍保留在下文，不再作为本轮未验证的借口。

# 运行验证记录 · 0.7.0

## 0.7.0 直接反推结果 · 2026-11-04

本版取消反推候选审核；底栏是真实画布缩略图、可编辑 WD14 初始标签与 LLM 最终描述、实时完整 MOSS。右侧建议/参数与图层是两个独立侧栏。没有公共风格或必填全局构图。诊断只占工具行计数，点击详情最高 260px。

源码：29 文件、140 单元通过，双侧 TypeScript / Vite build 与 format:check 通过。修改前 165 文件校验备份见 `.snapshots/direct-results-1793735328865/manifest.json`；移除的旧 ai-apply 编译残留也单独备份。项目 schema 5，旧文件首次写入前留完整字节备份，源图与原 TK / Anima 项目不改。

真实复杂图首次成功记录：`test-results/direct-real-1793736601056`。输入是已有真实漫画、文具设定和人物/羊插画的审阅项目，3 来源 / 5 视图 / 32 区域；实际反推选择漫画整格及 5 个子区，6 目标使用真实 CPU WD14 与 OpenCode `deepseek-v4.1-flash`，经已有 DSH bridge 0.2.4，一来源一视觉调用。7 项检查通过：模型选择、WD14-only 零 LLM、最终自动写回、标签保留、缩略图与编辑、撤销/重做无轮询重放、原生保存重开。

实际发现并修复：OpenCode 返回被截断的 UUID 导致结果无法匹配；改用请求内短编号精确映射。缩略图背景大框拦住人物小框；改为大区域先绘制、小区域后绘制。连接设置串行保存与模型列表异步落定修复已选模型被旧响应覆盖。初始词与最终词分别持久化，初始词人工修改会用于下次 LLM。

内容复核独立于绑定检查：男角色脸部被贴纸遮挡，模型仍写 closed eyes；女孩发饰等细节也有不确定或误描述。原始模型输出保留在 `actual-model-job.json`，不能将请求成功记为全内容准确。脚本之后手动修改粉发、眼色及 local_edit_marker 是验证编辑/区域隔离的输入，不是宣称原漫画人物如此。

包候选 `release/build-2026-11-03T20-14-33-779Z/win-unpacked` 已实跑以下回归；最新发布与正式数据升级另记于本节后续：

| 检查                                            | 结果  | test-results 下证据      |
| ----------------------------------------------- | ----- | ------------------------ |
| 桌面编辑 / 拖动 / 框选 / 切割 / 保存重开        | 32 项 | packaged-1793736893643   |
| 真实漫画、局部 CPU WD14、受控视觉协议的区域绑定 | 9 项  | regions-1793736988481    |
| 递归导入 / 终止 / 素材右键 / 拖入 bbox / 物件库 | 8 项  | resources-1793737115601  |
| 隔离 ComfyUI 协议预览 / 确认 / 回收 / 撤销      | 3 项  | generation-1793737163199 |

生成协议通过不代表用户宿主真实出图。本轮没有启动其他 ComfyUI 主实例。

### 0.7 正式发布及兼容验证

最终发布目录为 `release/build-2026-11-03T20-23-58-457Z/win-unpacked`，`latest.json` 已切换到 0.7.0，原文保存在同 build 的 `previous-latest.json`。50 个 desktop/dist 文件逐字节等于本机产物，也与上表已回归候选的对应文件一致；删除了旧审核模块的无用编译残留。包的 README、许可和 docs 在校验时均与源文件一致。

- exe SHA256：`fcdfc907167ad62e17f615ebb7c3eac8b256bed7a61c3f6fbcfa0f94a54653fa`。
- app.asar SHA256：`96734d7cfff7cfcce1e389e0ff1a4967ded7dec2f9511bd58d168bc0d6e95dc1`。
- 最终包真实 WD14 / OpenCode 7 项通过：`direct-real-1793737452279`；6 个目标初始/最终分别保存，实际界面 footer 0.7.0。
- 最终包桌面 32 项：`packaged-1793737667672`；Agent 3 项：`agent-1793737560822`；根 exe / cmd / 桌面快捷方式实际启动 3 项：`launcher-1793737630381`。140 单元和 format:check 再次通过。
- 正式数据副本兼容 4 项：`legacy-results-1793737794594`。旧 3 图未应用的完成任务自动恢复出 WD14 初始词与最终描述，119 素材和所有几何不变；真实底栏可选、可编辑。副本原生保存重开，recovery 和 saved project 的原始 SQLite user_version 均从 4 升为 5，`.before-v5-*` 与原文件摘要一致。没有为此重新请求模型。

发布时正式数据及实际项目的 15 文件逐字节备份：`D:\TK_Prompt_Canvas_Data\.backups\before-direct-results-v5-1793737720834\manifest.json`。当时旧正式窗口仍在运行，Computer Use 恢复其最小化窗口时 `GetCursorPos failed: 拒绝访问 (0x80070005)`，刷新绑定后仍最小化，已停止输入并请用户正常保存/关闭；上项最初 schema5 验收仅发生在隔离副本。未强杀窗口，未直接改写正式 SQLite。

04:27 附近连接复测：ComfyUI `127.0.0.1:8188/system_stats` 直连仍 WinError10061；Animadex 官方搜索经指定 7890 代理仍 HTTP403，无外网直连回退。当前包真实模型仍会把漫画脸部笑脸贴纸写成纸袋，另有头饰等不确定细节，内容准确性仍需直接编辑；这些不是 bbox 绑定错乱。

### 用户关闭旧窗口后的正式升级复验

2026-11-04 用户回复已保存关闭后，list_windows 确认旧窗口消失；再做 15 文件字节校验备份 `D:\TK_Prompt_Canvas_Data\.backups\before-formal-open-v5-1793765835051`，两个旧 SQLite integrity_check 均为 ok。从固定根 exe 启动，实际新窗口路径对应最终0.7包，accessibility 确认 footer 0.7.0、119素材、3对象、独立侧栏与三个 WD 结果标记。

历史未应用任务自动恢复3图结果，初始标签数分别49/52/71，最终描述长度745/709/989，最终标签49/54/71。正式 recovery 和 `C:\Users\Administrator\Pictures\TK画布\未命名画布.tkcanvas` 已由应用自动保存，原始 SQLite user_version 和文档 schemaVersion 均为5；完整性正常。逐字段核对：项目ID/名称、画布、119素材、所有几何、身份、旧全局字段与区域完全保留，只新增或更新 description、tags、analysis、layoutLabel。连接配置与全部10个既有任务文件字节不变，未发起新模型请求。

两份 `.before-v5-*` 各自 SHA256 等于本次备份中的原文件；完整核查记录保存在正式 build 的 `formal-upgrade-1793765835051.json`。正式窗口保留运行。原生鼠标及 Ctrl S 输入仍报 GetCursorPos 拒绝访问，因此不宣称此轮额外原生点击编辑或 Ctrl S 成功；保存结论来自实际自动保存后的两份数据库和备份，不将控制接口故障视为应用启动失败。包内原生编辑回归证据仍为上面的32项及真实图7项。

---

## 0.6.0 区域工作台 · 2026-11-04

最新源码回归：28 文件 132 单元通过；双侧 TypeScript 与 Vite build 通过。原生桌面 32 项（`test-results/desktop-1793728296926`）、区域 9 项（`regions-1793728297037`）、素材 8 项（`resources-1793728054955`）通过。测试目录隔离，普通回归夹具只验程序；区域测试额外使用真实 CPU WD14，不将协议假数据当内容效果验收。

真实复杂图片证据在 `test-results/real-regions-1793727850999`：

- `sources.json`：3 个实际来源路径及摘要；漫画只截取已有真实图上方 65%，原图不改。设定图有真实人物及大量文具，插画有多人/动物/背景面孔。五个放置视图包含漫画不同格、同源不同裁剪、旋转与叠图。
- `discovery-job.json`：真实 WD14→真实 WorkBuddy `cn:hy4-preview-f`，3 来源完成，32 个区域候选。源图内容、候选局部框、画布变换及 canonical MOSS 校验通过，原图摘要不变。
- `review-*.png` / `actual-complex-workspace.png`：逐框和实际 UI 截图。人工内容复核发现人物框偏窄、笔组合并、打火机边界偏移；漫画角/额饰描述缺证据，背景脸误带 no_humans。已记入 results.json 的 contentFindings。**程序映射通过，模型精准识别尚不能判全通过**；支持审核改框、删错词、改描述。
- `actual-targeted-guidance.png` / `actual-replacement-review.png` / `gui-results.json`：实际只读 Anima 索引查“星野”及多版本候选；选 Blue Archive 后真实 WD14＋视觉仅改目标女孩，另外 31 个区域不变，衣服姿态保留，Undo/Redo 通过。更换生成提示词，没有声称原图已经改变。

01:49 实际 ComfyUI `127.0.0.1:8188` 连接拒绝，Animadex 经指定代理为 403。本地角色库可用。尚未完成当前实际 ComfyUI 生成验证，不启动其他主实例。真实请求成功不等于内容准确，协议生成不等于真实出图。

源码前置备份 `.snapshots/regions-20261104-005943/manifest.json` 已逐文件校验。schema 4 迁移保留旧文件备份；源图、原 TK 打标器与 Anima 项目不修改。

### 正式 Windows 包与真实复验

已发布 `release/build-2026-11-03T18-01-59-724Z/win-unpacked`，固定根 exe、cmd 与桌面快捷方式均指向 0.6.0。发布指针原文保存在同 build 的 `previous-latest.json`；旧包完整保留。包内 48 个 desktop/dist 文件与构建产物逐字节一致，摘要清单为 `verified-content.json`。

- exe SHA256：`f52b824c8c96215ea5e6781f5bef1338f88a380de8446948386ce028d9631b67`。
- app.asar SHA256：`1f6ecf8730c6682f771dbfde862410d388daee1789766a1401df85fbc86a76fc`。
- 最终 build / format:check 通过；132 单元通过。Vite 仍提示主 JS 大于 500kB，属于体积提示。

以下均运行实际包内 exe，测试数据独立：

| 检查                                                      | 结果      | 证据目录（test-results 下）           |
| --------------------------------------------------------- | --------- | ------------------------------------- |
| 原生桌面回归                                              | 32 项通过 | packaged-1793728933264                |
| 区域回归，含实际修改候选 bbox 再应用、保存重开            | 9 项通过  | regions-1793728977896                 |
| 资源导入/终止/菜单/物件库                                 | 8 项通过  | resources-1793729055603               |
| Agent HTTP 审核、直接执行开关、快照与状态                 | 3 项通过  | agent-1793729091361                   |
| 隔离 ComfyUI 协议确认提交/回收/撤销                       | 3 项通过  | generation-1793729072077              |
| 固定 exe / cmd / 桌面快捷方式三条实际启动链               | 3 项通过  | launcher-1793729152058                |
| 真实漫画、只读中文库查角色、真实 WD14＋VLM 定向替换及撤销 | 4 项通过  | real-workspace-packaged-1793728858084 |
| 真实结果人工修文/扩框、原生保存重开、完整 MOSS            | 3 项通过  | 同上 human-review.json                |

包内真实换角复测：已移除旧 grey_hair / horns / forehead_jewel，保留原校服、坐姿，其他 31 区域不变。但该次自然语言把库里的蓝黄异色瞳写成粉黄，尽管标签正确。**这属于模型内容错误，未计为效果通过。** 人工在真实 UI 将眼色修为 blue/yellow，并扩展女孩左框到源图 X=8%、宽=64%，覆盖伸出的前臂；原生保存重启后内容、坐标和身份一致，其他区域未改。

审阅项目：`real-workspace-packaged-1793728858084/reviewed-complex.tkcanvas`；对应正式输出 `reviewed-complete-moss.txt`，截图 `actual-reviewed-workspace.png`。原模型候选和审阅前数据库独立保留。其他已记录的边界偏差/描述错误仍需人工审阅，这不是所有框的精度通过证明。

正式入口实际启动后，Windows accessibility 确认 0.6.0、119 素材、7 对象恢复；通过正常 Ctrl S 完成当前项目保存。正式 recovery 与 `C:\Users\Administrator\Pictures\TK画布\未命名画布.tkcanvas` 均为 schema 4，自动迁移备份与升级前原文件字节一致，项目 ID、名字、画布、素材、对象、Entity、提示词完全保留。额外的升级前备份位于 `D:\TK_Prompt_Canvas_Data\.backups\before-regions-v4-1793729045288`。只读本地 Anima 角色库已连接到正式 Canvas 设置；不改外部索引或插件。正式窗口保留运行，验收项目未替换原工作区。

---

2026-11-03，Windows build 22631。先单元与构建、再真实 Electron 窗口，正式包独立复验。自动化每次使用 test-results 下隔离数据，源图 SHA256 不变；实际宿主只读，生成协议发送到隔离服务器。

最新核查见下方「0.5.6 Codex 接管核查」；其后保留历史记录。不要把旧版桌面验收当成本次验收。

## 0.5.6 Codex 接管核查 · 2026-11-04

- `npm.cmd test`：25 文件、119 测试通过，00:20:31 开始，2.73 秒，exit 0。
- `node.exe node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` 与 `-p tsconfig.electron.json`：均 exit 0。
- 只读复核 DSH 已有真实任务 `.cache/live-data/ai/jobs/16ee49d2-093d-47c4-93e6-1d4b77935fc7.json`：`completed`，done/total 7/7，items 7，summaries 7，failures 0；7 个 request 均 completed，未记录 retry/repair。`.cache/live-056b.log` 记录 `LANG 7/7 english`、`SCENE UNCHANGED YES`。Codex 没有重发这次任务。
- 当前包为 `release/build-2026-11-03T16-14-13-555Z/win-unpacked`，exe SHA256 `ccfaec6473559573792aa834bcb95188cd8b1dc2a2d6123eeb17537e606380a3`，app.asar SHA256 `5658476ade2cf8a20b1407a3c307b74233ad4300d4f61fb73fc245e9ca6954b0`。已独立校验哈希；未逐文件对比源文件与包，文件时间先后不构成等价证明。
- 本轮没有重新运行 build、打包、桌面或九组回归。旧 31 项桌面检查、0.5.2 的 68 项回归不能归入 0.5.6。
- 单次真实任务通过只证明该批次链路可用，不证明角色识别准确率、词条不丢失、并发问题根因或中文输出已稳定解决。当前候选 tags 不写入节点；原 Prompt Agent 的返回后身份名称保留处理也未在 Canvas 对应链路中实现。

完整证据边界及后续范围见 [接管记录](HANDOFF-2026-11-04-WD14-Codex.md)。

## 0.5.2 源码与正式包验收

2026-11-03。0.5.2 只改 AI 连接层：新增「DSH 宿主桥接」传输（`transport: "api" | "bridge"`），让 `opencode-go` 这类**只接受编码 Agent 会话协议**的提供商也能做画布描述；界面给出连接方式选择、桥接就绪状态与一键切换。

单元与静态检查：

- `npx vitest run` → **27 套件 / 92 测试全过，0 失败**（`.cache/unit-0.5.2.json`）。新增 `tests/ai-bridge.test.ts` 4 项：假桥服务覆盖 status / models / SSE 成功、401、错误帧、缺结束帧；非回环地址与空图片被拒；真实 `AiService` 走桥时发出**两张图**（完整来源 + 碎片联系表，均 `image/jpeg`）、`system` 含 `只返回 JSON`、`prompt` 含「同源不代表同身份」，且首调用失败后本机重试成功记 `requests[0].retry===1`。
- `npx tsc --noEmit -p tsconfig.json`、`-p tsconfig.electron.json`、`npm run build`、`npm run format:check`、`npm run check:skills`（生成物与当前 skill 一致）、`npm run lint:skills`（`skill-check` 0 error 0 warning）全部通过。

正式包（`release/build-2026-11-03T10-58-15-471Z/win-unpacked`，`release/latest.json` 已指向它）：

- exe sha256 `22b8617b28ecbd1674dd25e385e5b29f83c4726fd8b41770ff2b40aa202024b5`，app.asar sha256 `983e31a3fb22f6b7489688d6df0dc0172f63b01561d1b445778de475bfed2f2e`，目录 616240586 字节（README 与 docs 同步进 resources 后重测）。
- 逐组结果（`TK_CANVAS_TEST_EXE` 指向上面 exe）：desktop **31**（`test-results/packaged-1793703844936`）、resources 8（`resources-1793703521985`）、agent 3（`agent-1793703633597`）、ai 3（`ai-1793703976424`）、generation 3（`generation-1793703640195`）、complex 3（`complex-1793703999284`）、workbench 9（`workbench-1793703863505`）、launcher 3（`launcher-1793703694800`）、integrations **5/6**。**68 项通过（integrations 5/6）。**
- desktop 新增第 31 项断言：「连接方式」下拉只有 `api`/`bridge` 两个值；切到 `bridge` 后 `bridge-status` 要么列出宿主真实提供商（含 `opencode-go`），要么写明未就绪原因；再切回 `api` 不报错。

真实数据直播（`scripts/verify-live.cjs`，`TK_LIVE_DATA=.cache/live-data` 为正式数据副本，14MB）：

- `TK_LIVE_TRANSPORT=bridge`：`TRANSPORT bridge`、`BRIDGE DSH 桥接就绪 · v0.2.4 · 10 个提供商；图片经本机宿主转发，不新建会话。`、`SETTINGS dsh / opencode-go`、`NO WARNING`、模型仅 `DeepSeek V4.1 Flash`、`CONNECTION OK`、`JOB {"status":"completed","total":7,"items":7,"failures":[]}`、`SCENE UNCHANGED YES`。首条描述为完整中文段落（帽饰、披风束带、短袜、教室光线均有描述）。

限制与未通过项：

- `integrations` 第 6 项（`lora-card`，真实 Toolkit LoRA 列表）**超时失败**：该项依赖本机 Toolkit/绘世宿主提供 LoRA 索引，当前宿主未提供。同一 0.5.1 包 `release/build-2026-11-03T10-53-03-150Z` 上**复现同样失败**，因此不是 0.5.2 引入的回归；未在本轮修复，也未改为假数据绕过。
- 桥接只验证了「宿主插件已安装并加载」的路径；宿主插件本身（`tk-annotate-bridge`）是外部组件，未测其内部实现、限流与 token 配置的成功路径（401 路径由假服务覆盖）。
- 桥接的并发仍由应用侧 `llmConcurrency` 决定，未测宿主侧上限；`docs/ai-transport.md` 已写明这些边界。

## 0.5.1 源码与正式包验收

2026-11-03。0.5.1 只改 AI 描述链与文档：Skill 组／指导词预设的规则文本改为从本机官方 DSH skill 抽取，新增预设增删改、会话协议连接告警与本地网关单次重试。

单元与静态检查：

- `npx vitest run` → **21 文件 / 88 测试全过**（`.cache/unit-0.5.1.json`）。新增 `tests/ai-retry.test.ts` 2 项：本机回环网关空正文重试一次后完成且 `request.retry===1`；远端网关保持不重试。`tests/ai-presets.test.ts` 增至 4 项、`tests/guidance.test.ts` 9 项，断言规则含 `cohesive prose`、`分隔符必须是`、`spatial relations in words` 等**官方 skill 原文短语**，而不是本项目自撰措辞。
- `npx tsc --noEmit -p tsconfig.json`、`-p tsconfig.electron.json`、`npm run build`、`npm run format:check` 全部通过（`.cache/format-0.5.1.log`）。
- `npm run check:skills`（`scripts/sync-skills.cjs --check`）通过：`shared/ai-skill-sources.generated.ts` 与当前 `~/.dsh/skills` 一致。生成物已排除在 Prettier 之外。
- `npm run lint:skills`（`skill-check@1.2.0`）→ `skills/canvas-collage` 100/100，0 error 0 warning。

正式包 9 组真实窗口回归（`TK_CANVAS_TEST_EXE` = `release/build-2026-11-03T08-46-51-489Z/win-unpacked/TK Prompt Canvas.exe`），合计 **68 项全部通过**：

| 组           | 项数 | 证据                                      |
| ------------ | ---- | ----------------------------------------- |
| desktop      | 30   | `test-results/packaged-1793696543472`     |
| ai           | 3    | `test-results/ai-1793696560172`           |
| agent        | 3    | `test-results/agent-1793696569761`        |
| resources    | 8    | `test-results/resources-1793696575312`    |
| workbench    | 9    | `test-results/workbench-1793696583116`    |
| integrations | 6    | `test-results/integrations-1793696605668` |
| generation   | 3    | `test-results/generation-1793696618192`   |
| complex      | 3    | `test-results/complex-1793696623088`      |
| launcher     | 3    | `test-results/launcher-1793696647108`     |

desktop 组新增 3 项与预设相关：「Session-only provider is flagged and switchable to WorkBuddy」「Guidance preset create and update persist to settings」「Guidance preset delete removes only the custom entry」「Guidance presets create, update and delete stay local and persisted」——其中最后一项额外断言应用预设后输入框出现官方原文短语 `cohesive prose`、且 `guidance-source` 显示 `moss-image-prompt-enhancer`。

真实数据副本直播（`scripts/verify-live.cjs`，数据来自 `D:\TK_Prompt_Canvas_Data` 的副本 `.cache/live-data`，跳过 493MB `cache/`）：7 个来源、provider `workbuddy`／`cn:deepseek-v4.1-flash`，视觉反推 **7/7 完成**，候选为中文 MOSS 风格区域描述，`requests[].retry=1` 证明至少一个来源走了一次重试（此前同一批在旧包上 6/7，失败项报「模型未返回完整正文」）。结束时断言画布未被修改（候选只在审核面板）。截图 `.cache/live-vision.png`。

同批对照的旧记录：0.5.0 包上同一副本首跑 7/7 失败，错误正是用户报的「此连接要求编码 Agent 的会话协议…」，`job.skill.version` 为 `canvas-skills/1`、`sources` 为空——即本轮修改要解决的两个问题（连接选错 + 规则来自自撰文本）。

限制：

- `validateAiDescription` 仍然只判结构不判语义；7/7 完成不代表描述准确，仍需看图审核。
- 重试只覆盖空正文／超时／网络失败，且只对本机回环网关；`模型拒绝了请求`、`响应过大`、格式不合格**不重试**。
- 未验证：远端订阅在重试策略下的计费影响（按设计不重试）、商业签名、千对象帧率、显卡推理路径。
- `moss-style-lora-caption` 无许可证文件，只引用首段 760 字符；其余 skill 原文按 Apache-2.0／MIT 引用并在 `THIRD-PARTY-NOTICES.md` 记录。

## 0.3 源码验证

2026-11-03：13 文件、58 项单元通过；完整 TypeScript/Vite 构建与格式检查通过。覆盖 v1/v2 只读升级与 v3 写前字节备份、导入运行/暂停时终止与重启禁止继续、素材模板与独立实例、实时 MOSS bbox、外部清单路径/目录链接边界、内置资源跨版本稳定 ID、16 个原 PNG 的 SHA256 与许可证。

原生资源流程 8 项：`test-results/resources-1793682507267/results.json`。真实鼠标右键编辑/可选同步/一次撤销、真实 HTML5 拖放与 MOSS 坐标、千张递归任务 UI 终止、终止状态与 caption 重启恢复、紧凑图标布局、空画布无中央引导、真实物件预览/外部清单原生选择与重启。截图 compact-empty/object-library/cancelled.png 已核对。基础桌面 26 项此前在本轮源码通过 `test-results/desktop-1793681756881/results.json`；最新正式包重新验证结果在完成后追加。

真实测试发现并修正：Zustand selector 返回临时数组导致右键菜单重渲染崩溃；新组件订阅稳定 nodes 引用，再派生列表。测试还修正了自己的窗口关闭按钮选择器，不以测试超时当成功。

## 0.2 历史证据

- Vitest：11 文件、46 项通过，包含矩阵/裁切/身份/网格、schema 迁移与修订字节预算、递归检查点、MOSS 官方差分、LoRA、工作流校验及周期、AI 按来源隔离与 Agent 鉴权/过期计划。
- 基础桌面 26 项：`test-results/desktop-1793676688112/results.json`，拖放/框选/变换/分组/剪贴板/三类切割与重组/吸附/主题/保存关闭重启/故障恢复。
- 集成 6 项：`test-results/integrations-1793676917329/results.json`，610 张递归导入、损坏图报告、资源虚拟化与多选批量撤销、官方 MOSS 导出、实际 LoRA 图片/双权重/组/本地覆盖、现有工作流只读预览。
- AI 3 项：`test-results/ai-1793674574773/results.json`，真实 CPU WD14、候选采纳与一次撤销、实际静态 DSH 连接。
- Agent 2 项：`test-results/agent-1793676253884/results.json`，真实回环 API 审核/一次撤销 + WorkBuddy 自然语言计划；非模拟 LLM。
- 生成 3 项：`test-results/generation-1793676357013/results.json`，隔离服务收到预览核对后一次提交、状态轮询、PNG 原字节及元数据回收、一次撤销；未向实际 ComfyUI POST 生成。
- 复杂叠图 3 项：`test-results/complex-1793676499706/results.json`，2 来源各 4 碎片，旋转组+独立旋转/透明叠加+已确认 Entity/手动锁；实际 WD14 两次、实际 WorkBuddy 视觉两次（每源一次）。8 候选只应用 7 个未锁定描述，一次撤销，来源/身份/原图 SHA 不变。

复杂测试使用程序化几何素材，证明请求隔离、执行顺序和审核完整性，不是人物反推准确率评测。实际 LoRA 照片为服务资源，预览失败有明确状态，不用测试图片替代真实库图片。

## 修复与边界

实际回归修复：资源滚动延迟访问事件导致空白屏；ComfyUI URL 初次异步加载覆盖输入；LoRA 独立 CLIP 状态；Windows 活跃 AI 任务读写重命名竞争；大目录完整修订累积；工作流图周期；用户级 Python 包混入。Python 改 `-I -B` 后已检查 sys.path、导入路径和 CPU ONNX provider，随包测试再验证。

早期 Phase1 修复过图片协议 CORS/画布污染、Windows libvips 句柄缓存、启动恢复竞争、组共同边界、关闭 flush 与损坏恢复文件覆盖风险。故障注入仅作用测试目录。Renderer 没有 Node，测试入口只有只读场景快照。

未验证 CUDA/语义准确率基准/千对象帧率/其他机器的商业安装签名。实际模型与服务依赖见 README/TOOLS。OpenCode Go 专用会话 POST 不兼容通用图像请求，未伪造会话，不自动改路由。真实 GPU 生成由用户核对工作流后自行确认。

## 正式发布证据

2026-11-03 双击失败修复：实际 Windows PowerShell5.1 `-File launch.ps1` 返回 UnauthorizedAccess / running scripts is disabled，有效策略 Restricted；之前只验证开发终端和应用 exe 的结论不覆盖桌面链。已删除该运行依赖，新增固定 C# WinExe 入口并更新桌面快捷方式/根 cmd，不修改系统策略。

`test-results/launcher-1793679499205/results.json`：三条实际入口全部通过，均打开真实发布 exe 和可见 OS 窗口；验证错误 Node 环境、中文/空格 data 参数、不同 cwd、重复启动复用窗口、关闭前保存，三张入口截图可查。另 46 单元、双侧 tsc/Vite、格式检查通过；`test-results/packaged-1793679562998/results.json` 26 基础回归通过。源应用二进制保持原 SHA，旧 43 功能证据仍适用；新启动器单独记录 SHA。

0.2 最终包：`release/build-2026-11-03T03-54-29-250Z/win-unpacked/TK Prompt Canvas.exe`，约 587MiB。46 单元与 43 原生检查全部通过，6 份结果证据及文件摘要见 release/verification.json。最后启动验出 WindowStyle Hidden 抑制交互窗口，修正独立启动器为 Normal 后，正式原生窗口出现，旧项目 1 个对象/资源恢复；before-v2 独立备份 SHA 与升级前一致。Computer Use 确认窗口与 accessibility；远程截图黑屏，视觉验收依据此前实际 exe 的 Playwright 截图，不将黑屏当作有效视觉证据。

0.2 正式包完成后的固定可执行路径、exe/app.asar 摘要、各轮原生测试目录、数量与失败列表由 `release/verification.json` 记录；`release/latest.json` 指向当前启动包。每轮发布写新目录，旧包与正式数据保留。没有清理用户模型、图片、LoRA 或旧项目。

历史 0.1 包 `release/build-2026-11-03T01-38-14-259Z/win-unpacked`，26 项正式回归在 `test-results/packaged-1793669924104/results.json`；该证据仅代表 0.1，不能代替 0.2 新功能测试。0.2 发布结果以新的清单为准。

## 0.3 正式包最终验收

应用版本 0.3.0，发布目录 `release\build-2026-11-03T05-15-27-027Z\win-unpacked`。58 项单元 + 54 项真实桌面检查通过；构建与格式检查通过。

| 检查组       | 通过 | 证据                                                 |
| ------------ | ---: | ---------------------------------------------------- |
| desktop      |   26 | test-results/packaged-1793682986759/results.json     |
| resources    |    8 | test-results/resources-1793683031884/results.json    |
| integrations |    6 | test-results/integrations-1793683041198/results.json |
| ai           |    3 | test-results/ai-1793683058060/results.json           |
| agent        |    2 | test-results/agent-1793683070701/results.json        |
| generation   |    3 | test-results/generation-1793683121580/results.json   |
| complex      |    3 | test-results/complex-1793683126529/results.json      |
| launcher     |    3 | test-results/launcher-1793683177867/results.json     |

本次正式包复验包含 WD14→WorkBuddy 两源视觉隔离、LoRA 实际预览/参数、Agent 自然语言计划及隔离生成协议；未向实际 ComfyUI 发送生图任务。入口测试曾因测试固定期待旧 0.2 文本失败，改为核对 latest.json 后三条入口真实重跑通过；没有把旧失败记为成功。

正式窗口已通过固定启动器切换到 0.3。原有 48 素材、0 对象、暂停任务（47/4665）和全部场景字段已核对保留；启动仍按原有逻辑适配空画布视口，视口不属于场景几何变化。新窗口可访问物件页/终止按钮，中央引导不存在。v2→v3 自动备份与关闭后旧库逐字节一致，SHA256 `ed2f102e1e7b6eecff73687422343df0154396b1b55508616c0050e0b8d39c3c`。额外备份位于 .snapshots/resource-ux-20261103，发布摘要与每组证据摘要见 release/verification.json。

旧 Studio HEAD/干净状态保持；Toolkit HEAD 与原有 62 条工作区改动保持。

## 0.4 正式包最终验收

应用版本 0.4.0，发布目录 `release\build-2026-11-03T06-23-25-658Z\win-unpacked`，`release/latest.json` 已指向该目录，固定桌面入口随之切到 0.4。启动器重新编译（`launcher/Program.cs` 摘要记录在 `release/verification.json`），桌面 .lnk 与根 cmd 仍只调用该入口，未改系统执行策略。

构建（双侧 tsc + Vite）、格式检查、65 项单元（16 文件）、63 项真实窗口检查全部通过。单元证据 `.cache/unit-0.4.json`，格式证据 `.cache/format-0.4.log`，逐组摘要见 `release/verification.json`。

| 检查组       | 通过 | 证据                                                 |
| ------------ | ---: | ---------------------------------------------------- |
| desktop      |   26 | test-results/packaged-1793687079570/results.json     |
| resources    |    8 | test-results/resources-1793687103602/results.json    |
| integrations |    6 | test-results/integrations-1793687112092/results.json |
| ai           |    3 | test-results/ai-1793687126627/results.json           |
| agent        |    2 | test-results/agent-1793687192082/results.json        |
| generation   |    3 | test-results/generation-1793687140271/results.json   |
| complex      |    3 | test-results/complex-1793687145245/results.json      |
| workbench    |    9 | test-results/workbench-1793687165539/results.json    |
| launcher     |    3 | test-results/launcher-1793687220303/results.json     |

0.4 workbench 组为新增加，全部在正式包上实际运行：

1. 收起后仍保留 44px 起始/范围工具栏，重启后状态不丢。
2. 六个真实预制 Skill 组可选，辅助规则最多 4 项，组合结果进冻结快照。
3. 选中图片走真实 CPU WD14（ONNX），非模拟。
4. 整个画布按来源逐张 WD14→视觉；测试断言两条视觉请求的 Python HTTP 在时间上真实重叠（并发），且 Skill/附加要求为任务开始时的冻结值。
5. 取消只终止本次任务拥有的视觉进程，不误杀另一路请求。
6. 不合规的二次标签逐源被拒收，绝不覆盖已应用的描述。
7. 底栏 Agent 输入产出待审全局提示词计划，显式应用后一次撤销可回退。
8. 底栏生图入口只打开工作流预览，不发送任何生成请求。
9. 正常关闭重启后保留提示词、指导词、附加要求、预设、并发设置、来源摘要与几何。

### 本轮之前（源码级）结果

同一批 9 组在源码运行态也先跑过一遍并通过：desktop 26（`test-results/desktop-1793686787504`）、resources 8（`resources-1793686824246`）、integrations 6（`integrations-1793686833903`）、ai 3（`ai-1793686868472`）、agent 2（`agent-1793686938079`，需 `TK_CANVAS_TEST_LLM=1` 才有第 2 项）、generation 3（`generation-1793686883714`）、complex 3（`complex-1793686889583`）、workbench 9（`workbench-1793686907891`）。正式包与源码两轮结论一致，未出现仅源码通过的情况。

### 限制与未验证

- `validateAiDescription` 是**确定性格式门**：它只拦结构（标签串/caption 混淆、markdown 围栏、JSON 头、`<|box`、`bbox`、标签字符与数量、句尾标点、超长）。内容是否真的描述了这张图，不由此函数判断，仍需人工审核候选。
- 并发上限 1–8 只约束同时运行的 worker 进程数；本机实测 4 路并发时 CPU WD14 会饱和，吞吐取决于硬件，未做跨机器基准。
- 失败来源不自动重试，批次以 `failed` 结束并保留成功候选；这是刻意行为，不是缺陷。
- 未验证：商业代码签名、千对象帧率、其他机器的显卡路径；真实 ComfyUI 生图仍需用户核对预览后手动确认。

## 0.5 正式包最终验收

构建：`release/build-2026-11-03T06-56-52-084Z/win-unpacked`（`TK Prompt Canvas.exe` 已由 `release/latest.json` 指向；`resources/mcp/canvas_mcp.py` 与 `resources/skills/canvas-collage/**` 随包）。
元数据：`release/verification.json`（0.5.0，64 项原生、19 文件 76 单元、包体 616081807 字节），上一版清单另存 `release/verification-0.4.0.json`。

| 组           | 项数 | 证据                                      |
| ------------ | ---- | ----------------------------------------- |
| desktop      | 26   | `test-results/packaged-1793689035583`     |
| resources    | 8    | `test-results/resources-1793689063812`    |
| integrations | 6    | `test-results/integrations-1793689074715` |
| ai           | 3    | `test-results/ai-1793689093769`           |
| agent        | 3    | `test-results/agent-1793689109933`        |
| generation   | 3    | `test-results/generation-1793689117048`   |
| complex      | 3    | `test-results/complex-1793689123447`      |
| workbench    | 9    | `test-results/workbench-1793689137409`    |
| launcher     | 3    | `test-results/launcher-1793689163023`     |

全部以正式包 exe 运行（`TK_CANVAS_TEST_EXE` 指向上面的构建），9 组 exit=0。

### agent 组本轮扩到 3 项

1. 真实回环 API 落待审计划、原生差异审核后应用、单次撤销复原。
2. 面板勾选「允许直接执行」后，HTTP `POST /v1/execute` 立即改画布并回 PNG 快照，`/v1/audit` 首条 `status==="applied"`、`transport==="http"`，审计列表渲染。
3. 选中对象后 `node-status` 显示原始尺寸（`320 × 240`）、世界尺寸、缩放、层级、crop、来源哈希与 MOSS bbox。

### 单元与格式

`npx vitest run` → 19 文件 / 76 测试全过；`npm run format:check` 全通过；`npm run lint:skills` → `skill-check@1.2.0` 100/100、0 error 0 warning。

### 限制与未验证

- MCP 端到端用**自写客户端**（`tests/agent-mcp.test.ts`：真 `runtime/python.exe -I -B` + 真 AgentService）验证 initialize/tools/list/tools/call、图片块与审计；未接真实第三方宿主（Claude Desktop 等）。
- 直接执行的授权只在**本会话**有效，不写配置；重启后回到待审模式。这是设计行为，不是持久化缺陷。
- 快照依赖窗口存活（渲染进程出图）；窗口销毁时 `policy.direct` 立刻回 false。
- 未验证：单批 >100 命令（明确报错而非截断）、>6400 万像素导出、多客户端并发（revision 冲突即失败）。

## 0.5.5

本节由文档同步任务写入，**没有改动代码、`tests/`、`scripts/` 或 `release/`**。所以这里只记录原样执行过的命令、结果和未运行项；读代码得到的事实单独标注「读码」，不当运行证据。

### 单元与类型检查（2026-11-03 23:24，源码工作区）

| 命令                                | 结果                           |
| ----------------------------------- | ------------------------------ |
| `npx vitest run`                    | 25 文件 / 117 测试全过，exit=0 |
| `npx tsc --noEmit -p tsconfig.json` | 通过，exit=0（连跑两次均 0）   |

`tests/` 下当时已写入 3 个新文件，共 25 项：`moss-bbox.test.ts`（10）、`ai-layout-gate.test.ts`（8）、`agent-wd14-context.test.ts`（7）。92 + 25 = 117，因此上面的 117 包含它们，不是 0.5.4 基线（0.5.4 记录的基线是 22 文件 / 92 测试）。

23:20 第一次跑时这两条结论不同：`vitest` 是 116 且 `tsc --noEmit` **失败**，错误在 `tests/agent-wd14-context.test.ts(123,7)` 与 `(123,17)`（mock 的 `call()` 返回 `Promise<void>`，不满足 `Pick<PythonWorker, "call" | "stop">` 的泛型签名）。该文件由并行的 WD14/Layout 测试任务在数分钟内修好，23:24 重跑即通过——所以 0.5.5 的干净 tsc 结论成立于 **23:24**，早于此时间点的记录不算数。

### 桌面检查

`scripts/verify-desktop.cjs` 当前声明 **32** 项检查（28 个 `await check(...)` + 4 个按分支 `checks.push(...)`），其中本版新增「Selecting an image shows prompt and description on the first screen」（脚本第 314 行，断 `data-testid="node-prompt"`）。

最后一次真实运行记录是 **31 项 / 0 失败**：`test-results/desktop-1793717688986/results.json`（另一份同结论的正式包记录 `test-results/packaged-1793716360219/results.json`）。该 31 项清单**不含**上面新增的那一项（新增项是这之后加的），所以：

- 已记录：31 项真实窗口检查 0 失败，证据路径如上。
- 未验证：新增的 prompt-first 项本轮**没有运行**。`npm run test:desktop` 会拉起真实窗口，本轮为避免打扰操作者正在使用的窗口未执行，不得记为通过。

### 读码核对（未运行，仅确认代码现状）

| 事实                                          | 位置                                                                                                                |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `AiOutput` 有三值，`moss-regions` 为 `layout` | `shared/ai-presets.ts`（`output: "layout"`，第 118 行；名称「MOSS · Layout 区域」）                                 |
| layout 有独立格式门                           | `shared/ai-presets.ts:239` 起：拒中日韩字符、拒 >900 字或 >4 句、拒标签串                                           |
| 纪律层默认英文                                | `shared/ai-presets.ts:193` 的 base：「输出语言默认英文…只有本轮指导词明确要求中文时才用中文」                       |
| 内置指导词预设 3 条                           | `shared/guidance.ts:69` 起：`builtin-default`、`builtin-moss-caption`、`builtin-moss-layout`                        |
| WD14 参考进同一请求                           | `electron/ai.ts`：`wd14Candidates`（第 670 行）、`wd14Usage`（第 699 行）、`tagResultSchema.characters`（第 51 行） |
| `label` 可选并写回 `layoutLabel`              | `shared/ai.ts:121`（`z.enum(["object","character","text"]).optional()`）、`AiItem.label`（第 76 行）                |
| 属性检查器首屏提示词                          | `src/components/Inspector.tsx:188` 的 `data-testid="node-prompt"`（非分组对象，排在属性区最前）                     |
| 视觉页管线说明                                | `src/components/AiStudio.tsx:327` 的 `data-testid="vision-pipeline"`                                                |

### 限制与未验证

- **没有跑过的**：`npm run build`（会写 `dist/` 与 `desktop/electron/`，超出本次文档任务范围）、`npm run test:desktop`、`npm run test:ai`、`npm run test:workbench`、`npm run lint:skills`，以及任何真实 LLM 调用。上述一项都不能在别处被引用为「0.5.5 已验证」。
- `tsc --noEmit` 与 `vitest` 的结论只覆盖 **23:24 那个瞬间**：`tests/` 与 `shared/moss/adapter.ts` 仍由并行任务收尾，之后任何一次改动都可能翻转结论（23:20 → 23:24 之间就发生过一次从「116 项 + tsc 失败」到「117 项 + tsc 通过」的变化）。引用时请连时间一起引用，不要写成长期结论。
- Layout 端到端质量（模型是否真按英文对象级 caption 输出、label 是否选对）未做任何真实调用验证；`validateAiDescription` 的 layout 分支只拦结构（语言、长度、句数、标签串），不判断内容准不准。
- WD14 作为「整图级参考」的用法只在 prompt 文本与单测层面核对；没有验证真实模型对 `characters` 候选的采纳率，也没有跨图身份一致性基准。
- MOSS bbox 一致性现有 10 项单测（`tests/moss-bbox.test.ts`）在本轮 `vitest` 里通过，但该文件与 `shared/moss/adapter.ts` 仍由并行任务收尾，适配器再有改动就需重跑。
