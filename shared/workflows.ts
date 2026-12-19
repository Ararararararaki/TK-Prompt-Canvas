import {stageWorkflowId,stageGraph} from "./stage-generation";
import { z } from "zod";
import type { Project } from "./model";
import type { LoraResource } from "./loras";
import { stackSyntax } from "./loras";
import { compileScene } from "./moss/adapter";
import {
  enabledGraphInputs,
  graphNodeText,
  graphOutputSize,
  isGenerationNode,
  isGraphImage,
} from "./prompt-graph";

const key = z
  .string()
  .regex(/^[\w.:\/-]{1,120}$/)
  .refine((s) => !["__proto__", "constructor", "prototype"].includes(s));
export const graphSchema = z
  .record(
    key,
    z.looseObject({
      class_type: z.string().min(1).max(200),
      inputs: z.record(key, z.unknown()),
      _meta: z.looseObject({ title: z.string() }).optional(),
    }),
  )
  .refine(
    (v) => Object.keys(v).length > 0 && Object.keys(v).length <= 2000,
    "工作流必须包含 1–2000 个 API 节点",
  );
export type WorkflowGraph = z.infer<typeof graphSchema>;
export type Binding = { nodeId: string; input: string };
export type WorkflowField = {
  key: string;
  nodeId: string;
  input: string;
  title: string;
  type: string;
  value: unknown;
  options?: string[];
};
export type WorkflowHistory = {
  promptId: string;
  filename?: string;
  timestamp?: number;
  frontend?: Record<string, unknown>;
  outputs?: string[];
};
export type WorkflowListEntry = {
  id: string;
  name: string;
  created: string;
  historical?: boolean;
};
export type RecentWorkflow = {
  id: string;
  name: string;
  image?: string;
};
export type Workflow = {
  id: string;
  name: string;
  graph: WorkflowGraph;
  fields: WorkflowField[];
  defaults: Record<string, Binding>;
  created: string;
  history?: WorkflowHistory;
};
export type GenerationPreview = {
  id: string;
  revision: string;
  workflowId: string;
  name: string;
  graph: WorkflowGraph;
  errors: string[];
  warnings: string[];
  changes: { nodeId: string; input: string; before: unknown; after: unknown }[];
  loras: {
    path: string;
    weight: number;
    clipWeight: number;
    baseModel: string;
  }[];
  created: string;
  historyMode?: "original" | "canvas-positive";
  reference?: { name: string; nodeId: string };
};
export type SamplingFrame = {node?:string; step?:number;total?:number;image?:string;offline?:boolean};
export type GenerationJob = {
  id: string;
  name: string;
  promptId: string | null;
  status:
    | "submitting"
    | "queued"
    | "running"
    | "completed"
    | "failed"
    | "canceled"
    | "unknown";
  created: string;
  message: string;
  imageCount: number;
  comfyUrl: string;
};

export function workflowFields(
  graph: WorkflowGraph,
  info: Record<string, any>,
) {
  const fields: WorkflowField[] = [];
  for (const [nodeId, node] of Object.entries(graph)) {
    const schema = info[node.class_type]?.input || {},
      defs = { ...schema.required, ...schema.optional };
    for (const [input, value] of Object.entries(node.inputs)) {
      const definition = defs[input],
        kind = Array.isArray(definition?.[0])
          ? "COMBO"
          : String(definition?.[0] || typeof value).toUpperCase();
      if (!["STRING", "INT", "FLOAT", "BOOLEAN", "COMBO"].includes(kind))
        continue;
      fields.push({
        key: nodeId + ":" + input,
        nodeId,
        input,
        title: node._meta?.title || node.class_type,
        type: kind,
        value,
        ...(kind === "COMBO"
          ? {
              options: Array.isArray(definition[0])
                ? definition[0]
                : definition[1]?.options,
            }
          : {}),
      });
    }
  }
  return fields;
}
export function suggestBindings(
  fields: WorkflowField[],
): Record<string, Binding> {
  const out: Record<string, Binding> = {};
  const set = (name: string, f: WorkflowField | undefined) => {
    if (f) out[name] = { nodeId: f.nodeId, input: f.input };
  };
  const text = fields.filter(
    (f) => ["text", "prompt"].includes(f.input) && /encode/i.test(f.title),
  );
  set(
    "positive",
    fields.find(
      (f) =>
        f.input === "value" &&
        f.type === "STRING" &&
        /TK 正向提示词/.test(f.title),
    ) ?? text.find((f) => !/negative|负面/i.test(f.title)),
  );
  set(
    "negative",
    text.find((f) => /negative|负面/i.test(f.title)),
  );
  for (const name of ["seed", "width", "height", "loras", "steps", "cfg"]) {
    const names =
      name === "seed"
        ? ["seed", "noise_seed"]
        : name === "loras"
          ? ["lora_syntax"]
          : [name];
    set(
      name,
      fields.find((f) => names.includes(f.input)),
    );
  }
  if (
    fields.some(
      (field) =>
        field.input === "lora_syntax" && field.title === "保留工作流 LoRA",
    )
  )
    out.loras = { nodeId: "", input: "" };
  return out;
}
export function prepareWorkflow(
  project: Project,
  workflow: Workflow,
  resources: LoraResource[],
  info: Record<string, any>,
): Pick<
  GenerationPreview,
  "graph" | "errors" | "warnings" | "changes" | "loras" | "historyMode"
