import {
  StageService,
  type Services,
  type StageInput,
  type Compiled,
} from "./stage-service";
import { stageOp, type Focus } from "../shared/agent/stage";
import type { ExecuteRequest } from "../shared/agent/contract";
import { mkdirSync, writeFileSync, readFileSync, unlinkSync } from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { planRequestSchema, type AgentPlan } from "../shared/agent/plan";
import {
  capabilities,
  defaultPolicy,
  executeRequestSchema,
  guardCommands,
  maxBodyBytes,
  type AgentAudit,
  type AgentPolicy,
  type ExecuteResult,
} from "../shared/agent/contract";
import { diffProjects, summarizeDiff } from "../shared/agent/diff";
import { compileOps } from "../shared/agent/ops";
import { type Project, projectSchema } from "../shared/model";
import {
  commandSchema,
  executeBatch,
  revision,
  type Command,
} from "../shared/scene/commands";

type Chat = (messages: unknown[]) => Promise<{ text: string }>;

/** 主进程与渲染进程之间的桥。渲染进程是唯一能出图与改场景的地方。 */
import {compileScene as compileLayout} from "../shared/moss/adapter"
const problems=(p:Project)=>compileLayout(p,{clip:true}).issues.map(i=>i.message)
export type AgentBridge = {
  export(
    maxEdge: number,
  ): Promise<{ png: string; width: number; height: number }>;
  apply(
    commands: Command[],
    summary: string,
    expected?: string,
    focus?: Focus,
  ): Promise<void>;
};

type Config = {
  services?: Services;
  bridge: AgentBridge | null;
  app: { name: string; version: string };
  workflow: { comfyUrl: string | null };
};

const auditLimit = 200;

