# AI 连接方式：直连与 DSH 宿主桥接

同一套视觉反推／打标候选，底下有两种物理通道。选错通道不会「变慢」，而是**直接被服务端拒绝**，所以界面把选择权交给你，并在不合适时给出可点的一键修正。

## 1. 两种通道

| 通道            | 值       | 请求走向                                                                                | 能用哪些提供商                                                                                                                                             | 典型用途                                                                                                            |
| --------------- | -------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| OpenAI 兼容直连 | `api`    | 应用自己发 `POST {base_url}/chat/completions`，图片是 `data:` URL                       | WorkBuddy（本机 `127.0.0.1:7863/v1`）、任何静态 OpenAI 兼容端点、手动填写地址                                                                              | 默认；本地网关最快、最省事                                                                                          |
| DSH 宿主桥接    | `bridge` | 应用把图片和任务交给本机宿主的 TK 临时 Agent 组件 | 由 DSH 当前提供商和模型目录决定 | 在反推中使用 DSH 的系统提示、工具和插件 |

直连设置写在 `ai/settings.json`：`transport`、`bridgeUrl`、`source`、`provider`、`model`。桥接模式下 `bridgeUrl` 默认 `http://127.0.0.1:3080`。

## 2. 桥接到底做了什么

`tk-annotate-bridge` 是**独立的外部 DSH 插件**（本机来自 TK Dataset Studio 的 `dsh-bridge/`，包名 `dsh-tk-annotate-bridge`），不是本应用安装的东西：应用不依赖任何 MCP SDK，也不写宿主目录。它暴露四个本机端点：

- `GET /tk-annotate/status` → `{ok, service:"tk-annotate-bridge", version, providers:[{id,name}], tokenRequired}`
- `GET /tk-annotate/models?provider=<id>` → `{models:[{id,name,reasoning:[low|medium|high]}]}`
- `POST /tk-annotate/run` → SSE：`data:{"delta":…}` … `data:{"done":true,"chars":N,"usage":{…}}`；出错是 `data:{"error":…}` 后结束
- `POST /tk-annotate/tool` → 插件内置工具调用

`GET /tk-annotate/agent` 检查临时会话组件。TK Prompt Canvas 0.11.4 的视觉请求走 `POST /tk-annotate/agent`。它通过 DSH 的 Agent 工厂开启内存会话，使用宿主的系统提示、工具与已加载插件。DSH 把该会话的事件和投影放在内存中，执行完关闭会话，再把结果返回给画布。原有的 `/tk-annotate/run` 端点继续供它的现有调用方使用。

TK Prompt Canvas 的请求体如下。

```json
{
  "provider": "opencode-go",
  "model": "deepseek-v4.1-flash",
  "mode": "agent",
  "prompt": "…画面信息和 TK 任务要求…",
  "images": [{ "mediaType": "image/jpeg", "data": "<base64>", "name": "…" }],
  "maxTokens": 4096,
  "reasoningEffort": "high"
}
```

`electron/ai.ts` 的 `bridgeRequest()` 将反推格式和角色约束放进任务正文，由 Agent 与宿主的系统提示一起处理。来源图仍走 DSH 的附件准入。DSH 的共享附件缓存和用量日志沿用宿主设置。

## 3. 一次视觉请求里谁在看图

`wd14Candidates` 是本地分类器给的文本候选。配置里的视觉模型处理来源图片和候选标签。直连走一次请求，桥接走一次 Agent 任务，该任务可在宿主内完成工具循环。

```text
来源原图（只读引用，按上限缩放后转 base64）
   │
   ├─(1) 本机 WD14 · ONNX CPU 分类器
   │        → tags[]、characters[]（CSV category 4 的角色名/作品名）、scores{}
   │        → 写进请求上下文的 wd14Candidates
   │
   └─(2) 同一个 LLM 的第一次也是唯一一次视觉请求
            内容 = 来源原图 + 碎片联系表
                 + wd14Candidates{characters, tags(按分数取前 80), scores, scope}
                 + wd14Usage（怎么用这些候选）
   │
   ▼
JSON items[{nodeId, description, label?, uncertainty?}]
```

`electron/ai.ts` 的 `visionMessages()` 往请求里放的 `wd14Candidates` 与 `wd14Usage`：

| 字段                    | 值                                                                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `characters`            | `wd14.characters ?? []`，来自 WD14 CSV 的 category 4                                                                                                       |
| `tags`                  | 按 `scores` 降序取前 80 个标签                                                                                                                             |
| `scores`                | 与这 80 个标签一一对应，缺分数记 0                                                                                                                         |
| `scope`                 | 固定字符串 `整张来源图（不是单块碎片）`                                                                                                                    |
| `wd14Usage`（同级文本） | 要求角色名/作品名/专有服饰道具优先采用候选写法，再对照图像确认是否出现在该节点可见范围；图像不支持就写进 `uncertainty`；不得把整图人数与属性复制到每个碎片 |