> {
  if (workflow.history) return prepareHistoryWorkflow(project, workflow, info);
  const params=project.generation.parameters;
 const stage=workflow.id===stageWorkflowId;
 const graph = stage?stageGraph(params.stageSecond===true,params.stageUpscale===true,params.stageSkip===true):structuredClone(workflow.graph),
    errors: string[] = [],
    warnings: string[] = [],
    changes: GenerationPreview["changes"] = [];
  const bindings = { ...workflow.defaults, ...project.generation.bindings },
    stack = project.generation.loraStack.filter(
      (v) => v.enabled && (v.weight !== 0 || v.clipWeight !== 0),
    );
  const usesProjectLoras =
    !!bindings.loras?.nodeId &&
    (stack.length > 0 || !!project.generation.bindings.loras);
  const loras = (usesProjectLoras ? stack : []).map((v) => {
    const r = resources.find((r) => r.path === v.path);
    if (!r) errors.push("LoRA 文件不在资源库：" + v.path);
    return {
      path: v.path,
      weight: v.weight,
      clipWeight: v.clipWeight,
      baseModel: r?.baseModel || "unknown",
    };
  });
  const graphOutputId = project.generation.graphOutputId,
    layout = !graphOutputId && project.generation.positiveMode === "moss";
  let positive = "",
    width = project.canvas.width,
    height = project.canvas.height;
  if(stage){positive=String(params.stageText??"");width=Number(params["130:width"]);height=Number(params["130:height"])}else if (graphOutputId) {
    const output = project.promptGraph.nodes.find(
      (node) => node.id === graphOutputId && node.kind !== "reference",
    );
    if (output && output.kind !== "reference") {
      positive = graphNodeText(project, output.id);
      ({ width, height } = graphOutputSize(project, output));
      if (!positive)
        errors.push("所选输出卡还没有最新提示词，请在画布运行该卡片");
    } else errors.push("所选输出卡已删除，请重新选择正向内容");
  } else if (layout) {
    const compiled = compileScene(project, { clip: true });
    positive = compiled.prompt || "";
    errors.push(
      ...compiled.issues
        .filter((i) => i.level === "error")
        .map((i) => i.message),
    );
    warnings.push(
      ...compiled.issues
        .filter((i) => i.level === "warning")
        .map((i) => i.message),
    );
  } else {
    positive =
      [
        ...new Set(
          compileScene(project, { clip: true })
            .draft.items.map((item) => item.caption)
            .filter(Boolean),
        ),
      ].join("\n") || project.prompt;
  }
  const triggerWords =
    project.generation.includeTriggers && usesProjectLoras && !(stage && params.stageNativeTriggers)
      ? [
          ...new Set(
            stack.flatMap(
              (v) =>
                resources.find((r) => r.path === v.path)?.trainedWords || [],
            ),
          ),
        ].join(", ")
      : "";
  if (triggerWords) {
    if (layout) {
      try {
        const json = JSON.parse(positive);
        json.summary.caption += "\n" + triggerWords;
        positive = JSON.stringify(json);
      } catch {}
    } else positive += "\n" + triggerWords;
  }
  if (!positive.trim() && !graphOutputId) errors.push("正向提示词为空");
  const set = (name: string, value: unknown, required = false) => {
    const binding = bindings[name];
    if (!binding || !binding.nodeId) {
      if (required) errors.push("尚未绑定工作流输入：" + name);
      return;
    }
    const node = graph[binding.nodeId];
    if (!node || !Object.hasOwn(node.inputs, binding.input)) {
      errors.push("输入绑定已失效：" + name);
      return;
    }
    changes.push({
      nodeId: binding.nodeId,
      input: binding.input,
      before: node.inputs[binding.input],
      after: value,
    });
    node.inputs[binding.input] = value;
  };
  set("positive", positive, true);
  set("negative", project.generation.negativePrompt);
  set("seed", project.generation.seed);
  set("width", width, !!graphOutputId);
  set("height", height, !!graphOutputId);
  if (stack.length && !bindings.loras)
    errors.push(
      "此工作流尚未绑定 TK 批量 LoRA 加载器。请选用包含该节点的 API 工作流，或清空 LoRA 堆。",
    );
  if (usesProjectLoras) set("loras", stackSyntax(project.generation.loraStack));
  else if (
    workflow.fields.some(
      (field) =>
        field.input === "lora_syntax" &&
        typeof field.value === "string" &&
        field.value.trim(),
    )
  )
    warnings.push(
      "LoRA 沿用 API 工作流内的配置。可在完整 API JSON 中查看实际权重。",
    );
  for (const [name, value] of Object.entries(
    project.generation.parameters || {},
  )) {
    if(stage&&["stageText","stageSecond","stageUpscale","stageSkip","stageNativeTriggers"].includes(name))continue;
    if (graphOutputId && ["positive", "width", "height"].includes(name))
      continue;
    set(name, value);
  }
  if(stage && params.stageNativeTriggers === true && project.generation.includeTriggers && stack.length){
    graph["105"].inputs.output_trigger_words=true;
    graph["158"]={class_type:"StringConcatenate",inputs:{string_a:["105",2],string_b:positive,delimiter:", "}};
    graph["8"].inputs.text=["158",0];
  }
  const modelText = Object.values(graph)
    .filter((n) => /load/i.test(n.class_type) && !/lora/i.test(n.class_type))
    .map((n) =>
      Object.values(n.inputs)
        .filter((v) => typeof v === "string")
        .join(" "),
    )
    .join(" ")
    .toLowerCase();
  const family = modelText.includes("moss")
    ? "moss"
    : modelText.includes("anima")
      ? "anima"
      : null;
  const unmarked:string[]=[];
  for (const lora of loras) {
    const lower = lora.baseModel.toLowerCase(),
      loraFamily = lower.includes("moss")
        ? "moss"
        : lower.includes("anima")
          ? "anima"
          : null;
    if (family && loraFamily && family !== loraFamily)
      errors.push(
        `底模不匹配：${lora.path} (${lora.baseModel}) 与 ${family} 工作流。`,
      );
    else if (!loraFamily || !family)
      unmarked.push(lora.path);
  }
  if (unmarked.length)
    warnings.push(`${unmarked.length} 个 LoRA 未识别底模，可直接生图。`);
  validateGraph(graph, info, errors);
  return {
    graph,
    errors: [...new Set(errors)],
    warnings: [...new Set(warnings)],
    changes,
    loras,
  };
}

