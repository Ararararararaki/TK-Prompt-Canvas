# 已验证工具与后台纪律

- `npm run test:graph-settings` 用 Playwright 1.64.1 和 Electron 45.2.1 在原生隐藏窗口验证卡片侧栏。默认回环夹具覆盖旧项目、模型检测、选择现有 Skill、运行时重新读取原文、Layout 尺寸、无效坐标稿重试、WD14 开关、快捷反推与重启恢复。`TK_CANVAS_GRAPH_TEST_MODE=direct` 用真实 OpenCode Go 直连调用 Grok 和 Gemini，`agent` 改用本机 DSH Agent 并核对临时对话文件。支持 `TK_CANVAS_TEST_EXE`。真实模式发送合成测试图和测试 Skill，并用到实际模型额度，格式不合格时会重试。报告写入 `test-results/graph-prompt-settings-*`。
- 同一脚本的默认回环模式从原生界面验收额外修改预设、来源搜索接线和项目资源中的节点预设。工作流和快捷反推实际走 Electron IPC 与本机回环模型协议，测试数据及原生截图写进该次 `test-results/graph-prompt-settings-*` 目录。
- 同一回环脚本用直连协议返回普通段落、不完整的 JSON 及重试 503，检查节点与快捷原文、两次正文切换、复制内容、重开恢复、旧成功结果与重试修复。复制验收由隔离窗口的主进程接收数据，无需占用系统剪贴板。

- `npm run test:gallery-feed` 会核对悬浮时优先取中等尺寸图、缺图时生成受限的缩放预览、重复悬浮复用缓存、关闭后停止触发及节点复用。`node scripts/verify-gallery-live-feed.cjs` 用本机 Toolkit 接口实际浏览 Safebooru，比对缩略图与悬浮预览的实际像素宽度，保存原生截图，无需导入素材或启动生图。

- `node --test dsh-canvas-agent/test.mjs` 检查会话与上游诊断，包括 HTTP 503 熔断、探测倒计时及地址脱敏。`GET http://127.0.0.1:3080/tk-annotate/agent` 读取当前热加载组件的能力标记，无需启动模型调用。

- `npm run test:gallery-feed` 使用 Playwright 1.64.1 / Electron 45.2.1 的真实隐藏窗口和唯一隔离数据目录。回环图库夹具提供三页 72 条、去重后 70 张的位图记录，验证滚动续页、单页请求互斥、重复去重、失败重试/刷新保留结果、已浏览页跳转、独立图源与节点记忆、草稿/筛选/选择/精确滚动恢复、应用重启后分页缓存与图片索引恢复，以及真实 HTTP 取消。截图由 Electron 原生 `capturePage(stayHidden: true)` 获取；不使用仿制页面，不调用外部模型或 GPU。支持 `TK_CANVAS_TEST_EXE` 指定候选包。源码通过证据：`test-results/gallery-feed-rRgbK4/results.json`；图源发现离线测试中图片代理仍可用，不能据此声称原图已离线缓存。
- `node scripts/verify-gallery-live-feed.cjs` 通过同一隐藏原生成品界面只读访问现有本机图库服务，默认 Safebooru / `scenery` / 普通分级，实际滚动两页并恢复侧栏。0.11.7 成品实测从 24 张续至 48 张，旧图保留、无重复、缩略图解码和重开滚动均通过，证据 `test-results/gallery-feed-live-0Ee5hO/results.json`。支持 `TK_CANVAS_TEST_EXE`，不导入原图、不调用 AI 或 GPU；需要现有本机图库服务与其网络可用。这只验证该图源两页，其他远端源和长期超大列表压力未在本轮实测。

- DSH 0.2.1-rc.2 和 Canvas 的 `dsh-tk-canvas-agent` 1.0.0 已在 3080 回环实测。组件源目录 `D:/TK_Prompt_Canvas/dsh-canvas-agent` 由 DSH 的注入器登记。用 `GET /tk-annotate/agent` 确认 `conversationStorage: "memory"`。用 `node --test dsh-canvas-agent/test.mjs` 验证断开、错误与并发，用 `node scripts/verify-dsh-agent.cjs` 在隐藏桌面验收实际 WD14 和宿主模型。参数和范围见 [AI 连接方式](ai-transport.md)，实测结果见 `test-results/dsh-agent-cWHrMm/results.json`。宿主升级后需重跑会话存储核对。

