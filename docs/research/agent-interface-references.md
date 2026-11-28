# Agent 可编程接口参考调研

> 面向 **TK Prompt Canvas**（Windows Electron，本地空间提示词 / 拼图工作台）的「Agent 可编程接口」设计参考。
>
> - 调研方式：联网只读（web_search / web_fetch，外网经 `http://127.0.0.1:7890` 代理）。**未**在本机安装任何软件、未上传任何本机内容、未修改项目已有文件。
> - 调研时间：2026-10 / 2026-11 期间抓取。规范与小节标题里给出的版本号是抓取当时的页面版本。
> - 写作规则：只写实际抓到的内容；抓不到就写「未找到 / 未复核」。**许可证以仓库 LICENSE 文件或 package.json 的 `license` 字段为准**，本文件标注的来源会写清楚（npm 元数据 / package.json / 仓库 README 徽章），两者不一致时并列，不替读者裁决。
> - 与项目约束的对接见文末第 5 节（`shared/model.ts` / `shared/scene/commands.ts` / preload allowlist 的落点）。

---

## 0. 给实现者的 TL;DR

1. **协议层选 MCP + stdio 起步**：桌面应用本体不实现 MCP server，而是由主进程拉起一个 stdio 子进程（Node 或 Python），子进程再用「本地回环 socket / 本地 HTTP」连回主进程。这是 Blender / Obsidian / Photoshop 三个真实项目的共同形状。
2. **工具粒度按「命令」而不是按「UI 动作」**：`scene.applyCommand`、`scene.getSnapshot`、`scene.renderPreview` 这类粗粒度工具，比 `click`、`drag` 这类细粒度动作稳定得多，也天然匹配 `shared/scene/commands.ts` 已有的命令入口。
3. **undo 粒度必须显式设计**：Figma 插件默认动作**不进** undo 历史（要 `figma.commitUndo()`），Excalidraw 用 `CaptureUpdateAction.IMMEDIATELY | EVENTUALLY | NEVER` 三档，Photoshop 用 `suspendHistory` / `resumeHistory` 合并成单条 history。三者是同一个问题的三种答案，本项目应显式引入「一次 Agent 调用 = 一条 undo 记录」。
4. **预览回传用 MCP `content` 数组的 `image` 类型**（base64 + `mimeType`），大图或可复用产物用 `resource_link`。不要发明自定义字段。
5. **能力自描述抄 Inkscape INX 与 Figma manifest**：静态声明（id / 参数 / 权限）与运行时代码分离，声明文件可被工具静态解析，这样 Agent 不执行代码也能知道能力边界。
6. **拼图布局直接用现成库**：矩形打包 `maxrects-packer`（MIT）或 `@mapbox/shelf-pack`（ISC）；摄影行式布局 `justified-layout`（npm 标 ISC、仓库 LICENSE 为 MIT，需自行确认）或 `react-photo-gallery`（MIT）；裁剪 `smartcrop`（MIT）。
7. **skill 目录规范已由 `agentskills.io` 正式化**：`SKILL.md` + `name`/`description` 两项必填、三级渐进式披露、`scripts/ references/ assets/` 三个约定目录。`find-skill` 只需扫 4 个约定路径 + 解析 frontmatter。
8. **校验器不必自己写**：`skill-check`（npm，MIT，周下载 ~34k）和 `skill-validator`（Go，MIT）的规则集可以直接照抄成本项目的校验函数，两者都给出了逐条 rule id 与阈值。

---

## 1. MCP（Model Context Protocol）落地实践

### 1.1 可直接采用的结论

1. **工具定义就用规范里的 8 个字段，别自创**：`name`、`title`、`description`、`icons`、`inputSchema`、`outputSchema`、`annotations`、`execution.taskSupport`。其中 `name` 硬约束：1–128 字符、大小写敏感、只允许 `A-Z a-z 0-9 _ - .`、服务器内唯一（示例 `getUser`、`DATA_EXPORT_v2`、`admin.tools.list`）。
2. **`inputSchema` 是 JSON Schema（无 `$schema` 时默认 2020-12），必须是合法对象，不能是 `null`**；无参数工具官方推荐写 `{"type":"object","additionalProperties":false}`，而不是空对象。
3. **错误分两层，别混**：协议错误走 JSON-RPC `error`（如 `-32602 Unknown tool`）；工具执行失败用 `result.isError: true` + `content` 里的文本说明，且文本要能让模型自我纠正。客户端 SHOULD 把执行错误交给模型、MAY 才把协议错误交给模型。
4. **本地桌面应用优先 stdio；需要多客户端/远程再上 Streamable HTTP**。理由不是性能，而是生命周期：stdio 的 server 是客户端的子进程，客户端退出即回收，天然解决「孤儿进程」；Streamable HTTP 要自己处理会话（`MCP-Session-Id`）、`Origin` 校验、DELETE 收尾。
5. **Streamable HTTP 的 MUST 清单要逐条落实**：校验 `Origin`（防 DNS rebinding，无效回 403）；本地只绑 `127.0.0.1` 不绑 `0.0.0.0`；POST 的 `Accept` 必须同时含 `application/json` 与 `text/event-stream`；后续请求必须带 `MCP-Protocol-Version` 头；会话缺失回 400 / 失效回 404 且客户端要重新 Initialize。
6. **图片回传用 `image` content 项**：`{"type":"image","data":"<base64>","mimeType":"image/png","annotations":{...}}`；可复用的产物用 `resource_link`（`uri`/`name`/`description`/`mimeType`），注意规范明确「`resource_link` 不保证出现在 `resources/list` 结果里」。

### 1.2 规范版本现状

规范站点的版本标签页当前列出多个版本，抓取时可见：`2026-07-28`（latest）、`2025-11-25`、`2025-06-18`、`2025-03-26`、`2024-11-05`。本节逐字要点取自 **2025-11-25**。实现时先确认目标客户端支持的版本，不要默认 latest。

### 1.3 `tools/list` / `tools/call` 的形状

能力声明：

```json
{ "capabilities": { "tools": { "listChanged": true } } }
```

`tools/list` 请求（支持 cursor 分页）：

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/list",
  "params": { "cursor": "optional-cursor-value" }
}
```

响应 `result.tools[]` + 可选 `nextCursor`。

`tools/call` 请求：

```json
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/call",
  "params": { "name": "scene.applyCommand", "arguments": {} }
}
```

Tool 定义字段（逐条来自规范页）：

| 字段                    | 说明                                                      |
| ----------------------- | --------------------------------------------------------- |
| `name`                  | 1–128 字符，`A-Z a-z 0-9 _ - .`，服务器内唯一             |
| `title`                 | 可选，人类可读显示名                                      |
| `description`           | 工具语义说明，模型据此选工具                              |
| `icons`                 | `src` / `mimeType` / `sizes`                              |
| `inputSchema`           | JSON Schema，默认 2020-12；MUST 是合法对象，不能为 `null` |
| `outputSchema`          | 可选；若提供，`structuredContent` MUST 符合它             |
| `annotations`           | 客户端 MUST 视为不可信，除非服务器可信                    |
| `execution.taskSupport` | `forbidden` \| `optional` \| `required`，默认 `forbidden` |

结果内容类型（`content` 数组，逐项可带 `annotations`）：

| `type`          | 关键字段                                 | 备注                          |
| --------------- | ---------------------------------------- | ----------------------------- |
| `text`          | `text`                                   | 最常用                        |
| `image`         | `data`（base64）、`mimeType`             | 截图 / 预览回传               |
| `audio`         | `data`、`mimeType`（如 `audio/wav`）     |                               |
| `resource_link` | `uri`、`name`、`description`、`mimeType` | 不保证出现在 `resources/list` |
| `resource`      | 内嵌 `resource:{uri,mimeType,text}`      | 用前应实现 resources 能力     |

`annotations` 支持 `audience`、`priority`、`lastModified`。

结构化结果：`structuredContent` 是 JSON 对象；**有 `outputSchema` 时必须符合**；向后兼容建议同时把同一份 JSON 序列化进一个 `text` 项。

### 1.4 两种传输的差别与选择理由

| 维度     | stdio                                  | Streamable HTTP                                                            |
| -------- | -------------------------------------- | -------------------------------------------------------------------------- |
| 形态     | 客户端把 server 当子进程拉起           | server 独立进程，可被多个客户端连                                          |
| 端点     | stdin / stdout                         | **单一 MCP endpoint** 同时支持 POST 与 GET（例 `https://example.com/mcp`） |
| 分帧     | 换行分隔；**消息内不得含换行**         | HTTP body / SSE 事件                                                       |
| 日志     | stderr 随便写，客户端不得当错误        | 走 HTTP 响应，无等价通道                                                   |
| 生命周期 | 随父进程生死                           | 需 `MCP-Session-Id` + `DELETE` 显式收尾                                    |
| 安全要点 | 由父进程信任模型决定                   | MUST 校验 `Origin`；本地 SHOULD 只绑 `127.0.0.1`；SHOULD 实现鉴权          |
| 适用     | 本地桌面应用、单客户端、需要读本机文件 | 多客户端、远程、需要服务端主动推送                                         |

