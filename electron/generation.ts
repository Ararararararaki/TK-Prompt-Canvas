import { publishJobFile } from "./job-file";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";
import type { Crop, Project } from "../shared/model";
import { graphOutputAnchor, isGenerationNode } from "../shared/prompt-graph";
import {
  graphSchema,
  prepareWorkflow,
  workflowFields,
  suggestBindings,
  type Workflow,
  type WorkflowHistory,
  type WorkflowListEntry,
  type RecentWorkflow,
  type GenerationPreview,
  type GenerationJob,
} from "../shared/workflows";
import { revision } from "../shared/scene/commands";
import { requestJson, responseBytes, type HttpFetch } from "./http";
import { LoraService } from "./loras";
import { AssetRegistry, MAX_INPUT_PIXELS } from "./assets";

type Plan = GenerationPreview & {
  fingerprint: string;
  url: string;
  used: boolean;
  frontend?: Record<string, unknown>;
  outputTargets?: string[];
  referenceUpload?: {
    nodeId: string;
    assetId: string;
    hash: string;
    crop?: Crop;
  };
};
type HistoryEntry = {
  prompt?: [
    number,
    string,
    unknown,
    {
      create_time?: number;
      extra_pnginfo?: { workflow?: Record<string, unknown> };
    },
    string[]?,
  ];
  outputs?: Record<string, { images?: { filename: string; type: string }[] }>;
  status?: {
    status_str?: string;
    messages?: [string, { timestamp?: number }][];
  };
};
const historyImage = (entry: HistoryEntry) => {
  const images = Object.values(entry.outputs ?? {}).flatMap(
    (output) => output.images ?? [],
  );
  return (images.find((image) => image.type === "output") ?? images[0])
    ?.filename;
};
const historyTime = (entry: HistoryEntry) =>
  entry.status?.messages?.find(([kind]) => kind === "execution_start")?.[1]
    .timestamp ?? entry.prompt?.[3]?.create_time;
const fingerprint = (p: Project) =>
  crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        id: p.id,
        revision: revision(p),
        generation: p.generation,
        canvas: p.canvas,
        prompt: p.prompt,
        nodes: p.nodes,
        entities: p.entities,
        promptGraph: p.promptGraph,
      }),
    )
    .digest("hex");
