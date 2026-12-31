import { afterEach, expect, test } from "vitest";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { AgentService } from "../electron/agent";
import { emptyProject, makeNode } from "../shared/model";
import { executeBatch, revision, type Command } from "../shared/scene/commands";

const roots: string[] = [];
const children: ChildProcessWithoutNullStreams[] = [];
afterEach(async () => {
  for (const child of children.splice(0)) child.kill();
  for (const root of roots.splice(0))
    await fs.rm(root, { recursive: true, force: true });
});

/** 真实 MCP stdio 客户端：只按行收发 JSON-RPC，不做任何模拟。 */
class McpClient {
  private buffer = "";
  private pending = new Map<number, (value: unknown) => void>();
  private nextId = 1;
  constructor(private readonly child: ChildProcessWithoutNullStreams) {
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      this.buffer += chunk;
      let index = this.buffer.indexOf("\n");
      while (index >= 0) {
        const line = this.buffer.slice(0, index).trim();
        this.buffer = this.buffer.slice(index + 1);
        if (line) this.dispatch(line);
        index = this.buffer.indexOf("\n");
      }
    });
  }

  private dispatch(line: string) {
    const message = JSON.parse(line) as { id?: number };
    if (typeof message.id === "number") {
      this.pending.get(message.id)?.(message);
      this.pending.delete(message.id);
    }
  }

  request(method: string, params?: unknown) {
    const id = this.nextId++;
    const message = { jsonrpc: "2.0", id, method, params };
    return new Promise<Record<string, any>>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`MCP ${method} 超时`)),
        20000,
      );
      this.pending.set(id, (value) => {
        clearTimeout(timer);
        resolve(value as Record<string, any>);
      });
      this.child.stdin.write(JSON.stringify(message) + "\n");
    });
  }

  notify(method: string) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method }) + "\n");
  }
}