Streamable HTTP 的细节坑（都会真实咬人）：

- POST 输入若是 response/notification，成功回 **202 无 body**；若是 request，回 `text/event-stream` 或 `application/json`，**客户端两种都要支持**。
- SSE 可选 `event id` 支持 `Last-Event-ID` 续传；可在不结束流的情况下断开让客户端 poll，并给 `retry` 字段；响应发出后 SHOULD 结束流。
- **断线不等于取消**：取消要显式发 `CancelledNotification`。
- GET 可另开独立 SSE 流（服务端主动消息），服务端不接受则回 405。
- 同一消息只能发在一条流上，**禁止广播**。
- `MCP-Session-Id` 要求全局唯一、密码学安全、可见 ASCII 0x21–0x7E；缺头回 400，失效回 404。
- 旧客户端探测：先 POST InitializeRequest；若 400/404/405，则 GET 期待首个 `endpoint` 事件，据此判定旧 HTTP+SSE（2024-11-05 的形态，已被替代）。
- 规范允许自定义传输，但 MUST 保持 JSON-RPC 与生命周期语义。

### 1.5 SDK 现状

官方 SDK 分三档（`modelcontextprotocol.io/docs/2025-11-25/sdk`）：

- **Tier 1**：TypeScript（`modelcontextprotocol/typescript-sdk`）、Python（`modelcontextprotocol/python-sdk`）、C#、Go
- **Tier 2**：Java、Rust
- **Tier 3**：Swift、Ruby、PHP、Kotlin

共同能力：建 server（tools/resources/prompts）、建 client、本地与远程传输、类型安全的协议合规。

**TypeScript SDK**（npm 元数据核对）：包名 `@modelcontextprotocol/sdk`，最新 `1.32.2`，`license: MIT`，`engines.node >= 18`，ESM + CJS 双导出，`exports` 含 `./server`、`./client`、`./validation`、`./experimental`、`./validation/ajv`、`./validation/cfworker`、`./experimental/tasks`。依赖里可见 `ajv`、`zod`、`hono`、`express`、`jose`、`express-rate-limit`、`eventsource` —— 说明官方 SDK 自带 HTTP + SSE + OAuth 相关依赖，不必自己拼。

**Python SDK**（README，MIT，要求 Python 3.11+）：

- 包名 `mcp`；安装 `uv add "mcp[cli]"` 或 `pip install "mcp[cli]"`；`cli` extra 提供 `mcp dev` / `mcp run` / `mcp install`。
- 当前 README 的最小 server 是 **v2 风格**，注意不是流传更广的 `FastMCP`：

```python
from mcp.server import MCPServer

mcp = MCPServer("Demo")

@mcp.tool()
def add(a: int, b: int) -> int:
    """Add two numbers."""
    return a + b

@mcp.resource("greeting://{name}")
def greeting(name: str) -> str:
    return f"Hello, {name}!"
```

要点：不手写 JSON Schema（`a: int` 即 schema），无请求解析/校验代码。`uv run mcp dev server.py` 用 MCP Inspector 打开。

- Client 片段：

```python
from mcp import Client

async with Client("http://localhost:8000/mcp") as client:
    result = await client.call_tool("add", {"a": 1, "b": 2})
    print(result.structured_content)
```

URL 形式即 Streamable HTTP；也可走 stdio 子进程或自定义传输。

- 启动：`uv run mcp run server.py --transport streamable-http`。
- **两代写法差异**：旧代码广泛用 `from mcp.server.fastmcp import FastMCP`；新 README 已改为 `MCPServer`。实现时按实际装到的版本核对，不要混抄。

### 1.6 桌面应用是怎么把能力暴露成 MCP 的（4 个真实例子）

这是本节最值得抄的部分：**没有一个是「把 MCP server 编译进应用」。全都是「应用内起一个本地服务 + 外面套一层 MCP server」**。

| 项目                                                                                   | 许可证   | 宿主侧                                                                                    | MCP 侧                                           | 连接方式                                                                                                                           |
| -------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Blender（`ahujasid/blender-mcp` → PyPI `mcp-for-blender`）                             | MIT      | Blender addon（`addon.py`）在应用内起 **TCP socket server**                               | Python MCP server（`src/blender_mcp/server.py`） | 裸 TCP socket + JSON：请求 `{type, params}`，响应 `{status, result\|message}`。默认 `BLENDER_HOST=localhost` / `BLENDER_PORT=9876` |
| Photoshop（`muhwagwa0112/photoshop-full-mcp` v2）                                      | 未复核   | Photoshop UXP Manifest v5 panel，监听 **authenticated 127.0.0.1**，端口段 **38452–38462** | Node/TS MCP server over stdio                    | 本地 HTTP + 短时 128-bit `port-code` 配对                                                                                          |
| Photoshop（`CORE-Automate-WSS/photoshop-mcp`）                                         | 未复核   | UXP 插件面板内填 URL 点 Connect                                                           | MCP server                                       | **WebSocket**，默认 `ws://localhost:8765`                                                                                          |
| Obsidian（`coddingtonbear/obsidian-local-rest-api` + `cyanheads/obsidian-mcp-server`） | 未复核   | 社区插件在 vault 内起**带鉴权的 REST API**                                                | 独立 MCP server，支持 STDIO 或 Streamable HTTP   | HTTP + API key（`OBSIDIAN_API_KEY`）                                                                                               |
| Figma（官方 `figma-mcp-server`）                                                       | 闭源服务 | 远程 `https://mcp.figma.com/mcp` 或经 Figma 桌面 app 的本地 server                        | 官方托管                                         | 桌面版是本地进程，需 Dev/Full seat                                                                                                 |

值得直接抄的设计点：

- **Blender 的 `look` 工具**是「预览回传」的范本：一个工具同时支持视口 / 相机 / 多角度 / 多帧 / 四种着色（solid、material、rendered、wireframe、xray），也支持直接显示渲染图或图片文件。
- **Blender 的安全开关**：`BLENDER_MCP_SAFE_MODE=1` 在执行前静态校验待运行脚本，拦截文件读写、起进程、网络、常驻安装；被拦的脚本连原因一起回给 AI，让它改写而不是撞墙。
- **Photoshop 的执行链**可以当生产级模板：schema 校验 → capability/risk policy → FIFO 队列 → `executeAsModal` → **一次 history 分组** → before/after 状态校验。而且默认**隐藏**原始 `batchPlay`，`PS_MCP_ADVANCED=confirm` 只放行无参 `deselect` / `invert`，其余 raw descriptor 与 raw JSX 在执行前拒绝。
- **Photoshop 的配对流程**：短时 `port-code` 只在可信本地 Windows 对话框显示，配 `photoshop_pairing_begin` + `photoshop_host_describe`，以 `bridge.connected: true` 作为首个成功判据。这比 Blender 的裸端口安全得多。
- **Kubernetes（`Flux159/mcp-server-kubernetes`，npm `mcp-server-kubernetes` 4.2.1，MIT）的安全设计**：非破坏模式（只读，或只 create/update）、`kubectl get secrets` 的 **Secrets masking**、可选 OpenTelemetry 观测。它的认证优先级链也值得抄：`KUBECONFIG_YAML` > `KUBECONFIG_JSON` > `K8S_SERVER`+`K8S_TOKEN` > in-cluster > `KUBECONFIG_PATH` > `KUBECONFIG` > `~/.kube/config`。

它们踩过的坑（都是 README / issue 里明写的，不是推测）：

| 坑           | 表现                                                                                                       | 对策                                                                                                |
| ------------ | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 进程生命周期 | 多开 MCP server 抢同一宿主端口；GUI 启动的客户端不继承终端 PATH，`spawn uvx ENOENT`                        | Blender README 明确要求**只跑一个 server 实例**；用绝对路径或 `cmd /c` 包裹，改完要**完全退出重开** |
| 鉴权         | Blender 的 socket server **无鉴权无加密**，能连端口的人就能在 Blender 里跑 Python                          | 学 Photoshop：`127.0.0.1` + 端口段 + 一次性配对码                                                   |
| 解释器抢夺   | CONDA/pyenv 抢走解释器                                                                                     | `--python 3.11` + `UV_PYTHON_PREFERENCE=only-managed`                                               |
| 大 payload   | Kubernetes 大集群出现 `spawnSync ENOBUFS`（Node 默认 1MB buffer）                                          | 设 `SPAWN_MAX_BUFFER`（示例 `5242880`）                                                             |
| 主线程阻塞   | Blender 下载 HDRI 在主线程导致 UI 冻结；分辨率每档文件约 4 倍大                                            | 长任务拆小步、异步化，别塞进主线程同步调用                                                          |
| 超时         | 长操作被客户端超时切断                                                                                     | 拆成多个小工具步骤；规范里也要求客户端 **SHOULD 实现超时**                                          |
| 传输误开     | Kubernetes 的 Streamable HTTP 必须显式 `ENABLE_UNSAFE_STREAMABLE_HTTP_TRANSPORT=1`（名字自带 unsafe 警告） | 默认关，显式开，`/mcp` 支持 POST/GET/DELETE                                                         |
| 图片返回     | base64 直接塞 `content` 会撑爆上下文                                                                       | 小图用 `image`；大图 / 可复用产物用 `resource_link`                                                 |