- `npm run test:model-list` 用 Playwright 1.64.1 和 Electron 45.2.1，在隐藏窗口及唯一隔离数据目录验证模型查询、选择和保存。设置 `TK_CANVAS_MODEL_LIST_LIVE=1` 会通过 DSH 静态提供商读取真实模型列表，支持 `TK_CANVAS_TEST_EXE` 指定候选包。额外设置 `TK_CANVAS_MODEL_LIST_VISION_SMOKE=1` 才会向 Grok 和 Gemini 提交合成测试图。0.11.2 的 OpenCode Go 直连返回 31 项，成功选中并保存 `grok-4.7`。证据见 `test-results/model-picker-1795253539811-qdcNhl/results.json`。

- OpenCode Go 静态直连使用本机配置中的 `https://opencode.ai/zen/go/v1`，通过固定 Clash 代理发送 `x-opencode-session` 不透明随机标识，并保留真实鉴权。Canvas 0.10.9 下，DSH 宿主未启动时 `deepseek-v4.1-flash` 已实测 `/models` 和 `/chat/completions` 图像请求，完整工作流见 `test-results/reflection-opencode-1795246008462/results.json`。模型支持与返回内容由实际服务决定。
- `scripts/verify-live-replacement.cjs` 在隐藏窗口用用户恢复数据库的最小只读副本复现实际换人物路径。指定 `TK_CANVAS_LIVE_DATA` 和 `TK_CANVAS_LIVE_IMAGE`，可用 `TK_CANVAS_TEST_EXE` 指向候选包、`TK_CANVAS_LIVE_QUICK=1` 同时测快捷入口。只使用已选静态 DSH 配置发出真实模型请求，凭据不落盘。验收检查角色标签、原图和实际 WD14 证据，并写入隔离的 test-results。每个入口会消耗一次真实请求，在空正文时可能再用一次。
- 完整生图历史验收用 `node scripts/verify-history-workflow.cjs .snapshots/history-replay-20261121/comfy-history-e6a7273f.json`，可设置 `TK_CANVAS_TEST_EXE` 指向打包版。脚本从既有本机 ComfyUI 读取真实 `/object_info`，在隔离窗口和模拟提交服务逐字段比对原 API 图、PNG 内的前端工作流与执行目标。依赖本机这份快照，避免把模拟 `/prompt` 当作新 GPU 出图。
- Toolkit 2.37.0 的图源列表、搜索与代理图片实测于既有本机宿主 `http://127.0.0.1:8188`。`npm run test:gallery` 默认起隔离的协议测试服务，实测旧历史保留、重新打开、断网刷新、页面位置恢复及缩略图通过原图走 WD14 和快捷反推，`TK_CANVAS_GALLERY_LIVE=1` 切到真实宿主并继续使用隔离项目。两者都用不可见窗口。真实方式会浏览图库并把一张原图存到本次 `test-results` 内，不改 Toolkit 或正式项目。
- 已实测 Toolkit `/anima/danbooru/suggest?q=莱瓦汀` 可能只给本地快照和旧写法 `laevatein_(arknights)`。D 站 `/tags.json` 的 `search[name_or_alias_matches]` 返回现行 `laevatain_(arknights)`、准确类别和帖数。`/wiki_pages.json` 的 `search[other_names_match]` 查到 `达妮娅(鸣潮)`，再用标签接口确认 `denia_(wuthering_waves)`。外部元数据仍显式经 Clash 7890。现有 Toolkit 代码仅用来核对回环接口和筛选词法，Canvas 独立实现交互。
- Electron 45.2.1 隐藏成品截图：`BrowserWindow.capturePage(undefined, { stayHidden: true, stayAwake: true })`，本机 `node_modules/electron/electron.d.ts` 为版本对应接口依据。`scripts/test-capture.cjs` 在后台验收中使用该接口，截图前后均断言窗口不可见、未聚焦；常规模式仍用 Playwright。首次成品验收的 CDP 截图等待可见帧超时，不能用显示窗口绕过。原生隐藏捕获已通过包内 background / 人物测试的实际截图环节。
- `npm run test:background` / `npm run test:canvas-resize` / `npm run test:characters`：Playwright 1.64.1、Electron 45.2.1；脚本自行设置隔离 data 和 `TK_CANVAS_BACKGROUND_TEST=1`，同时带 `--tk-e2e`，实际窗口 visible/focused/focusable 全 false。现有其他桌面脚本必须先设置同一环境变量，再运行。支持 `TK_CANVAS_TEST_EXE` 指定候选包。不得自动重启正式窗口。
- 真实人物测试通过 `characters-real-1793780525661`：完整复杂漫画 + 32 子区、实际 Hoshino 图片/扩写、达妮娅中文查证和 DSH 搜索回路。不是合成简图。数据写入各次 test-results 子目录，原索引/图片摘要保持一致。
- 现有 DSH `http://127.0.0.1:3080/tk-annotate/tool`，bridge 0.2.4；请求 `{name:"web_search_from",arguments:{query,maxResults:6}}`，返回 `{ok:true,value:{sources:[{url,title,snippet}]}}`。实际 `dsh-search-failover` 0.3.9，复用宿主默认搜索池，不另起宿主、不读取密钥、不修改配置。DSH 官方新版工具命名与本机可用列表不同，不能凭新版文档假定 `web_search` 已注册。
- Danbooru 实际通过主进程显式代理读取 `wiki_pages.json?search[other_names_match]=*达妮娅*`，随后验证 tags category 4；标准 id `denia_(wuthering_waves)`。`posts/<id>.json?only=id,tag_string_character,tag_string_general` 只读默认立绘标签，没有上传或下载帖子原图。Animadex 官方搜索及 blobs 图片同样通过代理实测 200；`denia` 返回 0 条。
- 临时接口研究可用本项目 Python 标准库 urllib.request + 显式 ProxyHandler，或已装 httpx；runtime 没有 requests 模块。资料缓存/人物预览属于 Canvas 自有 data，不能写 Anima 字典或外部图片库。
- canvas-resize-1793779888638：真实 PNG 的 Sharp 元数据等于调整后的画布尺寸；仅 MOSS draft 尺寸相符不能代替 PNG 验收。单元另覆盖 v1–v5 首存前逐字节备份。