test("真实 MCP stdio 客户端可读能力、读场景、执行与取图", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-mcp-"));
  roots.push(root);
  const service = new AgentService(root, async () => ({ text: "{}" })),
    project = emptyProject(),
    title = makeNode({ kind: "prompt", name: "标题", text: "原本文案" });
  project.nodes.push(title);
  const bridge = {
    export: async () => ({
      png: "iVBORw0KGgoAAAANSUhEUg==",
      width: 8,
      height: 8,
      mime: "image/png",
    }),
    apply: async (commands: Command[]) => {
      service.publish(executeBatch(project, commands, "agent").project, []);
    },
  };
  service.configure({ bridge, app: { name: "TK", version: "0.5.0" } });
  service.publish(project, [title.id]);
  service.setPolicy({ direct: true });
  const status = await service.start(),
    token = (JSON.parse(service.credentials()) as { token: string }).token,
    python = path.join(process.cwd(), "runtime", "python.exe");
  await expect(fs.access(python)).resolves.toBeUndefined();
  const child = spawn(
    python,
    [
      "-I",
      "-B",
      path.join(process.cwd(), "mcp", "canvas_mcp.py"),
      "--url",
      status.url!,
      "--token",
      token,
    ],
    { stdio: ["pipe", "pipe", "pipe"] },
  );
  children.push(child);
  const mcp = new McpClient(child);
  try {
    const ready = await mcp.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "vitest", version: "0" },
    });
    expect(ready.result.serverInfo.name).toBe("tk-prompt-canvas");
    expect(ready.result.capabilities.tools).toBeTypeOf("object");
    mcp.notify("notifications/initialized");

    const listed = await mcp.request("tools/list");
    expect(
      (listed.result.tools as { name: string }[]).map((tool) => tool.name),
    ).toEqual([
      "canvas_capabilities",
      "canvas_scene",
      "canvas_execute",
      "canvas_preview",
      "canvas_plans",
      "canvas_audit",
      "canvas_stage_state",
      "canvas_search_local_assets",
      "canvas_search_character",
      "canvas_search_gallery",
      "canvas_import_gallery_image",
      "canvas_stage_execute",
      "canvas_stage_run",
    ]);
    const auto = spawn(
      python,
      ["-I", "-B", path.join(process.cwd(), "mcp", "canvas_mcp.py")],
      {
        env: {
          ...process.env,
          TK_CANVAS_DATA: root,
          TK_CANVAS_URL: "",
          TK_CANVAS_TOKEN: "",
        },
      },
    );
    children.push(auto);
    const discover = new McpClient(auto);
    const state = await discover.request("tools/call", {
      name: "canvas_stage_state",
      arguments: {},
    });
    expect(JSON.parse(state.result.content[0].text).revision).toBe(
      revision(project),
    );
    const capabilities = await mcp.request("tools/call", {
      name: "canvas_capabilities",
      arguments: {},
    });
    const described = JSON.parse(capabilities.result.content[0].text);
    expect(described.version).toBe("canvas-agent/1");
    expect(described.session.directExecute).toBe(true);
    expect(described.ops).toHaveLength(19);
    expect(described.layout.canvasRule).toContain("16");

    const scene = await mcp.request("tools/call", {
      name: "canvas_scene",
      arguments: {},
    });
    const current = JSON.parse(scene.result.content[0].text);
    expect(current.revision).toBe(revision(project));
    expect(current.problems).toBeInstanceOf(Array);

    for (const op of [
      {op:"recipe",recipeId:"dual-composition"},
      {op:"create-region",label:"text",x:20,y:30,width:100,height:120,caption:"白字"},
      {op:"transfer",direction:"layout-to-puzzle",ids:[title.id]},
    ]) {
      const response=await mcp.request("tools/call",{name:"canvas_execute",arguments:{
        revision:current.revision,summary:"试排",ops:[op],dryRun:true,
      }})
      expect(response.result.isError).toBeUndefined()
      const result=JSON.parse(response.result.content[0].text)
      expect(result.problems).toBeInstanceOf(Array)
      if(op.op==="create-region")expect(result.problems.join(" ")).toContain("缺少实际文字")
    }
    const preview = await mcp.request("tools/call", {
      name: "canvas_execute",
      arguments: {
        revision: current.revision,
        summary: "试排一下标题",
        ops: [{ op: "transform", items: [{ id: title.id, x: 210 }] }],
        dryRun: true,
      },
    });
    expect(preview.result.isError).toBeUndefined();
    const plan = JSON.parse(preview.result.content[0].text);
    expect(plan.applied).toBe(false);
    expect(plan.problems).toBeInstanceOf(Array);
    expect(plan.diff.changed[0].fields).toContain("x");

    const applied = await mcp.request("tools/call", {
      name: "canvas_execute",
      arguments: {
        revision: current.revision,
        summary: "移动标题",
        ops: [{ op: "transform", items: [{ id: title.id, x: 210 }] }],
        snapshot: true,
      },
    });
    const content = applied.result.content as {
      type: string;
      text?: string;
      data?: string;
      mimeType?: string;
    }[];
    const outcome = JSON.parse(content[0].text!);
    expect(outcome.applied).toBe(true);
    expect(outcome.problems).toBeInstanceOf(Array);
    expect(outcome.snapshot.note).toContain("image");
    const image = content.find((part) => part.type === "image");
    expect(image?.mimeType).toBe("image/png");
    expect((image?.data ?? "").length).toBeGreaterThan(8);

    const shot = await mcp.request("tools/call", {
      name: "canvas_preview",
      arguments: { maxEdge: 512 },
    });
    expect(
      (shot.result.content as { type: string }[]).some(
        (part) => part.type === "image",
      ),
    ).toBe(true);

    const bad = await mcp.request("tools/call", {
      name: "canvas_nope",
      arguments: {},
    });
    expect(bad.result.isError).toBe(true);

    const audit = await mcp.request("tools/call", {
      name: "canvas_audit",
      arguments: { limit: 5 },
    });
    const entries = JSON.parse(audit.result.content[0].text) as {
      transport: string;
      status: string;
    }[];
    expect(entries.map((entry) => entry.status).sort()).toEqual([
      "applied",
      "preview", "preview", "preview", "preview",
    ]);
    expect(entries.every((entry) => entry.transport === "http")).toBe(true);
    const trial = await discover.request("tools/call", {
      name: "canvas_stage_execute",
      arguments: {
        revision: service.status().revision,
        ops: [{ op: "create" }],
        dryRun: true,
      },
    });
    expect(JSON.parse(trial.result.content[0].text).applied).toBe(false);
  } finally {
    child.kill();
    await service.stop();
  }
}, 60000);