**Figma 官方还额外给了一条结构性结论**（值得整套照搬）：MCP server 只暴露**单个 tool**，而「用哪些工具、什么顺序、怎么用结果」交给 **skill** 层。官方原话是「Skills don't replace the MCP connection or add new capabilities」。也就是说：**MCP 负责「能不能」，skill 负责「怎么用」**——这正好对应本项目「六个内置 Skill 组 + Agent 计划」的现状。

### 1.7 图片 / 二进制返回的官方做法

规范给的做法只有两条路，没有第三条：

1. **`image` content 项（内嵌 base64）**
   ```json
   {
     "type": "image",
     "data": "iVBORw0KGgo...",
     "mimeType": "image/png",
     "annotations": { "audience": ["assistant"], "priority": 0.5 }
   }
   ```
   适合：视口截图、小尺寸预览、需要模型直接「看」的图。
2. **`resource_link`（引用）**
   ```json
   {
     "type": "resource_link",
     "uri": "file:///.../preview.png",
     "name": "canvas-preview",
     "description": "当前画布 1024x768 预览",
     "mimeType": "image/png"
   }
   ```
   适合：大图、多张图、需要重复引用的产物。注意规范明确：**`resource_link` 不保证出现在 `resources/list` 结果里**，所以别指望客户端能反查。
3. 若要把二进制**内嵌**进结果并让客户端能读，用 `resource` 内容项，但这时服务器应实现 `resources` 能力。

> 未找到：规范里**没有**给出图片体积/尺寸的硬性上限或分块规则。是否要自己加 `maxBytes` 由实现决定（Photoshop 类项目普遍自己卡 limit）。这一条明确标为「未找到」，不要照抄成「规范要求 X」。

### 1.8 对本项目的落点建议

- 主进程不实现 MCP；新增 `agent-bridge`（stdio 子进程），由 `electron/preload.ts` 之外的主进程代码用 **具名 allowlist** 管理可调用能力，Renderer 依旧无 Node 权限。
- 工具设计映射到既有命令入口：`scene.getSnapshot()`、`scene.listNodes()`、`scene.applyCommand({commands:[...]})`、`scene.renderPreview({width,height,format})`、`skills.list()`、`skills.read(name)`。**不要**给 Agent 一条能绕过 `shared/scene/commands.ts` 的旁路。
- 一次 `scene.applyCommand` 调用对应**一次 undo 记录**（见 2.3 的三家做法）。
- 工具名用点号分层（`scene.applyCommand`、`skills.read`），符合规范允许的字符集，也和 Photoshop 的 `ps.doc.get_active` 风格一致。

### 1.9 证据链接

- MCP 规范 · Tools：<https://modelcontextprotocol.io/specification/2025-11-25/server/tools>
- MCP 规范 · Transports：<https://modelcontextprotocol.io/specification/2025-11-25/basic/transports>
- MCP 官方 SDK 列表：<https://modelcontextprotocol.io/docs/2025-11-25/sdk>
- Python SDK README（MIT，`mcp` 包）：<https://raw.githubusercontent.com/modelcontextprotocol/python-sdk/main/README.md>
- TypeScript SDK npm 元数据（MIT，1.32.2）：<https://registry.npmjs.org/@modelcontextprotocol/sdk/latest>
- Blender MCP（MIT）：<https://github.com/ahujasid/blender-mcp> · README：<https://raw.githubusercontent.com/ahujasid/blender-mcp/main/README.md>
- Figma MCP 官方文档：<https://developers.figma.com/docs/figma-mcp-server>
- Photoshop MCP（WebSocket / UXP）：<https://github.com/CORE-Automate-WSS/photoshop-mcp>
- Photoshop Full MCP v2（127.0.0.1 + 端口段 + 配对码）：<https://github.com/muhwagwa0112/photoshop-full-mcp>
- Obsidian Local REST API：<https://github.com/coddingtonbear/obsidian-local-rest-api>
- Obsidian MCP Server：<https://github.com/cyanheads/obsidian-mcp-server>
- Kubernetes MCP（MIT）：<https://github.com/Flux159/mcp-server-kubernetes>
- 另一 Kubernetes MCP（原生 API 而非包 kubectl）：<https://github.com/containers/kubernetes-mcp-server>

---

## 2. 创作类桌面应用的可编程 / 自动化接口设计

### 2.1 可直接采用的结论

1. **能力自描述 = 静态声明文件 + 运行时代码分离**。Inkscape 用 `.inx`（XML，声明 `<name>`/`<id>`/`<param>`/`<effect>`/`<script>`）；Figma 用 `manifest.json`（`documentAccess`、`networkAccess.allowedDomains`）；Krita 用 `.desktop`（`X-KDE-Library`、`ServiceTypes=Krita/PythonPlugin`）。三者的共同点：Agent **不执行代码**就能静态解析出「有哪些能力、参数是什么、要什么权限」。
2. **批量原子操作要有一个「模态/事务」入口**。Photoshop 是 `executeAsModal(fn)`；Figma 是插件整个生命周期本身就是一个事务；Krita/Inkscape 靠脚本一次性改完文档。没有这个入口，Agent 的连续操作会产生几十条碎 undo。
3. **undo 粒度必须显式声明**（三家三种答案，都值得抄）：
   - Figma：**默认插件动作不进 undo**，要 `figma.commitUndo()` 才提交；`figma.triggerUndo()` 回退到上次 commit。
   - Excalidraw：`updateScene({captureUpdate})` 三档 `IMMEDIATELY` / `EVENTUALLY` / `NEVER`。
   - Photoshop：`hostControl.suspendHistory({documentID, name})` 返回 `suspensionID`，`resumeHistory(suspensionID, commit)` 合并为单条；`commit:false` 回滚到 suspend 点。
4. **快照 / 预览回传用「差分 + 快照」双轨**。tldraw 的 `getSnapshot()` 返回 `{document, session}`（`document` = pages/shapes/assets，`session` = 当前页/相机/选区），`loadSnapshot()` 可只载其一；Excalidraw 有 `getSceneElements()` / `getSceneElementsIncludingDeleted()` / `getAppState()`。
5. **权限模型要「清单化 + 用户可见」**。Figma 的 `networkAccess.allowedDomains` 清单会**显示在插件 Community 页**；`["none"]` 完全禁网；`["*"]` 必须写 `reasoning`。这是「让用户能审」的最好范例。
6. **反面教材**：把实时协作状态（`collaborators`）与 UI 状态混进 undo 栈；不设 `documentAccess: 'dynamic-page'` 导致打开大文件时全量加载并弹「Loading n pages for plugin…」；把 `batchPlay` 这类 raw descriptor 直接暴露给模型。

### 2.2 逐个应用的事实与设计要点

#### Figma（Plugin API + REST API）

- **undo**：官方文档明确「By default, plugin actions are not committed to undo history」。示例代码：

```ts
figma.createRectangle();
figma.createEllipse();
figma.closePlugin(); // 第一次 undo 会同时撤掉矩形和椭圆

figma.createRectangle();
figma.commitUndo(); // 提交一个「可撤销边界」
figma.createEllipse();
figma.closePlugin(); // 第一次 undo 只撤椭圆
```

另有 `figma.triggerUndo()`：撤到上一次 `commitUndo()` 的状态。

- **manifest 权限**：`documentAccess: 'dynamic-page'` 为**所有新插件必需**；省略会导致多页文件触发额外页面加载并弹通知。`networkAccess` 结构：`allowedDomains`（必填，至少一项）、`reasoning`（当含 `"*"` 或本地/开发服务器时必填）、`devAllowedDomains`。匹配模式支持 `["none"]`、`["*"]`、`["*.example.com"]`、`http/https/ws/wss` 前缀、以及具体路径（`api.example.com/rest/get`）；`file` 等其他 scheme 不允许；`http://localhost:3000` 这类带端口的写法允许。
- **MCP 分层**：见 1.6，官方明确 tool 与 skill 分层。

#### Blender（Python `bpy`）

- 脚本形态：`import bpy`，通过 `bpy.ops.*` 与数据 API 操作场景；MCP 层封装成 `execute_blender_code` 这种「直接跑代码」的工具——这是**能力最大化但权限最小化最差**的一端，只能靠 `BLENDER_MCP_SAFE_MODE` 事后校验补救。
- 对本项目的启示：**不要**给 Agent「执行任意 JS」的入口。TK Prompt Canvas 已经有 `shared/scene/commands.ts` 这个命令层，应该只暴露结构化命令。