# 历史 · 0.8.0 本轮实际验证补充

- `npm run test:objects`：Node + Sharp 0.35.5，逐图审计实际内置 1,281 PNG 的源摘要、解码和透明 crop，6 包 / 27 类。无需模型或网络。
- `npm run test:creation`：Playwright 1.64.1 / Electron 45.2.1；使用 `real-workspace-packaged-1793728858084/reviewed-complex.tkcanvas` 的只读副本、Anima 角色字典及实际 DSH 0.2.4 / OpenCode deepseek-v4.1-flash。隔离 data，1次实际模型调用，无 WD14 配置，检查局部创作、标准角色标签、编辑/移动/撤销/重开、完整剪贴板和 Portal 可达/背景样式。需该本地真实工程、字典和已配置的桥接服务；可用 TK_CANVAS_TEST_EXE 指定包内程序。源码通过 `creation-real-1793776326006`。
- `runtime/python.exe -I -B scripts/sync-object-library.py` 默认只预演；`--download` 获取锁定 Fluent；`--install` 从缓存和已校验 Kenney ZIP 增量安装，不覆盖不同字节。httpx/Pillow 使用本项目 runtime；固定 HTTP/HTTPS Clash 7890，无直连回退。Kenney 官方下载实际需页面 Referer + download-link 接口拿签名 URL，旧静态 ZIP 地址会返回 HTML。版本、下载 URL/哈希、许可及限制见 objects/sources.lock.json 与 objects/ATTRIBUTIONS.md。
- ComfyUI 绘世宿主回环 8188 已实际复测；不另起实例。保留用户模型混合和 LoRA 的两图对照已完成，证据和局限见 RELEASE-0.8.0.md。绝不能以任务 success 声称 bbox 严格匹配。

# 0.7.1 历史实际验证补充