`tagResultSchema` 因此保留 `characters`：丢掉它，LLM 只能从图里自造角色名。同一来源的多个碎片共用这一次视觉请求（碎片只在联系表里以裁切块出现），所以 WD14 是**整图级证据**——这是刻意设计，也是它必须配一句「不要复制到每个碎片」的原因。

## 4. 安全与失败语义

- **只连回环**：`backend/bridge.py` 的 `endpoint()` 要求 `http` + `localhost`/`127.0.0.1`/`::1` + 显式端口 + 不带账号/查询/片段，否则报 `DSH 桥接地址必须是本机 http 地址（含端口，不带凭据、查询或片段）`。图片因此不外发，也不经 `127.0.0.1:7890` 代理（`httpx.Client(proxy=None, trust_env=False)`）。
- **token**：宿主插件配了 token 时，请求头带 `x-tk-token`；错误是 `DSH 桥接 token 不匹配`。
- HTTP 错误映射：400 `DSH 桥接拒绝了请求；请检查提供商、模型与图片`／401 token／403 `只接受本机请求`／404 `端点不存在；请确认插件已加载`／503 `宿主未挂载提示词桥接服务`。
- 流错误：`模型响应过大`（累加超 2MB）、`桥接返回错误：…`、`DSH 桥接未返回完整结束帧；未保存`、`模型未返回正文；未保存`。**任何失败都不写候选、不动画布。**
- 重试：只有本机端点（`127.0.0.1`/`localhost`/`::1`）才允许对「未返回完整正文」这类抖动**重试一次**，并记 `request.retry=1`；远端通道不重试，避免重复计费。桥接模式把 `bridgeUrl` 当作端点来源，因此同样享受这一次重试。

## 5. 界面行为

「AI 描述助手 → 视觉反推」里，`dsh` 源多出「连接方式」选择：

- 选 `api` 且提供商是会话协议类时，出现 `session-provider-warning`：「直连发图会被拒绝；改用 DSH 宿主桥接即可发图片，或改选 WorkBuddy」，两个按钮分别是 `switch-bridge` 与 `switch-workbuddy`。**不会自动切换**。
- 选 `bridge` 时可查看临时 Agent 组件的状态。提供商和模型下拉读取 DSH 的目录。组件未加载时，视觉请求提示检查组件或选择其他连接。

## 6. 验证边界

- 单元：`tests/ai-bridge.test.ts`（4 项）用假桥服务覆盖 status/models/SSE 成功、401、错误帧、缺结束帧、非回环地址被拒、空图片被拒，以及真实 `AiService` 走桥时两份图片（来源 + 碎片联系表）与本地重试。
- 桌面：`scripts/verify-desktop.cjs` 断言「连接方式」只有 `api`/`bridge` 两个选项、切到桥后 `bridge-status` 要么列出宿主真实提供商（含 `opencode-go`）要么写明未就绪原因，再切回 `api` 不报错。
- 真实数据：`scripts/verify-live.cjs` 配 `TK_LIVE_TRANSPORT=bridge` 走完整用户路径（连接方式 → 提供商 → 模型 → 检测连接 → 开始视觉反推），断言画布未被修改。
- 临时 Agent 组件位于 `dsh-canvas-agent/`。本机通过 DSH 的 `dev_inject_plugin` 加载，注入器登记该路径。验收命令为 `node scripts/verify-dsh-agent.cjs`，需设置 `TK_CANVAS_DSH_HOME` 和 `TK_CANVAS_WD_MODEL`，可用 `TK_CANVAS_TEST_EXE` 指定成品。该测试使用合成几何图和实际视觉模型，在后台运行工作流卡片与右键快速反推，并核对 DSH 会话目录与摘要缓存。
- WD14 参考上下文：`tests/agent-wd14-context.test.ts`（7 项）与 `tests/ai-layout-gate.test.ts`（8 项）在 2026-11-03 23:24 的 `npx vitest run`（25 文件 / 117 测试全过）里通过，同一时刻 `npx tsc --noEmit -p tsconfig.json` 通过（exit=0）；断言的是请求上下文里带 `wd14Candidates`／`wd14Usage`、`label` 透传与 layout 三道格式门。
- 未验证：真实模型是否按 `wd14Usage` 采纳 `characters` 候选、跨图身份是否一致，没有任何真实调用数据；这里只有 prompt 文本与单测层面的核对。