#### Krita（PyKrita）

- Python 插件机制（`docs.krita.org`）：脚本由两件东西组成——**脚本目录** + **`.desktop` 文件**，都必须放在 Krita 资源目录下的 `pykrita/` 子目录；不启用就不会加载，需要在 Settings → Configure Krita → Python Plugin Manager 里显式勾选。
- `.desktop` 内容（逐字）：

```ini
[Desktop Entry]
Type=Service
ServiceTypes=Krita/PythonPlugin
X-KDE-Library=myplugin
X-Python-2-Compatible=false
X-Krita-Manual=myPluginManual.html
Name=My Own Plugin
Comment=Our very own plugin.
```

- 插件必须是 Python module：目录里要有 `__init__.py`（内容 `from .myplugin import *`）和 `myplugin.py`。
- 脚本里 `from krita import *`，通过 `Krita.instance()` 访问文档/窗口/动作，例如 `Krita.instance().createDocument(512, 512, "Python test document", "RGBA", "U8", "", 120.0)`、`Krita.instance().activeWindow().addView(d)`、`Krita.instance().action('python_scripter').trigger()`。
- Extension 模式的骨架：

```python
from krita import *

class MyExtension(Extension):
    def __init__(self, parent):
        super().__init__(parent)
    def setup(self):
        pass
    def createActions(self, window):
        action = window.createAction("myAction", "My Script", "tools/scripts")

Krita.instance().addExtension(MyExtension(Krita.instance()))
```

- 值得抄：**「注册表 + 显式启用」**两段式——声明（`.desktop`）与实现（`.py`）分离，且默认关闭。这正好对应本项目「Agent 能力默认关、用户显式开」。

#### Inkscape（Extensions，`inkex`）

- 每个扩展由 `something.inx`（XML 声明）+ `something.py`（实现）组成，都放在 Inkscape 扩展目录（Preferences → System → "Inkscape extensions" 可查路径）。
- INX 能声明：扩展类型（input / output / effect）、解释器、依赖、参数、参数 GUI（含 `notebook` + `page`）、Extensions 菜单子项、翻译字符串。
- 最小示例（逐字）：

```xml
<?xml version="1.0" encoding="UTF-8"?>
<inkscape-extension xmlns="http://www.inkscape.org/namespace/inkscape/extension">
  <name>Stronger Text</name>
  <id>org.inkscape.text.strongertext</id>
  <effect>
    <object-type>all</object-type>
    <effects-menu>
      <submenu name="Text"></submenu>
    </effects-menu>
  </effect>
  <script>
    <command location="inx" interpreter="python">stronger_text.py</command>
  </script>
</inkscape-extension>
```

- 参数类型：`int|float|string|bool`，带 `min`/`max`/`gui-text`/默认值。Python 侧 `import inkex`，继承 `inkex.TextExtension` 等基类；`inkex.py` API 参考在 GitLab（Inkscape ≥ 1.0）。
- **这是「能力自描述」的最佳教科书**：参数、范围、GUI、菜单位置、解释器全在一份 XML 里，Agent 与 UI 可以共用同一份声明。

#### Excalidraw（`updateScene` + `CaptureUpdateAction`）

- API 面：`updateScene({elements, appState, collaborators, captureUpdate})`；`getSceneElements()`、`getSceneElementsIncludingDeleted()`、`getAppState()`、`addFiles()`、`resetScene()`、`history.clear()`、`setToast()`、`refresh()`。
- `captureUpdate` 三档（逐字语义）：

| 值                                | 含义                                      | 典型用途             |
| --------------------------------- | ----------------------------------------- | -------------------- |
| `CaptureUpdateAction.IMMEDIATELY` | 立即进 undo/redo 栈                       | 多数本地更新         |
| `CaptureUpdateAction.EVENTUALLY`  | 不立即捕获，随后续 `IMMEDIATELY` 一起入栈 | 异步多步流程的中间态 |
| `CaptureUpdateAction.NEVER`       | 永不进栈                                  | 远端更新、场景初始化 |

- **重要边界**：未被观察的 `appState` 与 `collaborators` **无论传什么 `captureUpdate` 都不会进 undo 栈**。
- 源码位置（社区整理可核对）：`packages/element/src/store.ts:38-71`（枚举定义）、`packages/excalidraw/history.ts`（undo 时用 `CaptureUpdateAction.IMMEDIATELY` 重放）。
- 许可证：Excalidraw 仓库标注 MIT（本轮未打开 LICENSE 原文复核，标为**待核**）。

#### tldraw（快照 API + 许可证陷阱）

- `editor.getSnapshot(): TLEditorSnapshot`；`editor.loadSnapshot(snapshot, opts?)`；`getSnapshot(editor.store)` 返回 `{document, session}`——`document` 是内容（pages、shapes、assets），`session` 是每用户状态（当前页、相机、选区）。可只存/只载其一。
- `history` 是 `HistoryManager<TLRecord>`，通过 `protected readonly history` 暴露。
- **许可证是硬约束**：tldraw SDK 采用自有许可——**非商业免费，商业需付费**；hobby license 下画布上**必须显示 "made with tldraw" 水印**；商业版需要 `licenseKey`（`<Tldraw licenseKey="tldraw-..." />`），且软件内含校验 license key 与保证水印显示的技术措施。→ 对本项目：**不要**把 tldraw 当作可自由内嵌的画布内核；它也不适合被「抄实现」，只适合抄 API 形状。

#### Photoshop（UXP + `executeAsModal`）

- `executionContext.hostControl.suspendHistory({documentID, name})` → 返回 `suspensionID`；`resumeHistory(suspensionID, commit)` 合并为单条 history。`commit` 默认 `true`；`false` 则回滚到 suspend 点。可给 `suspensionID.finalName` 赋新名覆盖原 `name`。
- 只在 suspend 与 resume 之间**确实改过文档**时才创建 history 条目。
- 模态作用域结束时自动 resume：正常返回 → 提交；抛异常 → **取消**（回滚）。
- `batchPlay` 的 `historyStateInfo` **自 Photoshop 2022 起弃用**，官方要求改用 `executeAsModal` 的 history suspension。这是「旧机制被新机制取代」的实证，抄的时候别抄旧的。
- 两个真实 MCP 封装的架构见 1.6。

#### Rive / Cavalry（本轮只拿到表层）

- **Rive**：官方文档有 Web JS runtime 的 `new Rive({...})` / `riveInstance.cleanup()`；核心可编程面是 **State Machine + Data Binding**（ViewModel / 数据绑定，把外部数据接到状态机）。是否有可用的「脚本化编辑」API：**未找到**（Rive 编辑器本身闭源，对外主要是 runtime 播放层）。
- **Cavalry**：有官方 **JavaScript 脚本**（`cavalry.studio/docs/tech-info/scripting/`），`api` 模块提供 `api.load(filePath)`、`api.exec(scriptId)` 等；社区有 `scenery-io/cavalry-types`（Cavalry 的 TypeScript 定义，npm）。Cavalry 编辑器为闭源商业软件；`cavalry-types` 的许可证**未复核**。

### 2.3 五个设计维度的横向对比

| 维度         | Figma                           | Excalidraw                         | Photoshop UXP                         | Inkscape             | Krita                | tldraw                                    |
| ------------ | ------------------------------- | ---------------------------------- | ------------------------------------- | -------------------- | -------------------- | ----------------------------------------- |
| 能力自描述   | manifest（`networkAccess` 等）  | TS 类型 + 运行时 API               | manifest v5 + capability policy       | **`.inx` XML**       | `.desktop`           | TS 类型                                   |
| 批量原子操作 | 插件生命周期                    | 一次 `updateScene`                 | **`executeAsModal`**                  | 一次脚本执行         | 一次脚本执行         | `editor.batch`（未复核细节）              |
| undo 粒度    | `commitUndo()` 边界             | `captureUpdate` 三档               | `suspendHistory`/`resumeHistory`      | Qt undo 栈（未复核） | Qt undo 栈（未复核） | `history` 管理器                          |
| 快照 / 预览  | `figma.*` 节点读取              | `getSceneElements` / `getAppState` | 文档 descriptor                       | SVG 文档树           | 文档/图层 API        | **`getSnapshot` → `{document, session}`** |
| 权限模型     | **域名清单 + Community 页公示** | 无（浏览器同源）                   | capability/risk policy + 一次性 token | 无                   | 显式插件启用         | license key + 水印                        |

### 2.4 值得抄 / 不要抄

**值得抄**

- Inkscape 的「一份 XML 声明全部参数与菜单位置」→ 本项目可以给每个 Agent 能力写一份静态声明（JSON），Agent 与 UI 共用。
- Photoshop 的「模态执行 + 一次 history 分组 + before/after 状态校验」→ 本项目一次 `applyCommand` 就是一条 undo。
- Figma 的「权限清单会公示给用户」→ 本项目设置页应列出「Agent 能做什么」，且默认关闭写操作。
- Excalidraw 的「三档 capture 语义」→ 本项目至少要区分「Agent 主动操作（进 undo）」与「Agent 回放/远端同步（不进 undo）」。
- tldraw 的「`document` 与 `session` 分离」→ 本项目快照也应拆成「项目内容」与「视图状态（相机/选中）」，避免每次 Agent 操作都污染视图状态。