- `npm run test:canonical-layout`：Playwright1.64.1 / Electron45.2.1，需本机固定的正式快照 `.snapshots/canonical-layout-1793767748495/formal-recovery.tkcanvas`；完全隔离 data，不请求模型、不改正式项目。验证 computed app-region、完整页、精确角色 token、真正剪贴板、官方 Python 编译、逐图编辑及重开。通过 `canonical-layout-1793768715802`，可用 TK_CANVAS_TEST_EXE 指定包内 exe；不适用于没有这份快照的机器。
- `npm run test:direct-results` 新增人工确认局部角色后实际 LLM 保留标准 token、其他框不串身份的检查；包内8项通过 `direct-real-1793768765213`。WD14 为本机只读 moat v2 模型，OpenCode deepseek-v4.1-flash 通过原有 DSH0.2.4 bridge，不改正式 WorkBuddy 设置。
- `npm run check:skills` 校验项目内锁定的官方文件 SHA-256，Layout 主 Skill 与引用规范完整进入请求。官方文件来自 OpenMOSS commit1961ca3d；原始 Python 编译器可用 `runtime/python.exe -I -B skills/moss-image-prompt-enhancer/scripts/compile_prompt.py draft.json --output prompt.txt`，已对正式三图与隔离工程实际执行。不需要第三方 Python 包。
- `@oai/sky` 本轮 Windows 正式验收：list_windows、activate_window、get_window、get_window_state、click、scroll、press_key、launch_app 均实际可用。先激活再带截图刷新，按观测索引单步操作；页面渲染后重取，不能重复用过期索引。正常 Alt+F4 退出旧应用，固定启动器启动新子窗口；正式完整结果及官方文件查看窗已实际打开。包装器先退出导致 launch_app 提示无可控窗口时，刷新 list_windows 选择真实 Electron 子窗口，不重复启动。下文拒绝访问是历史实况。

# 本机已验证工具 · 2026-11-04

工作目录 `D:\TK_Prompt_Canvas`。外网显式 Clash `http://127.0.0.1:7890`；回环直连，无失败后直连回退。这里只记录实际运行过的组合。

## 0.7 本次新增验证

- `npm run test:direct-results`：Playwright 1.64.1 / Electron 45.2.1；读取 `real-workspace-packaged-1793728858084/reviewed-complex.tkcanvas` 的隔离副本，实际 WD14 `wd-v1-4-moat-tagger-v2.onnx`（现有 ComfyUI 模型目录只读）、实际 DSH 0.2.4 bridge / OpenCode `deepseek-v4.1-flash`。验证 6 目标初始词、最终词自动写回及保留/排除理由，编辑/复制 MOSS、撤销、重开、独立侧栏；不读写正式 data。不适用于未有该真实验收项目的机器，模型内容准确性单独复核。成功记录 `direct-real-1793736601056`；可用 `TK_CANVAS_TEST_EXE` 指定包内程序。
- `test:desktop` / `test:regions` / `test:resources` / `test:generation` 已改为当前底栏结果、schema 5 和直接写回契约。区域测试使用真实漫画而非简单拼图；视觉受控协议只测试绑定。旧 ai/workbench/complex 审核契约脚本不作为 0.7 验收依据。
- 模型列表落定、冻结连接与初始标签规则：分别见 `shared/ai-connection.ts`、`shared/wd14-result.ts`；真实桥接接受 `reasoningEffort: low`，该批请求成功。不要将仅 bridge status ready 当成模型视觉已验证。
- 0.7 升级原生流程仍用下表 Computer Use 技能；正常保存/退出旧窗口、核验数据备份后切换 latest，再从固定 exe 启动。禁止强杀正式窗口或覆盖旧包。
- `node scripts/verify-legacy-results.cjs`：只读已校验的正式备份 `before-direct-results-v5-1793737720834`，复制至新 test-results 后，将 session 指向隔离项目，实际包自动恢复 3 图历史反推、119 素材、原几何，校验两个 SQLite 的 schema5 迁移及字节备份，4项通过。入口需要 `TK_CANVAS_TEST_EXE`，备份路径明确固定，只用于本次兼容复现，不适用于任意数据；不会启动新模型请求。证据 `legacy-results-1793737794594`。
- 最终 0.7 真实模型包验收 `direct-real-1793737452279`，桌面 `packaged-1793737667672`，三入口 `launcher-1793737630381`。用户正常关闭旧窗口后，从固定根 exe 实际启动正式0.7，119素材/3对象与3图结果已恢复，正式两个 SQLite 自动升级 schema5并核对完整迁移备份；证据 `release/build-2026-11-03T20-23-58-457Z/formal-upgrade-1793765835051.json`。
- 本轮原生 sky 的 list_windows / get_window / get_window_state(accessibility) 可用；根启动器 launch_app 返回无窗口后，实际 Electron 子窗口延迟约十余秒才出现，不能盲目重复启动。正式窗口点击和 press_key 均报 GetCursorPos 拒绝访问，停止输入；不能声称原生 Ctrl S 成功。数据由应用正常自动保存，磁盘版本、完整性、几何/素材/设置/任务及备份已独立验证。