export class AgentService {
  private scene: Project | null = null;
  private selection: string[] = [];
  private server: http.Server | null = null;
  private token = "";
  private port = 0;
  private config: Config = {
    bridge: null,
    app: { name: "TK Prompt Canvas", version: "0.0.0" },
    workflow: { comfyUrl: null },
  };
  private agentPolicy: AgentPolicy = { ...defaultPolicy };
  constructor(
    readonly root: string,
    private chat: Chat,
  ) {}
  /** 主进程启动时注入渲染桥、应用版本与外部工作流地址。 */
  configure(patch: Partial<Config>) {
    this.config = { ...this.config, ...patch };
    return this.policy();
  }
  policy() {
    return {
      ...this.agentPolicy,
      // direct 必须本会话显式打开，且只有渲染桥在场时才有意义。
      direct: this.agentPolicy.direct && !!this.config.bridge,
      bridge: !!this.config.bridge,
    };
  }
  setPolicy(patch: Partial<AgentPolicy>) {
    this.agentPolicy = { ...this.agentPolicy, ...patch };
    return this.policy();
  }
  readonly puzzle = new StageService(
    () => {
      if (!this.scene) throw Error("画布尚未发布");
      return this.scene;
    },
    () => {
      if (!this.config.services) throw Error("桌面服务未就绪");
      return this.config.services;
    },
    () => this.policy(),
    (p, i, c) => this.commit(p, i, c, true),
  );
  publish(p: Project, selection: string[], focus?: Focus) {
    if (p.id !== this.scene?.id) this.puzzle.reset();
    if (focus) this.puzzle.active = focus;
    this.scene = projectSchema.parse(p);
    this.selection = selection.filter((id) => p.nodes.some((n) => n.id === id));
    return this.status();
  }
  status() {
    return {
      running: !!this.server,
      url: this.server ? `http://127.0.0.1:${this.port}` : null,
      revision: this.scene ? revision(this.scene) : null,
      selection: this.selection,
      policy: this.policy(),
    };
  }
  private snapshot() {
    if (!this.scene) throw Error("画布尚未发布");
    const p = this.scene;
    return {
      revision: revision(p), problems:problems(p),
      id: p.id,
      name: p.name,
      stage: this.puzzle.state(),
      canvas: p.canvas,
      prompt: p.prompt,
      nodes: p.nodes,
      entities: p.entities,
      selection: this.selection,
      assets: p.assets.map(({ id, name, width, height, hash }) => ({
        id,
        name,
        width,
        height,
        hash,
      })),
    };
  }
  capabilities() {
    if (!this.scene) throw Error("画布尚未发布");
    return {
      stage: {
        schema: z.toJSONSchema(stageOp),
        boards: this.puzzle.state().boards.length,
      },
      ...capabilities({
        app: this.config.app,
        project: this.scene,
        selection: this.selection,
        url: this.status().url,
        policy: this.policy(),
        workflow: this.config.workflow,
      }),
    };
  }
  async plans() {
    const dir = path.join(this.root, "agent", "plans");
    await fs.mkdir(dir, { recursive: true });
    const result: AgentPlan[] = [];
    for (const file of await fs.readdir(dir)) {
      if (!/^[a-f0-9-]{36}\.json$/.test(file)) continue;
      try {
        result.push(
          JSON.parse(await fs.readFile(path.join(dir, file), "utf8")),
        );
      } catch {}
    }
    return result
      .sort((a, b) => b.created.localeCompare(a.created))
      .slice(0, 100);
  }
  private async write(plan: AgentPlan) {
    const dir = path.join(this.root, "agent", "plans");
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, plan.id + ".json"),
      temp = file + ".tmp";
    await fs.writeFile(temp, JSON.stringify(plan));
    await fs.rename(temp, file);
  }

  /** 把一组已编译命令落成待审计划。命令必须已经过闸门。 */
  private async plan(
    commands: Command[],
    summary: string,
    before: Project,
    focus?: Focus,
  ): Promise<AgentPlan> {
    const after = executeBatch(before, commands, "agent").project;
    const plan: AgentPlan = {
      id: crypto.randomUUID(),
      revision: revision(before),
      summary,
      commands,
      created: new Date().toISOString(),
      status: "pending",
      focus,
      diff: diffProjects(before, after),
    };
    await this.write(plan);
    return plan;
  }

  /** 兼容旧客户端：直接提交规范命令，仍然只落计划、不执行。 */
  async stage(raw: unknown) {
    if (!this.scene) throw Error("画布尚未发布");
    const input = planRequestSchema.parse(raw),
      before = this.scene;
    if (input.revision !== revision(before))
      throw Error("画布版本已变化，请重新读取场景");
    guardCommands(before, input.commands, this.agentPolicy);
    return this.plan(input.commands, input.summary, before);
  }

  /**
   * 统一执行入口。三种结果：
   * 1. dryRun：只回差异，供 Agent 预检。
   * 2. 未开直接执行：落待审计划，由人确认。
   * 3. 已开直接执行：交渲染进程走同一 store.batch，一次一个撤销步。
   */
  async execute(raw: unknown): Promise<ExecuteResult> {
    if (!this.scene) throw Error("画布尚未发布");
    const input = executeRequestSchema.parse(raw),
      before = this.scene;
    if (input.revision !== revision(before))
      throw Error("画布版本已变化，请重新读取场景后再执行");
    return this.commit(before, input, compileOps(before, input.ops));
  }
  private async commit(
    before: Project,
    input: ExecuteRequest | StageInput,
    { commands, notes, focus }: Compiled,
    stage = false,
  ): Promise<ExecuteResult> {
    const trusted = stage
      ? new Set(
          commands.flatMap((c) =>
            c.kind === "add" ? c.assets.map((a) => a.id) : [],
          ),
        )
      : undefined;
    guardCommands(before, commands, this.agentPolicy, trusted);
    const preview = executeBatch(before, commands, "agent").project,
      diff = diffProjects(before, preview),
      changed = summarizeDiff(diff);
    const auditId = crypto.randomUUID();
    const audit = async (
      status: AgentAudit["status"],
      revisionAfter: string,
      error?: string,
    ) => {
      await this.writeAudit({
        id: auditId,
        at: new Date().toISOString(),
        transport: "http",
        summary: input.summary,
        dryRun: input.dryRun,
        revisionBefore: revision(before),
        revisionAfter,
        ops: input.ops,
        commands,
        status,
        changed,
        error,
      });
    };
    if (input.dryRun) {
      await audit("preview", revision(before));
      return {
        ok: true,
        applied: false,
        pending: false,
        revision: revision(before),
        commands: commands.length,
        notes,
        auditId,
        diff,
        changed,
        problems:problems(preview), snapshot:input.snapshot ? await this.export(1024) : undefined,
      };
    }
    if (!this.policy().direct || (stage && notes.length)) {
      const plan = await this.plan(
        commands,
        [input.summary, ...notes].join(" · "),
        before,
        focus,
      );
      await audit("preview", revision(before));
      return {
        ok: true,
        applied: false,
        pending: true,
        revision: revision(before),
        commands: commands.length,
        notes,
        auditId,
        diff,
        changed,
        plan: { id: plan.id, summary: plan.summary },
        problems:problems(preview), snapshot:input.snapshot ? await this.export(1024) : undefined,
      };
    }
    const bridge = this.config.bridge;
    if (!bridge) throw Error("桌面窗口未就绪，无法执行；请在前台打开应用");
    await bridge.apply(commands, input.summary, revision(before), focus);
    if (focus) this.puzzle.active = focus;
    // 渲染进程应用后会立刻 publish 新场景；这里等一下最新 revision。
    const after = this.scene ? revision(this.scene) : revision(before);
    await audit("applied", after);
    return {
      ok: true,
      applied: true,
      pending: false,
      revision: after,
      commands: commands.length,
      notes,
      auditId,
      diff,
      changed,
      problems:problems(this.scene??preview), snapshot:input.snapshot ? await this.export(1024) : undefined,
    };
  }

  private async export(maxEdge: number) {
    const bridge = this.config.bridge;
    if (!bridge) throw Error("桌面窗口未就绪，无法生成画面快照");
    return bridge.export(maxEdge);
  }

  async snapshotPng(maxEdge = 1024) {
    if (!this.scene) throw Error("画布尚未发布");
    return this.export(Math.max(256, Math.min(2048, maxEdge)));
  }

  private auditDir() {
    return path.join(this.root, "agent", "audit");
  }
  private async writeAudit(entry: AgentAudit) {
    const dir = this.auditDir();
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(
      dir,
      entry.at.replace(/[:.]/g, "-") + "-" + entry.id + ".json",
    );
    await fs
      .writeFile(file + ".tmp", JSON.stringify(entry))
      .then(() => fs.rename(file + ".tmp", file));
    const files = (await fs.readdir(dir))
      .filter((f) => f.endsWith(".json"))
      .sort();
    for (const old of files.slice(0, Math.max(0, files.length - auditLimit)))
      await fs.rm(path.join(dir, old), { force: true });
  }
  async audits(limit = 30) {
    const dir = this.auditDir();
    let files: string[] = [];
    try {
      files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json")).sort();
    } catch {
      return [];
    }
    const result: AgentAudit[] = [];
    for (const file of files
      .slice(-Math.max(1, Math.min(100, limit)))
      .reverse()) {
      try {
        result.push(
          JSON.parse(await fs.readFile(path.join(dir, file), "utf8")),
        );
      } catch {}
    }
    return result;
  }

  async natural(task: string) {
    const { stage: _stage, ...scene } = this.snapshot(),
      schema = z.toJSONSchema(commandSchema, { io: "input" }),
      caps = this.capabilities();
    const result = await this.chat([
      {
        role: "system",
        content:
          "你是画布编辑计划器。仅提出可审核命令，不执行操作。只返回 JSON {summary:中文摘要,commands:[场景命令]}。必须引用已有对象ID；不导入文件、不修改生成配置、不猜测或合并人物身份。坐标是各对象父组的局部坐标。创建节点必须填写 schema 必需字段，优先修改已有对象。命令 schema：" +
          JSON.stringify(schema) +
          "\n画布能力与素材：" +
          JSON.stringify({
            canvas: caps.scene.canvas,
            coordinates: caps.coordinates,
            assets: caps.assets,
            layout: caps.layout,
          }),
      },
      { role: "user", content: JSON.stringify({ task, scene }) },
    ]);
    let raw;
    try {
      raw = JSON.parse(
        result.text
          .trim()
          .replace(/^```(?:json)?\s*/i, "")
          .replace(/\s*```$/, ""),
      );
    } catch {
      throw Error("模型没有返回可解析计划；未修改画布");
    }
    return this.stage({ ...raw, revision: scene.revision });
  }
  async review(id: string, p: Project) {
    const plan = (await this.plans()).find((v) => v.id === id);
    if (!plan || plan.status !== "pending") throw Error("计划不存在或已处理");
    if (plan.revision !== revision(p)) throw Error("计划已过期，请重新生成");
    executeBatch(p, plan.commands, "agent");
    return plan;
  }
  async decide(
    id: string,
    status: "applied" | "rejected",
    appliedRevision?: string,
  ) {
    const plan = (await this.plans()).find((v) => v.id === id);
    if (!plan || plan.status !== "pending") throw Error("计划不存在或已处理");
    plan.status = status;
    plan.appliedRevision = appliedRevision;
    await this.write(plan);
    return plan;
  }
  private get connection() {
    return path.join(this.root, "agent", "connection.json");
  }
  async start() {
    if (this.server) return this.status();
    this.token = crypto.randomBytes(32).toString("hex");
    const server = http.createServer((req, res) => void this.route(req, res));
    // 快照是几百 KB 到数 MB 的 base64，响应时间需要余量。
    server.requestTimeout = 120000;
    server.headersTimeout = 10000;
    server.maxHeadersCount = 30;
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        server.off("error", reject);
        resolve();
      });
    });
    this.server = server;
    this.port = (server.address() as { port: number }).port;
    try {
      mkdirSync(path.dirname(this.connection), { recursive: true });
      writeFileSync(
        this.connection,
        JSON.stringify({
          url: this.status().url,
          token: this.token,
          pid: process.pid,
          updatedAt: new Date().toISOString(),
        }),
        { mode: 0o600 },
      );
    } catch (e) {
      await this.stop();
      throw e;
    }
    return this.status();
  }
  credentials() {
    if (!this.server) throw Error("请先启动 Agent API");
    return JSON.stringify(
      { url: this.status().url, token: this.token },
      null,
      2,
    );
  }
  async stop() {
    const server = this.server;
    if (server) {
      try {
        if (
          JSON.parse(readFileSync(this.connection, "utf8")).token === this.token
        )
          unlinkSync(this.connection);
      } catch {}
      this.puzzle.reset();
    }
    this.server = null;
    this.token = "";
    if (server)
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    return this.status();
  }
  private async body(req: IncomingMessage) {
    let size = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxBodyBytes) throw Error("请求超过 2MB");
      chunks.push(chunk as Buffer);
    }
    const text = Buffer.concat(chunks).toString("utf8");
    return text ? JSON.parse(text) : {};
  }
  private async route(req: IncomingMessage, res: ServerResponse) {
    const send = (status: number, value: unknown) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(value));
    };
    if (req.headers.host !== `127.0.0.1:${this.port}` || req.headers.origin) {
      send(403, { error: "只允许本地 Agent 客户端" });
      return;
    }
    const supplied = String(req.headers.authorization || "").replace(
      /^Bearer /,
      "",
    );
    const a = crypto.createHash("sha256").update(supplied).digest(),
      b = crypto.createHash("sha256").update(this.token).digest();
    if (!this.token || !crypto.timingSafeEqual(a, b)) {
      send(401, { error: "需要有效 Bearer token" });
      return;
    }
    try {
      const url = new URL(req.url || "/", `http://127.0.0.1:${this.port}`),
        route = `${req.method} ${url.pathname}`;
      switch (route) {
        case "GET /v1/stage":
          return send(200, this.puzzle.state());
        case "POST /v1/assets/search":
          return send(200, await this.puzzle.search(await this.body(req)));
        case "POST /v1/characters/search":
          return send(200, await this.puzzle.characters(await this.body(req)));
        case "POST /v1/gallery/search":
          return send(200, await this.puzzle.gallery(await this.body(req)));
        case "POST /v1/gallery/import":
          return send(200, await this.puzzle.importImage(await this.body(req)));
        case "POST /v1/stage/execute":
          return send(200, await this.puzzle.execute(await this.body(req)));
        case "POST /v1/stage/run":
          return send(200, await this.puzzle.run(await this.body(req)));

        case "GET /v1/scene":
          send(200, this.snapshot());
          return;
        case "GET /v1/capabilities":
          send(200, this.capabilities());
          return;
        case "GET /v1/audit":
          send(
            200,
            await this.audits(Number(url.searchParams.get("limit") || 30)),
          );
          return;
        case "GET /v1/plans":
          send(200, await this.plans());
          return;
        case "POST /v1/plans":
          send(201, await this.stage(await this.body(req)));
          return;
        case "POST /v1/execute":
          send(200, await this.execute(await this.body(req)));
          return;
        case "POST /v1/snapshot": {
          const input = (await this.body(req)) as { maxEdge?: number };
          send(200, await this.snapshotPng(Number(input.maxEdge) || 1024));
          return;
        }
        default:
          send(404, {
            error:
              "支持 GET /v1/scene|/v1/capabilities|/v1/plans|/v1/audit，POST /v1/execute|/v1/plans|/v1/snapshot",
          });
      }
    } catch (error) {
      send(400, {
        error: error instanceof Error ? error.message : "Agent 请求失败",
      });
    }
  }
}