**不要抄（反面教材）**

- Blender 的 `execute_blender_code`（任意代码执行）作为默认能力——除非有强沙箱与用户显式开关。
- Blender 的裸 TCP socket 无鉴权。
- Figma 省略 `documentAccess: 'dynamic-page'` 的老写法（会导致多页文件全量加载）。
- Photoshop 的 `batchPlay` raw descriptor 直通模型（该团队自己都把 raw 默认隐藏了）。
- tldraw 作为可自由内嵌的画布内核（许可与水印约束）。

### 2.5 证据链接

- Figma `commitUndo`：<https://developers.figma.com/docs/plugins/api/properties/figma-commitundo/>
- Figma `figma` 对象（`commitUndo` / `triggerUndo`）：<https://developers.figma.com/docs/plugins/api/figma/>
- Figma 插件 manifest（`documentAccess` / `networkAccess`）：<https://developers.figma.com/docs/plugins/manifest/>
- Excalidraw API：<https://docs.excalidraw.com/docs/@excalidraw/excalidraw/api/props/excalidraw-api>
- Excalidraw `history.ts` 源码：<https://github.com/excalidraw/excalidraw/blob/master/packages/excalidraw/history.ts>
- Excalidraw 历史机制整理（社区，含 `store.ts:38-71` 行号）：<https://deepwiki.com/excalidraw/excalidraw/2.3-history-and-undoredo>
- Photoshop `executeAsModal`（history suspension）：<https://developer.adobe.com/photoshop/uxp/2022/ps-reference/media/executeasmodal>
- Photoshop `batchPlay`（`historyStateInfo` 弃用说明）：<https://developer.adobe.com/photoshop/uxp/ps_reference/media/batchplay/>
- Krita Python 插件 HOWTO：<https://docs.krita.org/en/user_manual/python_scripting/krita_python_plugin_howto.html>
- Krita 脚本入门：<https://docs.krita.org/en/user_manual/python_scripting/introduction_to_python_scripting.html>
- Inkscape INX 描述格式：<https://inkscape.gitlab.io/extensions/documentation/authors/inx-overview.html>
- Inkscape 第一个文本扩展教程：<https://inkscape.gitlab.io/extensions/documentation/tutorial/my-first-text-extension.html>
- Inkscape Extensions 总览：<https://inkscape.org/develop/extensions/>
- tldraw Editor（`getSnapshot` / `loadSnapshot` / `history`）：<https://tldraw.dev/reference/editor/Editor>
- tldraw 快照示例：<https://tldraw.dev/examples/snapshots>
- tldraw 许可证：<https://tldraw.dev/community/license> · LICENSE.md：<https://github.com/tldraw/tldraw/blob/main/LICENSE.md> · license key：<https://tldraw.dev/sdk-features/license-key>
- Rive Web JS runtime：<https://rive.app/docs/runtimes/web/web-js> · Data Binding：<https://rive.app/blog/getting-started-with-data-binding>
- Cavalry 脚本入门：<https://cavalry.studio/docs/tech-info/scripting/scripting-getting-started/> · api 模块：<https://cavalry.studio/docs/tech-info/scripting/api-module/> · TS 类型：<https://github.com/scenery-io/cavalry-types>

---

## 3. 拼图 / 版面自动排版算法与可复用开源实现

### 3.1 可直接采用的结论

1. **矩形打包（图集 / 自由拼贴）用 `maxrects-packer`**（npm 3.0.0，**MIT**，零运行时依赖，周下载 ~109k，2026-10 仍在更新）。`new MaxRectsPacker(w, h, padding, {smart, pot, square, allowRotation, border})`，`addArray(items)` 会把 `x`/`y`/`rot` **写回原对象**（注意副作用），`next()` 封箱，`save()`/`load()` 支持增量复用。
2. **只要「把一堆矩形塞进近正方形、要 fill 率」就用 `potpack`**（npm 2.1.0，**ISC**，mapbox，周下载 ~17.9M）。返回 `{w, h, fill}`；**ESM only**，且会排序并改写输入数组。
3. **摄影类「两端对齐行式布局」用 `justified-layout`**（Flickr 官方算法，`targetRowHeight` 默认 320、`targetRowHeightTolerance` 默认 0.25、`maxNumRows`、`forceAspectRatio`、`showWidows` 默认 `true`、`fullWidthBreakoutRowCadence`）。**许可证存在分歧**：npm 元数据标 `ISC`，仓库 LICENSE 文件是 MIT（Copyright 2019 SmugMug, Inc.）——落地前必须自己确认，别直接写「MIT」或「ISC」。
4. **要「全局最优行高」而非贪心，用 `react-photo-gallery` 的算法思路**（npm 8.0.0，**MIT**）：把行布局建模成**改编自 Knuth–Plass 换行算法**的图最短路径——节点是照片断点，边是一行，代价是目标行高与实际行高之差，Dijkstra 求最短；`limitNodeSearch` 控制搜索邻居数。
5. **内容感知裁剪用 `smartcrop`**（npm 2.0.5，**MIT**，jwagner/smartcrop.js ~13k stars）。流程：Laplace 找边 → 肤色区 → 高饱和区 → `boost` 区域加权 → 滑动窗口候选 → 重要性函数排序 → 取最优；`ruleOfThirds` 可关（**这是三分法在实现层唯一真实可用的开关**）。
6. **「三分法 / 黄金分割」不要找库，找参数**：业界实现里它就是 `smartcrop` 的 `ruleOfThirds`，或你在打分函数里加的一项权重。**未找到**专门实现「黄金分割构图」的可复用 JS 库——这一条如实标注为未找到。

### 3.2 库清单（许可证 + 维护状态）

| 库                       | 版本                                           | 许可证                                                   | 维护状态（抓取时）                                                    | 用途                                |
| ------------------------ | ---------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------- |
| `maxrects-packer`        | 3.0.0                                          | **MIT**（package.json）                                  | 周下载 ~109k，2026-10 更新，github `soimy/maxrects-packer` ~249 stars | MaxRects 多箱打包                   |
| `potpack`                | 2.1.0                                          | **ISC**（package.json）                                  | 周下载 ~17.9M，2025-07 更新，`mapbox/potpack`                         | 一次性打进近正方形，返回 fill       |
| `@mapbox/shelf-pack`     | 3.2.0                                          | **ISC**（package.json 逐字 `"license": "ISC"`）          | `mapbox/shelf-pack`                                                   | Shelf Best Height Fit 2D 打包       |
| `justified-layout`       | 4.1.0                                          | **npm 元数据 ISC / 仓库 LICENSE 为 MIT**（分歧，需确认） | 周下载 ~59k，2022-06 最后更新，`flickr/justified-layout` ~1638 stars  | Flickr 行式两端对齐                 |
| `react-photo-gallery`    | 8.0.0                                          | **MIT**                                                  | 周下载 ~6.7k，2022-06 最后更新                                        | React 行/列布局，Knuth–Plass 变体   |
| `smartcrop`              | 2.0.5                                          | **MIT**                                                  | 周下载 ~54k，2022-06 最后更新，`jwagner/smartcrop.js` ~12970 stars    | 内容感知裁剪                        |
| `dont-crop`              | 未核实                                         | **未核实**                                               | 同作者（jwagner）                                                     | 用匹配渐变补边替代裁剪              |
| `bin-pack`               | 1.0.2（作为 shelf-pack 的 devDependency 出现） | **未核实**                                               | —                                                                     | 最朴素的 shelf 打包，可作为对照基线 |
| `rectangle-packer`       | 未核实                                         | **未核实**                                               | —                                                                     | 本轮未查                            |
| `greedypacker`（Python） | 未核实                                         | **未核实**                                               | —                                                                     | 本轮未查                            |

> 说明：上表「未核实」的项是明确没有核过的，不要当成 MIT/ISC 使用。

### 3.3 算法说明（够用来选型与实现）

**MaxRects**（`maxrects-packer` 的核心）
维护一个「空闲矩形集合」，每放一个矩形，把与被放矩形相交的空闲矩形切分成至多 4 个新空闲矩形，再用启发式（Best Short Side Fit / Best Area Fit 等）选位置。优点：密实度高、实现成熟；缺点：多箱场景**不保证最少箱数**（`maxrects-packer` 自己的文档就写明了）。选项语义：`smart` = 箱体长到刚好容纳当前内容，`pot` = 向上取 2 的幂（GPU 纹理需要），`square` = 强制正方形，`allowRotation` = 允许旋转，`border` = 留边。