function workflowAncestors(graph: WorkflowGraph, outputs?: string[]) {
  const reached = new Set<string>();
  function visit(id: string) {
    if (reached.has(id) || !graph[id]) return;
    reached.add(id);
    for (const value of Object.values(graph[id].inputs))
      if (
        Array.isArray(value) &&
        value.length === 2 &&
        typeof value[0] === "string" &&
        Number.isInteger(value[1])
      )
        visit(value[0]);
  }
  for (const id of outputs?.length ? outputs : Object.keys(graph)) visit(id);
  return reached;
}

function positiveEncoder(
  graph: WorkflowGraph,
  active: Set<string>,
): string | undefined {
  const samplerInputs = [...active]
    .map((id) => graph[id])
    .filter(
      (node) =>
        /sampler|upscale/i.test(node.class_type) &&
        node.inputs.positive !== undefined,
    )
    .map((node) => node.inputs.positive);
  const encoders = samplerInputs.map((link) => {
    if (!Array.isArray(link) || typeof link[0] !== "string" || link[1] !== 0)
      return;
    const node = graph[link[0]];
    if (
      node?.class_type === "CLIPTextEncode" &&
      Object.hasOwn(node.inputs, "text")
    )
      return link[0];
  });
  const first = encoders[0];
  const sharedWithNegative = [...active].some((id) => {
    const negative = graph[id].inputs.negative;
    return Array.isArray(negative) && negative[0] === first;
  });
  if (first && !sharedWithNegative && encoders.every((id) => id === first))
    return first;
}