import {stageWorkflowId,stageGraph} from "../shared/stage-generation";
import { SamplingStream } from "./sampling";
export class GenerationService {
  private streams = new Map<string, SamplingStream>();
  async frame(id:string){
    let stream=this.streams.get(id);
    if(!stream){
      const {job}=await this.record(id);
      if(!job.promptId || !["running","queued"].includes(job.status) || job.comfyUrl!==(await this.loras.config()).comfyUrl)return {};
      stream=this.streams.get(id)??new SamplingStream(job.comfyUrl,id,job.promptId,()=>this.streams.delete(id));
      this.streams.set(id,stream);
    }
    return stream.read();
  }
  private plans = new Map<string, Plan>();
  constructor(
    private root: string,
    private loras: LoraService,
    private registry: AssetRegistry,
    private fetcher: HttpFetch,
  ) {}
  private get folder() {
    return path.join(this.root, "generation");
  }
  async recent(): Promise<RecentWorkflow[]> {
    const { comfyUrl } = await this.loras.config(),
      data = await requestJson(this.fetcher, comfyUrl + "/history?max_items=8");
    return Object.entries(data as Record<string, HistoryEntry>)
      .sort(
        (a, b) =>
          (historyTime(b[1]) ?? 0) - (historyTime(a[1]) ?? 0) ||
          (b[1].prompt?.[0] ?? 0) - (a[1].prompt?.[0] ?? 0),
      )
      .map(([id, entry]) => {
        const image =
          entry.status?.status_str === "success"
            ? historyImage(entry)
            : undefined;
        const stamp = historyTime(entry);
        return {
          id,
          image,
          name: [
            image || entry.status?.status_str || "历史任务",
            stamp ? new Date(stamp).toLocaleString("zh-CN") : id.slice(0, 8),
          ].join(" · "),
        };
      });
  }
  async stageHistory(id:string){
    const {comfyUrl}=await this.loras.config();
    const data=await requestJson(this.fetcher,comfyUrl+"/history/"+encodeURIComponent(id));
    const entry:HistoryEntry|undefined=data[id];
    if(entry?.status?.status_str!=="success"||!historyImage(entry))throw Error("未找到成功出图的历史记录");
    return graphSchema.parse(entry.prompt?.[2]);
  }
  async fromHistory(id: string) {
    const { comfyUrl } = await this.loras.config(),
      data = await requestJson(
        this.fetcher,
        comfyUrl + "/history/" + encodeURIComponent(id),
      );
    const entry: HistoryEntry | undefined = data[id];
    if (!entry?.prompt?.[2]) throw Error("宿主中没有此历史工作流");
    const filename = historyImage(entry);
    return this.importGraph(
      entry.prompt[2],
      "完整历史 · " + (filename || id.slice(0, 8)),
      {
        promptId: id,
        filename,
        timestamp: historyTime(entry),
        frontend: entry.prompt[3]?.extra_pnginfo?.workflow,
        outputs: entry.prompt[4],
      },
    );
  }
  async importGraph(raw: unknown, name: string, history?: WorkflowHistory) {
    const graph = graphSchema.parse(raw);
    const json = JSON.stringify(graph);
    if (Buffer.byteLength(json) > 16 * 1024 * 1024)
      throw Error("工作流超过 16MB");
    const digest = crypto.createHash("sha256").update(json);
    if (history) digest.update("\ncomfy-history\n" + history.promptId);
    const id = digest.digest("hex"),
      folder = path.join(this.folder, "workflows");
    await fs.mkdir(folder, { recursive: true });
    const file = path.join(folder, id + ".json");
    try {
      await fs.access(file);
    } catch {
      await fs.writeFile(
        file,
        JSON.stringify(
          { id, name, graph, history, created: new Date().toISOString() },
          null,
          2,
        ),
        { flag: "wx" },
      );
    }
    return this.workflow(id);
  }
  async workflow(
    id: string,
    hostInfo?: Record<string, any>,
  ): Promise<Workflow> {
    if (!/^[a-f0-9]{64}$/.test(id)) throw Error("无效工作流标识");
    const saved = id===stageWorkflowId ? {graph:stageGraph(),name:"拼图工作台 · MOSS 文生图",created:""}:JSON.parse(
        await fs.readFile(
          path.join(this.folder, "workflows", id + ".json"),
          "utf8",
        ),
      ),
      graph = graphSchema.parse(saved.graph);
    const { comfyUrl } = await this.loras.config(),
      info =
        hostInfo ??
        (await requestJson(this.fetcher, comfyUrl + "/object_info"));
    const fields = workflowFields(graph, info);
    return {
      id,
      name: saved.name,
      created: saved.created,
      history: saved.history,
      graph,
      fields,
      defaults: suggestBindings(fields),
    };
  }
  async listWorkflows(): Promise<WorkflowListEntry[]> {
    const folder = path.join(this.folder, "workflows");
    await fs.mkdir(folder, { recursive: true });
    const files = (await fs.readdir(folder)).filter((f) =>
      /^[a-f0-9]{64}\.json$/.test(f),
    );
    const entries = await Promise.all(
      files.map(async (file) => {
        const v = JSON.parse(
          await fs.readFile(path.join(folder, file), "utf8"),
        );
        return {
          id: v.id,
          name: v.name,
          created: v.created,
          historical: !!v.history,
        };
      }),
    );
    return entries.sort((a, b) => b.created.localeCompare(a.created));
  }
  async prepare(project: Project): Promise<GenerationPreview> {
    const id = project.generation.workflowId;
    if (!id) throw Error("请先导入并选择 API 工作流");
    const { comfyUrl } = await this.loras.config();
    const info = await requestJson(this.fetcher, comfyUrl + "/object_info");
    const workflow = await this.workflow(id, info);
    const resources = workflow.history
      ? []
      : (await this.loras.library()).resources;
    const result = prepareWorkflow(project, workflow, resources, info);
    const outputId = project.generation.graphOutputId;
    const original = outputId ? graphOutputAnchor(project, outputId) : null;
    const canvasNode = project.promptGraph.nodes.find(
      (node) => node.id === outputId,
    );
    if (workflow.history && original)
      result.warnings.push("完整历史沿用工作流中的图片输入。");
    const reference =
      !workflow.history &&
      (original || isGenerationNode(canvasNode)) &&
      (() => {
        const loading = Object.entries(result.graph).filter(
          ([, node]) => node.class_type === "LoadImage",
        );
        const configured = project.generation.bindings.reference?.nodeId;
        const usesLatent = (id: string) => {
          const visit = (value: unknown, seen: Set<string>): boolean => {
            if (
              !Array.isArray(value) ||
              value.length !== 2 ||
              typeof value[0] !== "string" ||
              !Number.isInteger(value[1])
            )
              return false;
            const [key] = value;
            if (key === id) return true;
            if (seen.has(key)) return false;
            seen.add(key);
            return Object.values(result.graph[key]?.inputs ?? {}).some((next) =>
              visit(next, seen),
            );
          };
          return Object.values(result.graph).some(
            (node) =>
              /sampler/i.test(node.class_type) &&
              visit(node.inputs.latent_image, new Set()),
          );
        };
        const candidates = loading.filter(([id]) => usesLatent(id));
        if (!candidates.length && !configured) {
          if (original)
            result.warnings.push(
              "本次仅提交提示词，构图和姿势由文生图模板重新生成。",
            );
          return null;
        }
        if (!original) {
          result.errors.push("请给生图节点接一张原图，或选用文生图模板。");
          return null;
        }
        const chosen = configured
          ? candidates.find(([id]) => id === configured)
          : candidates.length === 1
            ? candidates[0]
            : null;
        const asset = project.assets.find(
          (asset) => asset.id === original.source.assetId,
        );
        if (!asset)
          result.errors.push("换人的原图已离线，请补回项目中的参考图。");
        if (!chosen)
          result.errors.push(
            "此模板的原图入口未确定。请绑定接入采样器 latent 的 LoadImage，或选择文生图模板。",
          );
        if (!asset || !chosen) return null;
        result.warnings.push(
          "提交时会把选定原图发送给本机 ComfyUI。构图保留程度由工作流决定。",
        );
        return {
          nodeId: chosen[0],
          assetId: asset.id,
          hash: asset.hash,
          crop: original.source.crop ?? asset.metadata?.crop,
        };
      })();
    const plan: Plan = {
      ...result,
      id: crypto.randomUUID(),
      revision: revision(project),
      workflowId: id,
      name: workflow.name,
      created: new Date().toISOString(),
      fingerprint: fingerprint(project),
      url: comfyUrl,
      used: false,
      frontend: workflow.history?.frontend,
      outputTargets: workflow.history?.outputs,
      ...(reference && original
        ? {
            reference: { name: original.name, nodeId: reference.nodeId },
            referenceUpload: reference,
          }
        : {}),
    };
    for (const [key, p] of this.plans)
      if (Date.now() - Date.parse(p.created) > 10 * 60 * 1000)
        this.plans.delete(key);
    this.plans.set(plan.id, plan);
    const {
      fingerprint: _,
      url,
      used,
      referenceUpload,
      frontend,
      outputTargets,
      ...safe
    } = plan;
    return safe;
  }
  private async writeJob(job: GenerationJob, graph?: unknown) {
    const folder = path.join(this.folder, "jobs");
    await fs.mkdir(folder, { recursive: true });
    const file = path.join(folder, job.id + ".json"),
      temp = file + "." + crypto.randomUUID() + ".tmp";
    let record: any = {};
    try {
      record = JSON.parse(await fs.readFile(file, "utf8"));
    } catch (e: any) {
      if (e.code !== "ENOENT") throw e;
    }
    await fs.writeFile(
      temp,
      JSON.stringify({ ...record, job, ...(graph ? { graph } : {}) }, null, 2),
    );
    await publishJobFile(temp, file);
  }
  async submit(id: string, project: Project, preview?:boolean) {
    const plan = this.plans.get(id);
    if (!plan || plan.used) throw Error("预览已使用或不存在，请重新生成预览");
    const cfg = await this.loras.config();
    if (
      plan.url !== cfg.comfyUrl ||
      plan.fingerprint !== fingerprint(project) ||
      Date.now() - Date.parse(plan.created) > 10 * 60 * 1000
    )
      throw Error("项目、参数或连接已变化，请重新预览");
    if (plan.errors.length) throw Error("请先修正预览中的错误");
    plan.used = true;
    const job: GenerationJob = {
      id: crypto.randomUUID(),
      name: plan.name,
      promptId: null,
      status: "submitting",
      created: new Date().toISOString(),
      message: "",
      imageCount: 0,
      comfyUrl: plan.url,
    };
    let graph = plan.graph;
    if (plan.referenceUpload) {
      try {
        const reference = plan.referenceUpload;
        const loaded = this.registry.entries.get(reference.assetId)?.asset;
        if (!loaded || loaded.hash !== reference.hash)
          throw Error("项目的原图已变化");
        let image = sharp(await this.registry.original(reference.assetId), {
          limitInputPixels: MAX_INPUT_PIXELS,
        }).autoOrient();
        if (reference.crop) {
          const [x, y, w, h] = reference.crop;
          const left = Math.min(loaded.width - 1, Math.floor(x * loaded.width));
          const top = Math.min(
            loaded.height - 1,
            Math.floor(y * loaded.height),
          );
          image = image.extract({
            left,
            top,
            width: Math.max(
              1,
              Math.min(loaded.width - left, Math.round(w * loaded.width)),
            ),
            height: Math.max(
              1,
              Math.min(loaded.height - top, Math.round(h * loaded.height)),
            ),
          });
        }
        const png = await image
          .resize(2048, 2048, { fit: "inside", withoutEnlargement: true })
          .png()
          .toBuffer();
        if (png.length > 20 * 1024 * 1024) throw Error("原图超过 20 MB");
        const form = new FormData();
        form.set(
          "image",
          new Blob([new Uint8Array(png)], { type: "image/png" }),
          "tk-canvas-" + job.id + ".png",
        );
        form.set("type", "input");
        const uploaded = await requestJson(
          this.fetcher,
          plan.url + "/upload/image",
          { method: "POST", body: form },
          45000,
        );
        if (
          typeof uploaded.name !== "string" ||
          !/^tk-canvas-[\da-f-]+\.png$/.test(uploaded.name) ||
          uploaded.subfolder ||
          uploaded.type !== "input"
        )
          throw Error("宿主未返回预期的原图文件名");
        graph = structuredClone(plan.graph);
        graph[reference.nodeId].inputs.image = uploaded.name;
      } catch (error) {
        throw Error("原图准备失败，未提交生图：" + String(error));
      }
    }
    await this.writeJob(job, graph);
    try {
      const response = await requestJson(
        this.fetcher,
        plan.url + "/prompt",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: graph,
            client_id: "tk-canvas-" + job.id,
            ...(plan.outputTargets?.length
              ? { partial_execution_targets: plan.outputTargets }
              : {}),
            extra_data: {
              ...(plan.workflowId===stageWorkflowId && preview!==undefined ? {preview_method:preview?"latent2rgb":"none"}:{}),
              tk_canvas: { projectId: project.id, previewId: plan.id },
              ...(plan.frontend
                ? { extra_pnginfo: { workflow: plan.frontend } }
                : {}),
            },
          }),
        },
        45000,
      );
      if (typeof response.prompt_id !== "string")
        throw Error("ComfyUI 未返回 prompt_id");
      job.promptId = response.prompt_id;
      job.status = "queued";
    } catch (e) {
      job.status = "unknown";
      job.message =
        "提交响应未确认；请先核对 ComfyUI 队列，避免重复提交。" + String(e);
    }
    await this.writeJob(job);
    return job;
  }
  private async record(id: string) {
    if (!/^[\da-f-]{36}$/.test(id)) throw Error("无效任务标识");
    return JSON.parse(
      await fs.readFile(path.join(this.folder, "jobs", id + ".json"), "utf8"),
    ) as { job: GenerationJob; graph: unknown };
  }
  async jobs() {
    const folder = path.join(this.folder, "jobs");
    await fs.mkdir(folder, { recursive: true });
    const files = (await fs.readdir(folder)).filter((f) =>
      /^[\da-f-]{36}\.json$/.test(f),
    );
    const records = await Promise.all(
      files.map((f) => this.record(f.slice(0, -5))),
    );
    return records
      .map((v) => v.job)
      .sort((a, b) => b.created.localeCompare(a.created));
  }
  async status(id: string) {
    const { job } = await this.record(id);
    if (!job.promptId || job.status === "canceled") return job;
    const data = await requestJson(
      this.fetcher,
      job.comfyUrl + "/history/" + encodeURIComponent(job.promptId),
    );
    const record = data[job.promptId];
    if (record) {
      const images = Object.values(record.outputs || {}).flatMap(
        (v: any) => v.images || [],
      );
      job.imageCount = images.length;
      job.status =
        record.status?.status_str === "error" ? "failed" : "completed";
      if (job.status === "failed")
        job.message = JSON.stringify(record.status?.messages || []).slice(
          0,
          3000,
        );
    } else {
      const queue = await requestJson(this.fetcher, job.comfyUrl + "/queue");
      job.status = (queue.queue_running || []).some(
        (v: any) => v[1] === job.promptId,
      )
        ? "running"
        : (queue.queue_pending || []).some((v: any) => v[1] === job.promptId)
          ? "queued"
          : "unknown";
    }
    await this.writeJob(job);
    return job;
  }
  async cancel(id: string) {
    const job = await this.status(id);
    if (!job.promptId) return job;
    if (job.status === "queued")
      await requestJson(this.fetcher, job.comfyUrl + "/queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delete: [job.promptId] }),
      });
    else if (job.status === "running") {
      const stats = await requestJson(
          this.fetcher,
          job.comfyUrl + "/system_stats",
        ),
        v = String(stats.system?.comfyui_version || "")
          .split(".")
          .map(Number);
      if (!(v[0] > 0 || v[1] >= 42))
        throw Error("此宿主未验证定向中断，请在 ComfyUI 中停止任务");
      await requestJson(this.fetcher, job.comfyUrl + "/interrupt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt_id: job.promptId }),
      });
    } else return job;
    job.status = "canceled";
    await this.writeJob(job);
    return job;
  }
  async collect(id: string) {
    const job = await this.status(id);
    if (job.status !== "completed" || !job.promptId)
      throw Error("任务尚未完成");
    const data = await requestJson(
      this.fetcher,
      job.comfyUrl + "/history/" + encodeURIComponent(job.promptId),
    );
    const images: any[] = Object.values(
        data[job.promptId].outputs || {},
      ).flatMap((v: any) => v.images || []),
      assets = [],
      errors: string[] = [];
    for (const [index, image] of images.entries()) {
      try {
        const filename = String(image.filename || ""),
          subfolder = String(image.subfolder || "");
        if (
          !filename ||
          /[\\/]/.test(filename) ||
          subfolder.split(/[\\/]/).includes("..")
        )
          throw Error("输出图片路径不合法");
        const query = new URLSearchParams({
          filename,
          subfolder,
          type: image.type === "temp" ? "temp" : "output",
        });
        const buffer = await responseBytes(
          await this.fetcher(job.comfyUrl + "/view?" + query, {
            redirect: "error",
            signal: AbortSignal.timeout(45000),
          }),
          64 * 1024 * 1024,
        );
        const meta = await sharp(buffer, {
          limitInputPixels: MAX_INPUT_PIXELS,
        }).metadata();
        if (!meta.width || !meta.height) throw Error("输出不是有效图片");
        const folder = path.join(this.root, "library", "generated");
        await fs.mkdir(folder, { recursive: true });
        const file = path.join(
          folder,
          `${job.id}-${index}.${meta.format === "jpeg" ? "jpg" : meta.format === "webp" ? "webp" : "png"}`,
        );
        try {
          await fs.writeFile(file, buffer, { flag: "wx" });
        } catch (e: any) {
          if (e.code !== "EEXIST") throw e;
        }
        const asset = await this.registry.register(file);
        asset.managed = true;
        assets.push(asset);
      } catch (e) {
        errors.push(String(e));
      }
    }
    return { assets, errors };
  }
}