**Shelf / Skyline**（`@mapbox/shelf-pack`、`bin-pack`）
按高度分「层（shelf）」，新矩形放到第一个放得下的层，否则开新层。最快、最省内存，密实度低于 MaxRects。Skyline 是它的二维推广：维护一条「天际线」，每个矩形落在天际线最低且最合适的段上。

**Justified gallery**（`justified-layout`，Flickr 官方博客）
逐张按**原生宽高比**塞进当前行；每塞一张就比较「保留最后一张 vs 丢弃最后一张」哪个行宽高比更接近 `targetRowHeight`；决定后按行宽把行高缩放成恰好撑满 `containerWidth`，再封行。参数 `targetRowHeightTolerance` 控制允许的行高偏离度（0–1）。`showWidows` 决定最后一行不满时是否也撑满。

**Knuth–Plass 变体**（`react-photo-gallery`）
把「怎么换行」变成图最短路：节点 = 可能断行的位置，边 = 一行（覆盖若干张图），边权 = 该行实际行高与目标行高的偏离代价。Dijkstra 求全局最小代价，因此不会出现贪心那种「前面留一行很矮、后面很挤」的问题。代价是 O(n²) 级别的候选，用 `limitNodeSearch` 限制每个节点的搜索宽度。

**Saliency / smart crop**
`smartcrop.js` 的评分函数（按 README）：Laplace 卷积找细节边缘、肤色像素检测、高饱和区域、`boost` 指定的重点区域（如人脸框）；对这些做加权和，用不同尺寸的滑动窗口生成候选裁剪，按「重要性总和 / 偏离中心惩罚 / 边缘惩罚」打分取最优。`ruleOfThirds` 打开时，把候选框的四条三分线对齐程度纳入打分。跨域图片必须有 CORS，否则 canvas 读不到像素。

**三分法 / 黄金分割**
在可复用实现里，它们表现为**打分权重**而不是独立算法：`ruleOfThirds` 布尔开关（smartcrop），或自己加的一项（例如把主体质心到 1/3 线的距离作为惩罚项）。**未找到**专门的「黄金分割版面生成」JS 库。

### 3.4 论文与参考实现

- Jukka Jylänki, _A Thousand Ways to Pack the Bin — A Practical Approach to Two-Dimensional Rectangle Bin Packing_, 2010-02-27。PDF 与配套 C++ 代码在 `juj/RectangleBinPack`（仓库内 `RectangleBinPack.pdf`）。这是 MaxRects/Skyline/Guillotine 系列的权威综述，`maxrects-packer`、`potpack` 的 README 都指向同一系谱（potpack 明确提到衍生自 rectpack2D / bin-pack / Blackpawn 文章）。**该仓库自身许可证未复核**——引用算法与结论没问题，复制代码前要确认。
- Flickr 工程博客《Much photos》解释了 `justified-layout` 的行式两端对齐算法：<https://code.flickr.net/2015/03/24/much-photos/>
- Knuth & Plass, _Breaking Paragraphs into Lines_（1981）——`react-photo-gallery` 行布局算法的原始出处。本轮**未打开原文**，仅从该库 README 的说明追溯，标注为未复核。
- `smartcrop.js` 仓库内的算法说明与示例（见链接清单）。

### 3.5 对本项目（拼图工作台）的组合建议

- **「自由拼贴 / 图集」模式**：`maxrects-packer`，`smart:true` + 固定 `padding` + 可选 `allowRotation`。注意它**会改写输入对象**，传入前先浅拷贝。
- **「摄影墙 / 画册页」模式**：`justified-layout`（或用 `react-photo-gallery` 的 Knuth–Plass 思路自己实现一版纯函数，避免引入 React 组件依赖）。`targetRowHeight` 用画布宽度 / 期望列数估算，`targetRowHeightTolerance` 0.25 起步。
- **「MOSS / 分镜版式」模式**：矩形打包给「画框位置」，`smartcrop` 给「框内取景」。两者解耦：先决定 bbox，再决定 crop。
- **「构图规则」模式**：不引库，把三分法做成打分项（`ruleOfThirds` 语义），与 `smartcrop` 的 `boost` 组合。
- 所有布局计算应该是**纯函数**：输入 `{items:[{id,width,height}], container:{width,height}, options}`，输出 `{placements:[{id,x,y,w,h,rot?}], fill, height}`，方便被 `shared/scene/commands.ts` 消费，也方便测试。

### 3.6 证据链接

- `maxrects-packer`（MIT）：<https://github.com/soimy/maxrects-packer> · npm：<https://www.npmjs.com/package/maxrects-packer>
- `potpack`（ISC）：<https://github.com/mapbox/potpack>
- `@mapbox/shelf-pack`（ISC，package.json 原文已核）：<https://github.com/mapbox/shelf-pack/blob/master/package.json>
- `justified-layout`：<https://github.com/flickr/justified-layout>
- Flickr 算法博客：<https://code.flickr.net/2015/03/24/much-photos/>
- `react-photo-gallery`（MIT）：<https://github.com/neptunian/react-photo-gallery>
- `smartcrop.js`（MIT）：<https://github.com/jwagner/smartcrop.js>
- Jylänki 2010 论文与参考实现：<https://github.com/juj/RectangleBinPack>

---

## 4. 「skill 创建 skill」与「find-skill」的现有做法

### 4.1 可直接采用的结论

1. **格式已标准化，照 `agentskills.io/specification` 实现即可**：一个 skill 是一个含 `SKILL.md` 的目录；`SKILL.md` = YAML frontmatter + Markdown 正文。**必填只有 `name` 与 `description`**。
2. **`name` 的硬约束可以直接写成校验函数**：1–64 字符；只允许小写字母、数字、连字符；不能以连字符开头或结尾；不能含连续连字符 `--`；**必须与父目录名一致**。`description`：1–1024 字符、非空、要同时说「做什么」与「什么时候用」。
3. **三级渐进式披露是预算模型，不是修辞**：Level 1 metadata（`name`+`description`，**约 100 tokens / skill**，启动即加载）→ Level 2 正文（激活时载入，**建议 < 5000 tokens**，正文**< 500 行**）→ Level 3 `scripts/ references/ assets/`（按需，未访问零 token）。脚本运行时**只有输出进上下文**，代码本身不进。
4. **`find-skill` 的最小实现 = 扫 4 个约定路径 + 解析 frontmatter + 按名字去重**。官方实现指南给的扫描表：项目级 `<project>/.<client>/skills/` 与 `<project>/.agents/skills/`；用户级 `~/.<client>/skills/` 与 `~/.agents/skills/`。其中 `.agents/skills/` 是跨客户端事实标准。很多实现额外兼容 `.claude/skills/`。
5. **扫描必须设边界**：跳过 `.git/`、`node_modules/`；最大深度 **4–6 层**；最多列 **2000 个目录**；只认「直接含名为 `SKILL.md` 的子目录」；`SKILL.md` 在 skill 内部的 `examples/` 里**不算**第二个 skill。名字冲突时**项目级覆盖用户级**，冲突要打警告。
6. **`skill-create-skill` 的最小实现 = 模板落地 + 三道校验**：模板（frontmatter 必填两项 + 推荐段落）→ 结构校验（目录/必填字段/名字规则/代码围栏闭合/内部链接可达）→ 预算校验（正文 < 5000 tokens 或 < 500 行、单 reference 文件阈值）→ 可选 LLM 评分。这三道**已有开源实现可以直接照抄规则**：`skill-check`（npm，MIT）与 `skill-validator`（Go，MIT）。

### 4.2 Agent Skills 规范（`agentskills.io`）

目录结构（逐字）：

```
skill-name/
├── SKILL.md          # Required: metadata + instructions
├── scripts/          # Optional: executable code
├── references/       # Optional: documentation
├── assets/           # Optional: templates, resources
└── ...               # Any additional files or directories
```

frontmatter 字段表（逐字条件）：

| 字段            | 必填 | 约束                                                                                            |
| --------------- | ---- | ----------------------------------------------------------------------------------------------- |
| `name`          | 是   | 最多 64 字符；仅小写字母、数字、连字符；不能以 `-` 开头/结尾；不能含 `--`；**须与父目录名一致** |
| `description`   | 是   | 最多 1024 字符；非空；说明「做什么」+「何时用」                                                 |
| `license`       | 否   | 许可证名，或指向打包的 license 文件                                                             |
| `compatibility` | 否   | 最多 500 字符；环境要求（目标产品、系统包、网络需求等）                                         |
| `metadata`      | 否   | 任意 string→string 映射；建议 key 加前缀避免冲突                                                |
| `allowed-tools` | 否   | 空格分隔的预批准工具串；**实验性**，各实现支持度不一                                            |

最小示例（逐字）：

```markdown
---
name: skill-name
description: A description of what this skill does and when to use it.
---
```

带可选项的示例（逐字）：

```markdown
---
name: pdf-processing
description: Extract PDF text, fill forms, merge files. Use when handling PDFs.
license: Apache-2.0
metadata:
  author: example-org
  version: "1.0"
---
```

`allowed-tools` 写法示例：`allowed-tools: Bash(git:*) Bash(jq:*) Read`。

