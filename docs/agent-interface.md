# Agent 接口

给外部 agent（DSH、Claude Desktop、脚本、CI）用的画布操作接口。三个部件：

```
agent 客户端 ──┬── MCP stdio 适配器（mcp/canvas_mcp.py）
               └── HTTP JSON 回环（127.0.0.1:<随机端口>）
                        │
                  能力层 electron/agent.ts
                  ├─ capabilities 自描述
                  ├─ ops 编译器 shared/agent/ops.ts
                  ├─ 闸门 shared/agent/contract.ts
                  ├─ 审计 root/agent/audit/*.json
                  └─ 渲染桥 electron/agent-window.ts ──→ src/agent/bridge.ts ──→ Konva 出图 / batch 执行
```

只有一套命令路径：UI 点击、计划审核、agent 直接执行，最终都落到
`shared/scene/commands.ts` 的同一批规范命令上，因此 diff、撤销粒度、校验规则完全一致。

## 为什么是两个适配器

MCP 是**传输适配器**，不是能力本体。只做 MCP 会让脚本和 CI 必须拖一个 LLM 宿主；
只做 HTTP 会让 LLM 客户端被迫手写 fetch 并猜 schema。所以能力层只有一个，
对外暴露两个薄适配器，二者共用 `shared/agent/contract.ts` 里的 schema 与校验。

## 端点

| 方法 | 路径               | 作用                                                                                               |
| ---- | ------------------ | -------------------------------------------------------------------------------------------------- |
| GET  | `/v1/capabilities` | 能力自描述：ops 目录、命令 JSON Schema、资产真实尺寸、坐标语义、layout 规则、当前 policy、revision |
| GET  | `/v1/scene`        | 画布快照：对象、层级、crop、标签、素材、选择                                                       |
| POST | `/v1/execute`      | `{revision, summary, ops, dryRun?, snapshot?}` → 执行或预览                                        |
| POST | `/v1/snapshot`     | `{maxEdge}` → PNG（base64）                                                                        |
| GET  | `/v1/plans`        | 待审 / 历史计划                                                                                    |
| POST | `/v1/plans`        | 直接提交规范命令（低层，需自行保证结构）                                                           |
| GET  | `/v1/audit?limit=` | 执行审计（1–100）                                                                                  |

鉴权与隔离：只绑 `127.0.0.1`、随机端口、32 字节随机 token（Bearer，主进程 `timingSafeEqual` 比较），
要求 `Host` 精确等于 `127.0.0.1:<port>` 且**不得带 `Origin` 头**（挡浏览器页面里发起的跨站请求），
请求体上限 2MB，服务端超时 120s。

## 三个语义约定

1. **世界坐标**。所有 op 的 `x/y` 都是画布世界坐标（原点左上、y 向下、单位像素），
   即使目标对象在组里也按世界坐标写；编译层负责换算成父级局部坐标。
2. **`width/height` 是目标尺寸，不是缩放倍数**。只给一边时按原比例换算另一边。
3. **一次调用一次 undo**。整批命令进同一个撤销条目；revison 过期直接拒绝，避免覆盖人的编辑。

## 直接执行的三重闸门

| 闸门     | 行为                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------ |
| 会话开关 | 面板里勾「允许直接执行」才生效；不写配置文件，重启即回到待审模式                                 |
| 渲染桥   | 主进程没连上窗口时 `policy.direct` 永远是 false（不能在没有画布的情况下"执行"）                  |
| 命令闸门 | 永久禁止改生成配置、改项目名、导入外部素材、引用画布外资产；删除/改画布/写提示词各有一个独立开关 |

关掉开关时 `POST /v1/execute` 返回 `pending: true` 并把计划落盘，人在界面审核后才应用——
这条路径与 0.4 完全一致，agent 代码不需要改。

## 审计

每次 execute（含 dryRun）写一条 `root/agent/audit/<时间戳>-<id>.json`：
`{id, at, transport:"http"|"mcp"|"ui", summary, dryRun, revisionBefore, revisionAfter, ops, commands, status:"applied"|"preview"|"failed", changed, error?}`。
目录按文件名裁剪到 200 条。面板里以 `.agent-audit` 列表轮询显示，`GET /v1/audit` 供 agent 自查。

## 画面快照

主进程**不自己渲染**：PNG 必须由渲染进程的 Konva 出图，否则会和用户看到的画面不一致。
`src/agent/bridge.ts` 调 `canvasApi.exportOutput()`（复用原图、尊重 `participates`、上限 6400 万像素），
按 `maxEdge` 等比缩放后回传纯 base64。agent 用 `snapshot: true` 或 `canvas_preview` 拿到图，
形成「改 → 看 → 再改」的闭环，而不是盲拼。

## MCP 注册

面板「Agent 计划与审核」里点复制，得到可直接粘贴的两段：JSON（通用客户端）与 YAML（DSH）。

```yaml
- insert:
    - id: mcp-tk-prompt-canvas
      name: "@deepseek-ai/dsh-mcp-client"
      config:
        serverName: tk-prompt-canvas
        transport: stdio
        command: <应用目录>/runtime/python.exe
        args: ["-I", "-B", "<应用目录>/mcp/canvas_mcp.py"]
        env:
          TK_CANVAS_URL: http://127.0.0.1:<port>
          TK_CANVAS_TOKEN: <token>
        toolCallTimeoutMs: 120000
```

MCP 服务器只用 Python 标准库，不要求宿主装 Node，也不在应用里塞 MCP SDK。
六个工具：`canvas_capabilities` / `canvas_scene` / `canvas_execute` / `canvas_preview` / `canvas_plans` / `canvas_audit`。

## 配套 skill

`skills/canvas-collage/`（`npm run lint:skills` 校验，`npx skill-check check skills` 100/100）：
`SKILL.md` 写工作循环与边界，`references/ops.md` 是 16 个 op 的全表与错误含义，
`references/collage-recipes.md` 是九宫格 / 瀑布流 / 漫画分格 / 海报版面的可复制序列。
把该目录放进宿主的 skill 目录即可被动匹配到「拼图、排版、分格」这类请求。

## 限制（未验证或明确不做）

- 未验证：真实第三方 MCP 宿主（Claude Desktop）的连接；本机用自写 MCP 客户端做了端到端实测。
- 未验证：单批 >100 命令（会明确报错，不是静默截断）；大画布（>6400 万像素）导出。
- 不做：agent 读源文件路径、改生成配置、改项目名、绕开渲染进程改画布。
- 并发：同一时刻只有一个 `AgentService` 持有场景；多客户端同时执行会以 revision 冲突失败，这是设计意图。

## 外部参考

调研记录在 `docs/research/agent-interface-references.md`（MCP 官方规范逐字条款、四个真实桌面项目的「应用内本地服务 + 外层 stdio server」结构、Figma/Blender/Krita/Inkscape/tldraw 的能力自描述与 undo 粒度、排版与 JIT 布局库的许可证、`skill-check` 规则集）。该文档第 6 节列了未核对项，引用时不要把"未复核"当成结论。