## 0.6 历史验证

- `npm run test:regions`：Playwright 1.64.1 / Electron 45.2.1 原生 UI，手工区域、局部坐标拖动、只复制选区、右栏撤销、点击式小窗、候选审核、完整 MOSS、保存重开。真实 CPU WD14；视觉用受控协议夹具，只验证绑定和交互，不代表内容识别准确。
- `npm run test:real-regions`：真实本地漫画/文具设定/羊与人物插画，5 个视图复用 3 个来源，实际 WD14 与 WorkBuddy `http://127.0.0.1:7863/v1` / `cn:hy4-preview-f`。成功批次 `test-results/real-regions-1793727850999`，32 小框，原图摘要不变。脚本读取正式项目素材表的既有序号，只适用于当前这份素材库；不应直接用于任意新项目。耗时/精度取决于模型；失败不等于程序坐标绑定错误。
- `node scripts/verify-real-workspace.cjs`：打开上述真实验收项目，查询实际 Anima 中文别名、选择 Hoshino Blue Archive，真实 WD14＋视觉定向换角色、其他区域不变、撤销重做和完整 MOSS。`TK_REAL_ACCEPTANCE` 可指定独立验收目录；`TK_CANVAS_TEST_EXE` 可指包内 exe。会调用真实 LLM；不要让它读写正式 data。保留 before-gui.tkcanvas 备份，正式文件不动。
- 只读本地角色库实测：`E:\claude program\ComfyUI-Anima-Batch-LoRA\anima_animadex.json.gz` 与同目录 `anima_alias_index.json`。“星野”返回多个作品/版本，可选 `hoshino_(blue_archive)`。2026-11-04 约 01:49，ComfyUI 8188 连接拒绝、公网 Animadex 经 7890 代理 403；旧的在线成功记录是历史状态。
- 旧 `test:ai` / `test:workbench` / `test:complex` 部分断言仍是 0.5 按钮及“标签覆写描述”契约，未列入 0.6 验收。当前以 test / build / test:desktop / test:regions / test:resources 和真实复杂图脚本为准。协议生图测试不等于用户宿主真实出图。
- 包候选：先 `npm run build`，再 `node scripts/package.cjs --stage`。候选目录不覆盖旧版本、latest 暂不变；验证后才备份切换指针。固定 GUI 启动器、cmd、桌面快捷方式另跑 `test:launcher`。
- `@electron/asar` 3.4.1：已用 `extractFile(archive, path.join(...))` 只读比对正式包 48 个 desktop/dist 文件，均与本机产物字节一致。Windows API 使用本机反斜杠路径；强行转 `/` 会报文件不在 archive，不能据此认定漏包。校验结果在正式 build 的 verified-content.json。
- `node scripts/review-real-results.cjs`：只用于 `real-workspace-packaged-1793728858084` 的已审阅实图结果；原生 UI 修正眼色句、扩展人物框，保留角色/标签/其余31区域，再保存重开并复制32项完整 MOSS，3项通过。入口要求隔离 test-results，保留审阅前字节备份，已存在审阅输出时拒绝覆盖。不是通用模型纠错工具。
- 0.6 正式窗口：用同版 computer-use 技能从根启动器启动；根入口退出后刷新 list_windows 唯一定位 build-2026-11-03T18-01-59-724Z 实际子窗口。accessibility 确认版本与119素材/7对象，正常 Ctrl S 后核对 schema4 及逐字节迁移备份，原场景内容保留。不要使用旧窗口坐标。