Anthropic 官方文档（`platform.claude.com`）在规范之上补了硬约束：`name`/`description` **不能含 XML 标签**；`name` **不能含保留词 `anthropic`、`claude`**。这两条规范页没写、官方文档写了——做校验器时两条都要。

正文推荐段落：step-by-step instructions、inputs/outputs 示例、常见边界情况。文件引用用**相对 skill 根目录**的路径，且**保持一层深**（`references/REFERENCE.md`），不要深链。

官方校验工具：`skills-ref validate ./my-skill`（在 `agentskills/agentskills` 仓库的 `skills-ref/` 下）。

### 4.3 「find-skill」的实现细节（来自官方 client 实现指南）

这一步是本节最有操作性的部分，逐条可用：

**扫描**（Step 1）

| Scope   | Path                               | 用途           |
| ------- | ---------------------------------- | -------------- |
| Project | `<project>/.<your-client>/skills/` | 客户端原生位置 |
| Project | `<project>/.agents/skills/`        | 跨客户端互操作 |
| User    | `~/.<your-client>/skills/`         | 客户端原生位置 |
| User    | `~/.agents/skills/`                | 跨客户端互操作 |

规则：找「包含名为 `SKILL.md` 的子目录」；跳过 `.git/`、`node_modules/`；可选尊重 `.gitignore`；**最大深度 4–6 层、最多 2000 个目录**；名字冲突时项目级覆盖用户级并打警告；**项目级 skill 要考虑信任门**（来自刚 clone 的仓库时可能是不可信输入）。

**解析**（Step 2）
找首个 `---` 与之后最近的 `---`，解析中间 YAML，取 `name`、`description`（必填）与可选项；`---` 之后 trim 即正文。要处理「未加引号但含冒号」的非法 YAML（如 `description: Use this skill when: the user asks about PDFs`）：可回退到加引号或 block scalar 再试。**宽容策略**：名字与目录不符、名字超长 → 警告但仍加载；**`description` 缺失或为空 → 跳过该 skill**（没有描述就无法披露）；YAML 完全无法解析 → 跳过并记录。诊断信息要能呈现给用户。

**记录**（Step 2 尾）
至少三个字段：`name`、`description`、`location`（`SKILL.md` 的绝对路径）；按 `name` 建内存 map。正文可缓存也可激活时再读（缓存快、按需读省内存且能拿到改动）。skill 的 **base directory**（`location` 的父目录）用于解析相对路径和枚举资源。

**披露**（Step 3）
把 `name` + `description`（+ 可选 `location`）拼成 catalog，约 **50–100 tokens / skill**。官方示例用 XML：

```xml
<available_skills>
  <skill>
    <name>pdf-processing</name>
    <description>Extract PDF text, fill forms, merge files. Use when handling PDFs.</description>
    <location>/home/user/.agents/skills/pdf-processing/SKILL.md</location>
  </skill>
</available_skills>
```

放系统提示「简单、兼容面广」；放进专用激活工具的 description「更干净」——两者都行。**没有 skill 时不要输出空 catalog，也不要注册空工具**（会误导模型）。被禁用/无权限/opt-out 的 skill 要**整条隐藏**，不是列出来再拦。

**激活**（Step 4）
两种：文件读取式（模型自己 read `SKILL.md`），或专用工具 `activate_skill(name)`。用专用工具时**把 `name` 参数约束成 enum**（防止模型编造不存在的 skill）；返回时可以**剥掉 frontmatter 只回正文**、用结构化标签包裹、列出资源清单但**不预读**：

```xml
<skill_content name="pdf-processing">
# PDF Processing
...
Skill directory: /home/user/.agents/skills/pdf-processing
Relative paths in this skill are relative to the skill directory.

<skill_resources>
  <file>scripts/extract.py</file>
  <file>references/pdf-spec-summary.md</file>
</skill_resources>
</skill_content>
```

另外：用户侧要支持 `/skill-name` 或 `$skill-name` 显式激活（harness 拦截并注入）；若有权限系统，应把 skill 目录**加进 allowlist**，否则每次读 `scripts/x.py` 都弹确认。

**长会话管理**（Step 5）
skill 内容要**豁免上下文压缩/裁剪**（否则中途丢失行为指导，表现为「悄悄变傻」）；同一 skill 不要重复注入（去重）；可选把 skill 跑在**子会话**里，只把总结回主会话。

### 4.4 「skill 创建 skill」：模板 + 校验（两个可直接照抄的开源实现）

#### `skill-check`（npm，**MIT**，v1.2.0，周下载 ~34k）

命令面：`check`（校验 + 可选安全扫描）、`new <name>`（脚手架，即「生成 skill」）、`split-body`（把超长正文按 `##` 切到 `references/*.md`）、`watch`、`diff`、`report`、`rules`、`security-scan`、`init`。

质量分（0–100，五类加权）：**Frontmatter 30% / Description 30% / Body 20% / Links 10% / File 10%**。

可直接照抄的 rule id 与默认级别：

| Rule                                   | 默认  | 可自动修 |
| -------------------------------------- | ----- | -------- |
| `frontmatter.required`                 | error | 是       |
| `frontmatter.name_required`            | error | 是       |
| `frontmatter.description_required`     | error | 是       |
| `frontmatter.name_matches_directory`   | error | 是       |
| `frontmatter.name_slug_format`         | error | 是       |
| `frontmatter.name_max_length`          | error | 否       |
| `frontmatter.field_order`              | error | 是       |
| `frontmatter.unknown_fields`           | warn  | 否       |
| `frontmatter.compatibility_max_length` | warn  | 否       |
| `frontmatter.metadata_string_values`   | warn  | 否       |
| `frontmatter.allowed_tools_format`     | warn  | 否       |
| `description.non_empty`                | error | 否       |
| `description.max_length`               | error | 否       |
| `description.use_when_phrase`          | warn  | 是       |
| `description.min_recommended_length`   | warn  | 是       |
| `body.max_lines`                       | error | 否       |
| `body.max_tokens`                      | warn  | 否       |
| `file.trailing_newline_single`         | warn  | 是       |
| `links.local_markdown_resolves`        | warn  | 否       |
| `links.references_resolve`             | warn  | 否       |
| `duplicates.name`                      | warn  | 否       |
| `duplicates.description`               | warn  | 否       |

输出格式：`text` / `json` / `sarif` / `html` / `github`（GitHub Actions 注解）。`--format sarif` 可接 CodeQL 上传。

#### `skill-validator`（Go，**MIT**，agent-ecosystem）

命令面按开发生命周期组织：`validate structure`（脚手架期）、`analyze content`（写作期）、`analyze contamination`（加示例期）、`validate links`（评审期）、`score evaluate`（质量评分）、`check`（发布前跑全部）。

结构校验的具体阈值（可直接照抄成常量）：

- `SKILL.md` 必须存在；只认 `scripts/`、`references/`、`assets/` 三个目录；禁止深层嵌套；检测**孤儿文件**（用可达性图从正文出发，支持字符串包含、相对路径、甚至 Python import 链：`from helpers.merge_runs import merge` → `helpers/merge_runs.py`）。
- 正文：**> 5000 tokens 或 > 500 行** → warn。
- 单个 reference 文件：**> 10000 tokens warn，> 25000 tokens error**。
- references 总量：**> 25000 tokens warn，> 50000 tokens error**。
- 未闭合代码围栏 → **error**（会让 agent 把后面全当代码）。
- 内部链接解析不到 → **error**。
- 关键词堆砌：`description` 里 5 个以上带引号的串、且周围文字比引号串还少 → 警告；8 个以上逗号分隔短段 → 警告。
- 人类专属文件（`README.md`、`CHANGELOG.md`、`LICENSE`、`AGENTS.md`）出现在 skill 根 → 警告。
- 退出码：`0` 干净 / `1` 有 error / `2` 只有 warning / `3` CLI 用法错误；`--strict` 把 warning 升为 error（CI 用）。
- 多 skill 目录：默认向下搜 6 层，最多 2000 个目录，跳过隐藏目录与 `node_modules/`、`__pycache__/`，**跟随符号链接与 Windows junction**（每个真实目录只检查一次，链接环无害）。
- 输出：`-o text|compact|json|markdown`，JSON 字段形如 `{passed, errors, warnings, results[], token_counts{files[],total}, content_analysis{...}, contamination_analysis{...}}`。

它还引用了 Anthropic `skills/skill-creator/SKILL.md` 的一句原则：**「A skill should only contain essential files that directly support its functionality」**——这句话可以直接写进本项目的审核规则。

#### 其它真实项目

