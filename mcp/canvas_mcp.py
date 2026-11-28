#!/usr/bin/env python3
"""TK Prompt Canvas 的 MCP stdio 服务器（仅标准库）。

设计：应用本体只提供 127.0.0.1 上的本地 HTTP 能力层；本文件是**外层适配器**，
由 MCP 客户端（DSH / Claude / Cursor 等）以 stdio 子进程方式拉起，再把工具调用
转发给应用。这样应用不需要依赖任何 MCP SDK，宿主也不需要装 Node。

连接方式（二选一）：
  * 环境变量 TK_CANVAS_URL / TK_CANVAS_TOKEN
  * 命令行 --url / --token
两者都可以从应用「Agent 接入」里的「复制连接信息」拿到（JSON：{url, token}）。

协议：JSON-RPC 2.0，按行分隔（MCP stdio 传输）。所有日志写 stderr。
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request

PROTOCOL_FALLBACK = "2025-06-18"
SERVER_INFO = {"name": "tk-prompt-canvas", "version": "0.5.0"}
TIMEOUT = float(os.environ.get("TK_CANVAS_TIMEOUT", "180"))

OUT = sys.stdout  # 协议通道；把 sys.stdout 改成 stderr，避免任何 stray print 污染
sys.stdout = sys.stderr
# Windows 控制台默认可能是 GBK；协议必须是 UTF-8，且只用 LF 分隔。
for stream in (OUT, sys.stderr):
    try:
        stream.reconfigure(encoding="utf-8", newline="\n")
    except (AttributeError, ValueError):
        pass
if hasattr(sys.stdin, "reconfigure"):
    sys.stdin.reconfigure(encoding="utf-8", errors="replace")


def log(message: str) -> None:
    sys.stderr.write("[canvas-mcp] " + message + "\n")
    sys.stderr.flush()


def send(message: dict) -> None:
    OUT.write(json.dumps(message, ensure_ascii=False) + "\n")
    OUT.flush()


class CanvasError(Exception):
    pass


class Client:
    def __init__(self, url: str, token: str) -> None:
        self.url = url.rstrip("/")
        self.token = token

    def call(self, method: str, path: str, payload: dict | None = None):
        data = None
        headers = {"Authorization": "Bearer " + self.token}
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(
            self.url + path, data=data, headers=headers, method=method
        )
        try:
            with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
                body = response.read().decode("utf-8")
        except urllib.error.HTTPError as error:
            detail = error.read().decode("utf-8", "replace")
            try:
                message = json.loads(detail).get("error") or detail
            except Exception:
                message = detail
            raise CanvasError(f"HTTP {error.code}: {message}") from None
        except urllib.error.URLError as error:
            raise CanvasError(
                f"连接失败：{error.reason}。请在应用里打开「Agent API」并确认地址与令牌。"
            ) from None
        try:
            return json.loads(body) if body else None
        except json.JSONDecodeError:
            raise CanvasError("应用返回了非 JSON 内容") from None


TOOLS = [
    {
        "name": "canvas_capabilities",
        "description": (
            "读取画布能力自描述：op 目录、坐标约定、命令 schema、素材真实尺寸、"
            "MOSS Layout 规则、当前 revision 与策略。开始任何创作前先调用一次。"
        ),
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "canvas_scene",
        "description": (
            "读取当前画布：revision、画布尺寸、全部对象（几何/层级/裁切/标签/描述）、"
            "实体与素材清单。执行前必须拿到最新 revision。"
        ),
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "canvas_execute",
        "description": (
            "提交高层 op（place/arrange/transform/crop/label/entity/group/split…）修改画布。"
            "服务端编译成规范命令并过闸门。dryRun=true 只回差异预览；"
            "未开启直接执行时只生成待审计划，返回 pending=true 与计划 id。"
            "snapshot=true 会附带执行后的 PNG，便于看图校正。"
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "revision": {
                    "type": "string",
                    "description": "刚读到的 scene revision；过期会整批拒绝",
                },
                "summary": {"type": "string", "description": "一句话说明这次改什么"},
                "ops": {
                    "type": "array",
                    "description": "高层操作数组，结构与 canvas_capabilities 的 ops/命令 schema 对应",
                    "items": {"type": "object"},
                },
                "dryRun": {"type": "boolean", "description": "只预检，不改画布"},
                "snapshot": {"type": "boolean", "description": "附带 PNG 画面"},
            },
            "required": ["revision", "summary", "ops"],
            "additionalProperties": False,
        },
    },
    {
        "name": "canvas_preview",
        "description": "导出当前画布 PNG（默认最长边 1024）。用于拼图过程中看图，不改任何状态。",
        "inputSchema": {
            "type": "object",
            "properties": {"maxEdge": {"type": "integer", "minimum": 256, "maximum": 2048}},
            "additionalProperties": False,
        },
    },
    {
        "name": "canvas_plans",
        "description": "列出待审与历史 Agent 计划（含差异）。人确认后计划才会应用。",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "canvas_audit",
        "description": "读取最近的执行审计（谁在什么 revision 上改了什么、dryRun 还是已应用）。",
        "inputSchema": {
            "type": "object",
            "properties": {"limit": {"type": "integer", "minimum": 1, "maximum": 100}},
            "additionalProperties": False,
        },
    },
]


def text(value) -> dict:
    return {"type": "text", "text": json.dumps(value, ensure_ascii=False, indent=2)}


def strip_png(result: dict) -> tuple[dict, dict | None]:
    snapshot = result.pop("snapshot", None) if isinstance(result, dict) else None
    image = None
    if isinstance(snapshot, dict) and snapshot.get("png"):
        image = {
            "type": "image",
            "data": snapshot["png"],
            "mimeType": snapshot.get("mime") or "image/png",
        }
        result["snapshot"] = {
            "width": snapshot.get("width"),
            "height": snapshot.get("height"),
            "mime": snapshot.get("mime"),
            "note": "图片以独立 image 内容块返回，此处省略 base64",
        }
    return result, image


def run_tool(client: Client, name: str, args: dict) -> dict:
    if name == "canvas_capabilities":
        return {"content": [text(client.call("GET", "/v1/capabilities"))]}
    if name == "canvas_scene":
        return {"content": [text(client.call("GET", "/v1/scene"))]}
    if name == "canvas_plans":
        return {"content": [text(client.call("GET", "/v1/plans"))]}
    if name == "canvas_audit":
        limit = int(args.get("limit") or 30)
        return {"content": [text(client.call("GET", f"/v1/audit?limit={limit}"))]}
    if name == "canvas_preview":
        max_edge = int(args.get("maxEdge") or 1024)
        shot = client.call("POST", "/v1/snapshot", {"maxEdge": max_edge})
        return {
            "content": [
                {
                    "type": "text",
                    "text": f"画布快照 {shot.get('width')}×{shot.get('height')}（{shot.get('mime')}）",
                },
                {
                    "type": "image",
                    "data": shot.get("png", ""),
                    "mimeType": shot.get("mime") or "image/png",
                },
            ]
        }
    if name == "canvas_execute":
        for key in ("revision", "summary", "ops"):
            if not args.get(key):
                raise CanvasError(f"缺少必填参数 {key}")
        payload = {
            "revision": args["revision"],
            "summary": args["summary"],
            "ops": args["ops"],
            "dryRun": bool(args.get("dryRun")),
            "snapshot": bool(args.get("snapshot")),
        }
        result, image = strip_png(client.call("POST", "/v1/execute", payload))
        content = [text(result)]
        if image:
            content.append(image)
        return {"content": content}
    raise CanvasError("未知工具：" + name)


def handle_message(client: Client | None, message: dict) -> dict | None:
    method = message.get("method")
    ident = message.get("id")
    is_notification = "id" not in message

    if method == "initialize":
        requested = (message.get("params") or {}).get("protocolVersion")
        result = {
            "protocolVersion": requested if isinstance(requested, str) else PROTOCOL_FALLBACK,
            "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": SERVER_INFO,
            "instructions": (
                "这是 TK Prompt Canvas 的画布拼图接口。先调用 canvas_capabilities 了解 op 与坐标约定，"
                "再读取 canvas_scene 拿 revision；每次 canvas_execute 都带上最新 revision。"
                "未开启直接执行时只会生成待审计划（pending=true），需要在桌面确认。"
            ),
        }
        return None if is_notification else {"jsonrpc": "2.0", "id": ident, "result": result}

    if method in ("notifications/initialized", "notifications/cancelled", "initialized"):
        return None

    if method == "ping":
        return None if is_notification else {"jsonrpc": "2.0", "id": ident, "result": {}}

    if method == "tools/list":
        return None if is_notification else {
            "jsonrpc": "2.0",
            "id": ident,
            "result": {"tools": TOOLS},
        }

    if method == "tools/call":
        params = message.get("params") or {}
        name = params.get("name")
        args = params.get("arguments") or {}
        if client is None:
            return {
                "jsonrpc": "2.0",
                "id": ident,
                "result": {
                    "content": [
                        {
                            "type": "text",
                            "text": "未配置连接：请设置 TK_CANVAS_URL 与 TK_CANVAS_TOKEN（应用内「复制连接信息」）。",
                        }
                    ],
                    "isError": True,
                },
            }
        try:
            return {
                "jsonrpc": "2.0",
                "id": ident,
                "result": run_tool(client, name, args),
            }
        except CanvasError as error:
            return {
                "jsonrpc": "2.0",
                "id": ident,
                "result": {
                    "content": [{"type": "text", "text": str(error)}],
                    "isError": True,
                },
            }
        except Exception as error:  # 未预期异常也要回给客户端，而不是静默退出
            log("工具异常：" + repr(error))
            return {
                "jsonrpc": "2.0",
                "id": ident,
                "result": {
                    "content": [{"type": "text", "text": "内部错误：" + repr(error)}],
                    "isError": True,
                },
            }

    if is_notification:
        return None
    return {
        "jsonrpc": "2.0",
        "id": ident,
        "error": {"code": -32601, "message": "不支持的方法：" + str(method)},
    }


def parse_connection(argv: list[str]) -> tuple[str, str]:
    url = os.environ.get("TK_CANVAS_URL", "")
    token = os.environ.get("TK_CANVAS_TOKEN", "")
    index = 0
    while index < len(argv):
        item = argv[index]
        if item == "--url" and index + 1 < len(argv):
            url = argv[index + 1]
            index += 2
        elif item == "--token" and index + 1 < len(argv):
            token = argv[index + 1]
            index += 2
        elif item == "--help":
            log("用法：canvas_mcp.py [--url http://127.0.0.1:PORT] [--token TOKEN]")
            index += 1
        else:
            index += 1
    return url, token


def main() -> int:
    url, token = parse_connection(sys.argv[1:])
    client = Client(url, token) if url and token else None
    log("启动：" + ("已连接 " + url if client else "未配置连接，工具会返回提示"))
    for raw in sys.stdin.buffer:
        line = raw.decode("utf-8", "replace").strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except json.JSONDecodeError:
            send(
                {
                    "jsonrpc": "2.0",
                    "id": None,
                    "error": {"code": -32700, "message": "JSON 解析失败"},
                }
            )
            continue
        try:
            reply = handle_message(client, message)
        except Exception as error:
            log("处理异常：" + repr(error))
            reply = {
                "jsonrpc": "2.0",
                "id": message.get("id"),
                "error": {"code": -32603, "message": repr(error)},
            }
        if reply is not None:
            send(reply)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        raise SystemExit(0)