2026-11-04 DSH 接管实测：Harness Relay MCP 0.2.17 正常连接既有 web 宿主 `http://127.0.0.1:3080/`，`list_workspace_sessions({workspace:"D:\\TK_Prompt_Canvas"})` 可读取原生会话运行状态。手工开启的会话没有对应 Relay run，不能把 sessionId 当 runId 调 `steer_run`，也不能用临时脚本冒充 Relay RPC 客户端。本次通过 `cua_repl` 的 `cua.listTabs({browser:"chrome"})` 找到用户原标签页，再以返回的 tab ID 调 `cua.getTab`；原会话内“排队发送”后点“插话发送”成功交接，最终用原生 MCP 确认 `running:false`。注意 `browser.tabs.list()` 只列当前已接管的页，不代表用户浏览器没有该标签页。Windows 原生窗口读取曾因无法可靠识别 URL 被终止；未关闭或修改任何安全检查。

| 工具                        | 版本 / 路径                                                                                                  | 已验证用途与限制                                                                                                                                            |
| --------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node / npm                  | 22.20.0 / 10.9.3，PATH                                                                                       | npm test/build；Node22 node:sqlite 提示 experimental                                                                                                        |
| Electron                    | 45.2.1，node_modules/electron/dist/electron.exe                                                              | 原生窗口、剪贴板、SQLite、打包；内置 Node24.22.1 / Chromium156.0.8078.75 / SQLite3.53.4                                                                     |
| TypeScript / Vite           | 7.0.2 / 8.3.5                                                                                                | 双侧 tsc、生产 build；dev 127.0.0.1:5178，主进程修改需重启                                                                                                  |
| React / Konva               | 19.3.1 / 10.9.1；react-konva19.3.2                                                                           | 真实鼠标变换、碎片叠图和世界矩阵                                                                                                                            |
| Vitest / Playwright         | 5.1.0 / 1.64.1                                                                                               | 单元 + _electron 原生 GUI，未另装测试浏览器                                                                                                                 |
| Sharp                       | 0.35.5 / libvips8.18.7                                                                                       | 原图、代理、EXIF、导出、联系表；files:0 防 Windows 文件句柄缓存                                                                                             |
| electron-builder            | 26.18.0                                                                                                      | --dir --win --x64，用已有 electronDist，不覆盖发布目录；未签名                                                                                              |
| Prettier                    | 3.9.10                                                                                                       | npm run format:check                                                                                                                                        |
| Windows C# / .NET Framework | `C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe`，4.8.9032.0（C#5 / NET481REL1）                    | `npm run build:launcher` 实际编译 x64 WinExe，读取 latest.json、正确转发中文空格参数与清除子进程 Node 标志；无需另装 SDK，仅本机 Windows11/.NET4.8.1 已验证 |
| Computer Use                | 技能包26.1021.31345，`C:/Users/Administrator/.codex/plugins/cache/openai-bundled/computer-use/26.1021.31345` | node_repl + @oai/sky 发现正式窗口、读取 accessibility；远程会话激活曾 GetCursorPos 拒绝访问，重新绑定后可读取，截图黑屏，不以此声称截图视觉通过             |
| CPython                     | 3.12.10 AMD64，runtime/python.exe                                                                            | `-I -B` + python312._pth 的独立 site 与 ../backend；不开用户 site，不依赖系统 Python                                                                        |
| ONNX Runtime                | 1.23.2；numpy2.3.4 / Pillow12.0.0                                                                            | 实测 AzureExecutionProvider / CPUExecutionProvider，使用 CPU；未安装或验证 CUDA                                                                             |
| HTTP / YAML                 | httpx0.28.1 / PyYAML6.0.3 / dotenv1.2.1                                                                      | stateless 通用 API、静态 DSH、显式代理；20 个本地 wheel 精确版本见 backend/runtime-packages-lock.txt                                                        |