| 项目                                                 | URL                                                   | 许可证                                                      | 目录结构 / 发现机制                                                                                                                                      |
| ---------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `anthropics/skills`（官方示例集）                    | <https://github.com/anthropics/skills>                | 未复核 LICENSE 原文                                         | 仓库根下 `skills/<name>/SKILL.md`；含 `skills/skill-creator/SKILL.md`                                                                                    |
| `ComposioHQ/awesome-claude-skills`                   | <https://github.com/ComposioHQ/awesome-claude-skills> | 仓库 **Apache-2.0**（README 明写；**单个 skill 可能不同**） | 根下每个 skill 一个目录（`skill-creator/`、`template-skill/`、`mcp-builder/`、`skill-share/` …）+ `composio-skills/`（832 个自动化 skill）；~78.6k stars |
| `alirezarezvani/claude-skills`                       | <https://github.com/alirezarezvani/claude-skills>     | **MIT**（README 徽章）                                      | 380 个 skill；含 `engineering/skill-security-auditor/scripts/skill_security_auditor.py`                                                                  |
| `skill-check`                                        | <https://github.com/thedaviddias/skill-check>         | **MIT**                                                     | CLI + GitHub Action；`skill-check new` 脚手架                                                                                                            |
| `skill-validator`                                    | <https://github.com/agent-ecosystem/skill-validator>  | **MIT**                                                     | Go CLI + 可 import 的库（`orchestrate`/`evaluate`/`structure`/`content`/`contamination`/`links`/`skill`/`report`/`types`）                               |
| `agentskills/agentskills`（规范本体 + `skills-ref`） | <https://github.com/agentskills/agentskills>          | 未复核 LICENSE 原文                                         | 规范文档源 + `skills-ref validate`                                                                                                                       |
| `awesome-skills.com`                                 | <https://awesome-skills.com/>                         | 非代码                                                      | 157+ curated 目录站，人工索引                                                                                                                            |

### 4.5 结论：本地「find-skill」与「skill-create-skill」的最小实现

**find-skill（约 150–250 行）**

1. 固定扫描根（按优先级）：`<project>/.tk/skills`、`<project>/.agents/skills`、`~/.tk/skills`、`~/.agents/skills`（可选兼容 `.claude/skills`）。
2. BFS 扫描，深度 ≤ 6，目录数 ≤ 2000，跳过 `.git`、`node_modules`；命中「直接含 `SKILL.md` 的目录」即登记并**停止下探**。
3. 解析 frontmatter：找首个 `---` / 次个 `---`；YAML 解析失败时回退「把含冒号的值加引号」再试一次；仍失败则跳过并记诊断。
4. 记录 `{name, description, location, scope}`；`name` 冲突按 **project > user** 决出，冲突打 warning。
5. 检索：对 `name` + `description` 做关键词/BM25 打分（不引入向量库），返回 top-k 与 `location`。
6. 暴露为两个工具：`skills.list({query?, limit?})` 与 `skills.read({name})`；`skills.read` 的 `name` 参数用 **enum** 约束成已知名字集合。
7. 权限：默认**只读**；写 skill 目录需要显式开关。

**skill-create-skill（约 200–300 行）**

1. 输入 `{name, description, sections?, scripts?}`；先跑 `name` 规则（1–64、`^[a-z0-9]+(-[a-z0-9]+)*$`、无 `--`、无 `anthropic`/`claude`、与目录名一致）与 `description` 规则（1–1024、含 "Use when" 语义）。
2. 用模板生成 `SKILL.md`：frontmatter（`name`、`description`、可选 `license`/`compatibility`/`metadata`）+ `# Title` + `## Instructions` + `## Examples` + 可选 `## Edge cases`。
3. 生成目录骨架（按需）：`scripts/`、`references/`、`assets/`。
4. 校验（照抄 4.4 的规则集）：
   - 结构：只有三个约定目录；根目录无 `README.md`/`AGENTS.md`；无深层嵌套。
   - Markdown：代码围栏闭合；内部相对链接可达；资源目录内无孤儿文件。
   - 预算：正文 ≤ 500 行且 ≤ 5000 tokens；单 reference ≤ 10000 tokens；总量 ≤ 25000 tokens。
   - 冲突：与已有 skill 的 `name`/`description` 不重复。
5. 产出结构化报告 `{passed, errors[], warnings[], tokens{}}`，**不要**自动写盘到用户目录（先给预览，用户确认后再落盘）——与项目现有的「生成待审计划 → 确认后应用」一致。
6. 可选的第四道：LLM 打分（`skill-validator score evaluate` 的六维：Clarity / Actionability / Token Efficiency / Scope Discipline / Directive Precision / Novelty）；**这一道必须可选且可关**，因为它不可复现。

### 4.6 证据链接

- Agent Skills 规范：<https://agentskills.io/specification>
- 给 agent 加 skill 支持的实现指南：<https://agentskills.io/client-implementation/adding-skills-support.md>
- Anthropic 官方 Agent Skills 概览（含 `name`/`description` 的 XML 标签与保留词约束）：<https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview>
- Anthropic 官方 skill 仓库：<https://github.com/anthropics/skills>
- 规范仓库（含 `skills-ref`）：<https://github.com/agentskills/agentskills>
- `skill-check`（npm，MIT）：<https://www.npmjs.com/package/skill-check> · <https://github.com/thedaviddias/skill-check>
- `skill-validator`（Go，MIT）：<https://github.com/agent-ecosystem/skill-validator>
- Awesome Claude Skills（Apache-2.0）：<https://github.com/ComposioHQ/awesome-claude-skills>
- `alirezarezvani/claude-skills`（MIT）：<https://github.com/alirezarezvani/claude-skills>
- 跨平台 skill 加载行为实证项目：<https://github.com/agent-ecosystem/agent-skill-implementation>

---

## 5. 与本项目既有约束的对接清单

项目 AGENTS.md 的硬约束与本调研结论的对应关系（实现时按这条走，别另起一套）：

| 既有约束                                             | 本调研的对齐结论                                                                                                                                   |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/model.ts` 是版本化 schema 唯一来源           | MCP 工具的 `outputSchema` 应从 model.ts 派生，而不是手写第二份                                                                                     |
| `shared/scene/commands.ts` 是场景修改唯一入口        | Agent 只能调到 `scene.applyCommand`，一次调用 = 一条 undo 记录（对齐 Photoshop `suspendHistory` 语义）                                             |
| Renderer 无 Node 权限；preload 只暴露具名 allowlist  | MCP server 作为**主进程**拉起的子进程存在，Renderer 只通过既有 IPC 具名通道通信                                                                    |
| 源图片只读引用；外部位图写独立 managed 目录          | 预览回传走 `image`（base64）或 `resource_link`（指向 managed 目录），**不要**让 Agent 直接改源图路径                                               |
| Agent 编辑流程「生成待审计划 → 确认后应用」          | `skill-create-skill` 与 `scene.applyCommand` 都要先回预览/计划，确认后落盘（4.5 第 5 条）                                                          |
| 内置规则版本 `canvas-skills/1`，任务保存规则全文快照 | skill 的 `metadata` 里放 `version`/`rules-version`，与 `canvas-skills/1` 对齐；快照与 Excalidraw 的 `captureUpdate` 语义一致（回放/远端不进 undo） |

---

## 6. 明确「未找到 / 未复核」清单

诚实边界，避免后续把猜测当结论用：

- **MCP 图片体积/尺寸上限**：规范未给出。未找到。
- **MCP 官方是否规定 `tools/call` 超时值**：未找到；规范只要求客户端 SHOULD 实现超时。
- **Blender MCP 的 `mcp-for-blender` PyPI 侧许可证**：README 标注 MIT，PyPI 元数据本轮未核。
- **`CORE-Automate-WSS/photoshop-mcp`、`muhwagwa0112/photoshop-full-mcp` 的 LICENSE**：未复核。
- **`coddingtonbear/obsidian-local-rest-api`、`cyanheads/obsidian-mcp-server` 的 LICENSE**：未复核。
- **`justified-layout` 的正确许可证**：npm 元数据 ISC vs 仓库 LICENSE 文件 MIT，**两者并列，未裁决**。
- **`dont-crop`、`bin-pack`、`rectangle-packer`、`greedypacker` 的许可证**：未复核。
- **`juj/RectangleBinPack` 仓库许可证**：未复核（引用论文结论安全，复制代码前需确认）。
- **Knuth–Plass 1981 原文**：未打开，仅从 `react-photo-gallery` README 追溯。
- **黄金分割构图的可复用 JS 库**：未找到。业界以打分权重形式存在（`smartcrop` 的 `ruleOfThirds`）。
- **专门做「智能排版 AI」的开源实现**（把 LLM 输出直接变成版面）：未找到成熟项目；现有做法是「LLM 产出结构化 bbox/items → 传统打包算法落地」，与本项目 MOSS Layout 路线一致。
- **Rive 是否有脚本化编辑 API**：未找到（对外主要是 runtime + state machine + data binding）。
- **`scenery-io/cavalry-types` 许可证**：未复核。
- **`anthropics/skills`、`agentskills/agentskills` 的 LICENSE 原文**：未复核（仓库页未逐字读）。

---

_文档结束。所有 URL 均为抓取时可达；若未来失效，以项目名 + 仓库路径检索。_