function prepareHistoryWorkflow(
  project: Project,
  workflow: Workflow,
  info: Record<string, any>,
) {
  const graph = structuredClone(workflow.graph);
  const errors: string[] = [];
  const changes: GenerationPreview["changes"] = [];
  const outputId = project.generation.graphOutputId;
  const output = project.promptGraph.nodes.find((node) => node.id === outputId);
  const active = workflowAncestors(graph, workflow.history?.outputs);
  const useCanvas =
    !!outputId &&
    (!isGenerationNode(output) ||
      !!output.manual?.trim() ||
      enabledGraphInputs(project.promptGraph, outputId).some(
        (id) =>
          !isGraphImage(
            project.promptGraph.nodes.find((node) => node.id === id),
          ),
      ));
  if (useCanvas) {
    const positive = graphNodeText(project, outputId);
    const encoder = positiveEncoder(graph, active);
    if (!positive.trim())
      errors.push("所选输出卡还没有最新提示词，请在画布运行该卡片");
    if (!encoder)
      errors.push("此历史工作流的正向入口无法唯一确认，可使用原始提示词复跑。");
    if (encoder && positive.trim()) {
      const inputs = graph[encoder].inputs;
      changes.push({
        nodeId: encoder,
        input: "text",
        before: inputs.text,
        after: positive,
      });
      inputs.text = positive;
    }
  }

  const weights = /<lora:([^:>]+):(-?\d+(?:\.\d+)?)(?::(-?\d+(?:\.\d+)?))?>/gu;
  const loras: GenerationPreview["loras"] = [];
  for (const id of active) {
    const node = graph[id];
    if (typeof node.inputs.lora_syntax === "string") {
      for (const [
        ,
        path,
        model,
        clip = model,
      ] of node.inputs.lora_syntax.matchAll(weights)) {
        if (Number(model) || Number(clip))
          loras.push({
            path,
            weight: Number(model),
            clipWeight: Number(clip),
            baseModel: "原工作流",
          });
      }
    }
    if (
      /^LoraLoader/.test(node.class_type) &&
      typeof node.inputs.lora_name === "string"
    ) {
      const weight = Number(node.inputs.strength_model ?? 0);
      const clipWeight = Number(node.inputs.strength_clip ?? 0);
      if (weight || clipWeight)
        loras.push({
          path: node.inputs.lora_name,
          weight,
          clipWeight,
          baseModel: "原工作流",
        });
    }
  }
  validateGraph(graph, info, errors, active);
  return {
    graph,
    errors: [...new Set(errors)],
    warnings: [],
    changes,
    loras,
    historyMode: useCanvas
      ? ("canvas-positive" as const)
      : ("original" as const),
  };
}

function validateGraph(
  graph: WorkflowGraph,
  info: Record<string, any>,
  errors: string[],
  active = new Set(Object.keys(graph)),
) {
  const visited = new Set<string>(),
    visiting = new Set<string>();
  const visit = (id: string) => {
    if (visiting.has(id)) {
      errors.push(`工作流连接存在环：${id}`);
      return;
    }
    if (visited.has(id) || !graph[id]) return;
    visiting.add(id);
    for (const value of Object.values(graph[id].inputs))
      if (
        Array.isArray(value) &&
        value.length === 2 &&
        typeof value[0] === "string" &&
        Number.isInteger(value[1])
      )
        visit(value[0]);
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of active) visit(id);
  for (const id of active) {
    const node = graph[id];
    const schema = info[node.class_type];
    if (!schema) {
      errors.push(`宿主缺少节点 ${node.class_type} (${id})`);
      continue;
    }
    const defs = { ...schema.input?.required, ...schema.input?.optional };
    for (const input of Object.keys(schema.input?.required || {}))
      if (!Object.hasOwn(node.inputs, input))
        errors.push(`${id}.${input}：缺少必需输入`);
    for (const [input, value] of Object.entries(node.inputs)) {
      if (
        Array.isArray(value) &&
        value.length === 2 &&
        typeof value[0] === "string" &&
        Number.isInteger(value[1])
      ) {
        const target = graph[value[0]];
        if (!target) errors.push(`${id}.${input}：连接的节点不存在`);
        else if (
          value[1] < 0 ||
          value[1] >= (info[target.class_type]?.output?.length ?? Infinity)
        )
          errors.push(`${id}.${input}：输出端口不存在`);
        continue;
      }
      const definition = defs[input];
      if (!definition) continue;
      const kind = definition[0],
        options = Array.isArray(kind)
          ? kind
          : kind === "COMBO"
            ? definition[1]?.options
            : null;
      if (options && !options.includes(value))
        errors.push(
          `${id}.${input}：宿主中没有选项 ${String(value).slice(0, 150)}`,
        );
      if (kind === "INT" && !Number.isSafeInteger(value))
        errors.push(`${id}.${input}：需要安全范围内的整数`);
      if (
        kind === "FLOAT" &&
        (typeof value !== "number" || !Number.isFinite(value))
      )
        errors.push(`${id}.${input}：需要有限数值`);
      if (kind === "STRING" && typeof value !== "string")
        errors.push(`${id}.${input}：需要文本`);
      if (kind === "BOOLEAN" && typeof value !== "boolean")
        errors.push(`${id}.${input}：需要开关值`);
      if (typeof value === "number") {
        const opts = definition[1] || {};
        if (
          (typeof opts.min === "number" && value < opts.min) ||
          (typeof opts.max === "number" && value > opts.max)
        )
          errors.push(`${id}.${input}：数值超出宿主允许范围`);
      }
    }
  }
}