## 安装、推理与宿主

```powershell
$env:HTTP_PROXY='http://127.0.0.1:7890'
$env:HTTPS_PROXY='http://127.0.0.1:7890'
$env:GLOBAL_AGENT_HTTP_PROXY='http://127.0.0.1:7890'
$env:NO_PROXY='localhost,127.0.0.1,::1'
$env:ELECTRON_GET_USE_PROXY='1'
$env:electron_config_cache='D:\TK_Prompt_Canvas\.cache\electron'
npm ci --proxy=http://127.0.0.1:7890 --cache .cache/npm
node node_modules/electron/install.js
.\runtime\python.exe -I -B -c "import onnxruntime; print(onnxruntime.get_available_providers())"
```

该环境 Electron 需要显式 install.js；npm 成功不等于有二进制。CPython 原生文件摘要在 .cache/runtime-bootstrap.json，`_pth` 增加本地 site 与 backend。启动时还需 `-I`，已实测单独 import site 会读 Roaming/Python 用户级包；曾生成过混合环境锁文件，现锁文件只枚举本应用 site-packages。不要从旧 site-packages 复制依赖。

WD14 实测模型：`E:\1AI\ComfyUI-aki-v3\ComfyUI\custom_nodes\ComfyUI-WD14-Tagger\models\wd-v1-4-moat-tagger-v2.onnx` + 同名 CSV，CPU 约 1.5–2s/源图（非性能保证）。模型没有随应用复制。DSH 配置 `C:\Users\Administrator\.dsh\profiles\web\cordis.patch.yml` 只读，WorkBuddy `http://127.0.0.1:7863/v1` / `cn:hy4-preview-f` 实际视觉及 Agent 请求成功；OpenCode Go 仅 GET models 成功，POST MissingSessionID，UI 明确拒绝当通用视觉连接使用。

ComfyUI 实际 `http://127.0.0.1:8188`，0.42.4，Toolkit2.37.0，450 个资源和真实预览读取成功。主实例由绘世管理。实际宿主仅做只读工作流检查；自动化完整发送/取消/结果回收在独立 HTTP 协议服务器验证，不向实际 GPU 发送任务。

Electron45 的 net.fetch manual redirect 曾返回 opaqueredirect；改用 net.request 手动读 3xx，实际 Civitai image→blobs-b2 重定向成功。只允许受控 HTTPS 图片域名且大小受限。官方问题：https://github.com/electron/electron/issues/43715 。预览失败诚实显示不可读，可选本地图片覆盖。

## 测试命令与条件

```powershell
npm test
npm run build
npm run build:launcher
npm run test:launcher
npm run test:desktop
npm run test:integrations
npm run test:ai
npm run test:agent
npm run test:generation
npm run test:complex
npm run test:workbench
npm run lint:skills
npm run sync:skills
npm run check:skills
$env:TK_CANVAS_TEST_EXE=(Get-Content release/latest.json -Raw | ConvertFrom-Json).executable
npm run test:desktop
```

各脚本有独立 TK_CANVAS_DATA，不操作正式项目。desktop 26 项基础回归；integrations 610 张递归素材、虚拟列表、MOSS、LoRA 和工作流只读预览，需实际 Toolkit 服务；ai 真实 WD14 和 DSH 连接；agent 3 项：本机 API 计划审核与撤销、勾选直接执行后 HTTP 立即改画布并回 PNG 快照与审计、选中对象显示完整参数与 MOSS bbox；设置 TK_CANVAS_TEST_LLM=1 才另测真实自然语言计划；complex 实际请求两源视觉，需本机模型与 WorkBuddy；workbench 9 项跑真实 CPU WD14 + 真实 LLM，断言两条视觉 HTTP 在时间上重叠、Skill 快照冻结、按所有者取消、格式门拒收、底栏计划与撤销、重启保留；generation 使用隔离服务器。测试合成图片仅是测试材料，不是产品占位。各脚本支持 TK_CANVAS_TEST_EXE 指定实际发布包。

ELECTRON_RUN_AS_NODE 在测试/启动器子环境清除。Native dialog 的路径由脚本注入，场景操作通过 UI；--tk-e2e 仅提供只读场景快照。Ctrl/Shift 操作、剪贴板、PNG 字节、保存重启、源 SHA 均有断言。

真实桌面入口修复：Windows PowerShell5.1 的有效策略 Restricted 拒绝原 ps1，隐藏控制台又吞掉错误。不能只在允许脚本的开发终端运行 & launch.ps1 当成验收。现使用 C# WinExe，桌面 .lnk 和 cmd 均不执行 PowerShell；策略保留 Restricted。`test:launcher` 对三条实际链验证可见 OS 窗口/真实 UI、隔离数据、中文空格参数、继承 ELECTRON_RUN_AS_NODE=1 和重复启动。测试中的 PowerShell 仅只读查询进程窗口，不参与应用启动。

`npm run test:resources`：Playwright 1.64.1 + 当前 Electron 真窗口，隔离数据验证紧凑导入栏、右键/键盘菜单、模板描述撤销与同步、真实 HTML5 拖放/MOSS bbox、千图目录终止及重启、16 件物件预览与外部清单连接。可用 TK_CANVAS_TEST_EXE 指定正式包。截图和 results.json 写 test-results/resources-*。58 项单元另校验原图摘要/许可、v1/v2→v3 备份和库目录联接边界；不会把静态预览当成交互验证。

本机正常更新窗口实测：computer-use 插件 26.1021.31345 的 @oai/sky（通过 node_repl 导入），list_windows 唯一定位实际发布路径；最小化窗口先 activate_window 再 get_window_state。当前桌面 click 曾报 coordinate input geometry is unavailable，重新观察后使用同一 API 的 press_key Alt_L+F4 正常触发应用 flush/关闭，进程和窗口消失，数据库内容核对保留。固定根启动器会立即退出并创建实际 app 子进程，launch_app 可能报告根入口无目标窗口；刷新 list_windows 后可定位真实版本窗口。不能把启动器的目标窗口提示当成应用未启动，也不能用强杀替代保存关闭。

## MCP 适配器

应用只提供本地 HTTP；`mcp/canvas_mcp.py` 是外层 stdio 适配器（纯标准库，需要时由宿主拉起）：

```powershell
runtime\python.exe -I -B mcp\canvas_mcp.py --url http://127.0.0.1:<port> --token <token>
# 或
$env:TK_CANVAS_URL="http://127.0.0.1:<port>"; $env:TK_CANVAS_TOKEN="<token>"
runtime\python.exe -I -B mcp\canvas_mcp.py
```

凭据与应用内 JSON/YAML 注册片段来自面板「Agent 计划与审核」的复制按钮，不要手工拼端口。
端到端验证：`npx vitest run tests/agent-mcp.test.ts`（真 Python + 真 AgentService，含图片块与审计断言）。

## skill 校验

`npm run sync:skills` 运行 `scripts/sync-skills.cjs`：从 `~/.dsh/skills`（可用 `DSH_HOME` 覆盖）抽取指定 skill 的二级标题分节，生成 `shared/ai-skill-sources.generated.ts`，并记录 `origin`、字节数与 SHA-256。`npm run check:skills` 只比对不写入，生成物与当前 skill 不一致时退出码 1。生成的 `.ts` 排除在 Prettier 之外（`.prettierignore`），否则格式化会让校验失败。`scripts/verify-live.cjs` 不是发布脚本，用于在真实数据副本上跑一次视觉反推（`TK_LIVE_DATA` 指定数据目录，`--user-data-dir` 绕开单实例锁，避免与正在运行的正式窗口抢单实例）。加 `TK_LIVE_TRANSPORT=bridge` 时会先按真实用户路径把「连接方式」切到 DSH 宿主桥接、选提供商与模型，再检测连接并开跑；`TK_LIVE_PROVIDER`/`TK_LIVE_MODEL` 可覆盖默认的 `opencode-go`/`deepseek-v4.1-flash`。

`npm run lint:skills` 调现成的 `skill-check@1.2.0`（MIT）检查 `skills/` 下的 SKILL.md 与会话元数据，
不自己实现校验器。当前 `skills/canvas-collage` 为 100/100、0 error 0 warning。
