import { z } from "zod";
import type { Project } from "../model";
import { nodeSchema } from "../model";
import { commandSchema, revision, type Command } from "../scene/commands";
import { opSchema, type Op } from "./ops";
import type { PlanDiff } from "./diff";

/**
 * Agent 能力的唯一契约层。
 *
 * 三件事只在这里定义，HTTP 与 MCP 两个适配器都从这里取：
 * 1. capabilities：Agent 读得懂的自描述（能做什么、坐标怎么算、禁什么、有哪些素材）。
 * 2. execute：请求/响应形状。
 * 3. guard：把编译后的规范命令按策略过一次闸，非法就整批拒绝。
 */

export const agentVersion = "canvas-agent/1";

/** 单批命令上限，与 `executeBatch` 的上限保持一致。 */
export const maxCommands = 100;
/** 请求体上限：包含 ops 的 JSON，2MB 足够，且防止内存放大。 */
export const maxBodyBytes = 2 * 1024 * 1024;

/** 策略由主进程持有；请求只能让它更保守（dryRun），不能放宽。 */
export type AgentPolicy = {
  /** 本会话是否允许直接执行（否则只能提计划）。 */
  direct: boolean;
  allowStageRun?: boolean;
  allowDelete: boolean;
  allowCanvasResize: boolean;
  allowPromptWrite: boolean;
};

export const defaultPolicy: AgentPolicy = {
  direct: false,
  allowStageRun: false,
  allowDelete: true,
  allowCanvasResize: true,
  allowPromptWrite: true,
};

export const executeRequestSchema = z.object({
  /** 必填：Agent 读到场景时的 revision，防止在过期画布上执行。 */
  revision: z.string().min(1).max(200),
  summary: z.string().min(1).max(4000).default("Agent 执行"),
  ops: z.array(opSchema).min(1).max(200),
  /** true 只返回预测差异与命令，不改场景、不写撤销栈。 */
  dryRun: z.boolean().default(false),
  /** 需要视觉反馈时带 true，返回执行后画布的 PNG（base64）。 */
  snapshot: z.boolean().default(false),
});
export type ExecuteRequest = z.infer<typeof executeRequestSchema>;

export type ExecuteResult = {
 problems?:string[];
  ok: true;
  /** true 表示命令已经在画布上生效（可直接撤销）。 */
  applied: boolean;
  /** true 表示只生成了待审计划，等人确认。 */
  pending: boolean;
  /** 执行后的 revision；未执行时是当前 revision。 */
  revision: string;
  commands: number;
  notes: string[];
  auditId: string;
  diff: PlanDiff;
  /** 一句话差异摘要，便于 Agent 与界面直接引用。 */
  changed: string;
  plan?: { id: string; summary: string };
  snapshot?: { png: string; width: number; height: number };
};

/** 审计条目：每次执行/试算都留一条，落盘在数据目录 agent/audit 下。 */
export type AgentAudit = {
  id: string;
  at: string;
  transport: "http" | "mcp" | "ui";
  summary: string;
  dryRun: boolean;
  revisionBefore: string;
  revisionAfter: string;
  ops: (Op | z.infer<typeof import("./stage").stageOp>)[];
  commands: Command[];
  status: "applied" | "preview" | "failed";
  changed: string;
  error?: string;
};

const fail = (message: string) => {
  throw Error(message);
};

/**
 * 命令闸门。只做**结构性**判断，不猜测语义。
 * 永远禁止：import 外部资产、改生成配置、改项目名。
 * 可配置：删除、改画布尺寸、改全局提示词。
 */
export function guardCommands(
  project: Project,
  commands: Command[],
  policy: AgentPolicy,
  approvedAssets = new Set<string>(),
) {
  if (!commands.length) fail("没有可执行的命令");
  if (commands.length > maxCommands)
    fail(`命令数 ${commands.length} 超过上限 ${maxCommands}，请分批`);
  const assetIds = new Set(project.assets.map((a) => a.id));
  for (const c of commands) {
    switch (c.kind) {
      case "asset-folders":
      case "asset-folder-import":
        fail("素材目录仅在本地素材库中整理");
        break;
      case "generation":
        fail("Agent 不能修改生成配置；生图必须由人在界面确认");
        break;
      case "rename":
        fail("Agent 不能修改项目名称");
        break;
      case "delete":
      case "asset-remove":
        if (!policy.allowDelete) fail("当前策略不允许删除对象");
        break;
      case "canvas":
        if (!policy.allowCanvasResize) fail("当前策略不允许修改画布尺寸或背景");
        break;
      case "materials":
      case "prompt-graph":
        if (!policy.allowPromptWrite) fail("当前策略不允许修改舞台");
        if (
          c.kind === "prompt-graph" &&
          !policy.allowDelete &&
          project.promptGraph.edges.some(
            (e) =>
              !c.graph.edges.some((a) => a.from === e.from && a.to === e.to),
          )
        )
          fail("当前策略不允许移除输入");
        break;
      case "prompt":
        if (!policy.allowPromptWrite) fail("当前策略不允许修改全局提示词");
        break;
      case "add": {
        if (c.assets.some((a) => !approvedAssets.has(a.id)))
          fail("Agent 不能导入外部素材；只能使用场景里已有的资产");
        for (const n of c.nodes)
          if (n.sourceAssetId && !assetIds.has(n.sourceAssetId))
            fail(`资产 ${n.sourceAssetId} 不在场景中；Agent 不能访问文件路径`);
        break;
      }
      default:
        break;
    }
  }
}

export type AgentCapabilities = ReturnType<typeof capabilities>;

type CapabilityInput = {
  app: { name: string; version: string };
  project: Project;
  selection: string[];
  url: string | null;
  policy: AgentPolicy;
  workflow?: { comfyUrl: string | null };
};

/** 构造 capabilities 文档。纯数据，可稳定序列化，便于缓存与比对。 */
export function capabilities({
  app,
  project,
  selection,
  url,
  policy,
  workflow,
}: CapabilityInput) {
  const picked = selection.length
    ? project.nodes.filter((n) => selection.includes(n.id))
    : [];
  return {
    version: agentVersion,
    app,
    session: {
      endpoint: url,
      directExecute: policy.direct,
      policy,
    },
    limits: {
      maxCommands,
      maxOps: 200,
      maxBodyBytes,
      /** 单次请求的软超时（毫秒），超时后客户端应重读场景再试。 */
      requestTimeoutMs: 20000,
      canvasMaxPixels: 64 * 1024 * 1024,
    },
    scene: {
      revision: revision(project),
      id: project.id,
      name: project.name,
      canvas: project.canvas,
      nodeCount: project.nodes.length,
      assetCount: project.assets.length,
      selection,
      selected: picked.map((n) => ({
        id: n.id,
        name: n.name,
        kind: n.kind,
        layoutLabel: n.layoutLabel,
      })),
    },
    /** 坐标与几何约定。Agent 最容易在这里出错，所以写成明确句子。 */
    coordinates: {
      space: "canvas-world",
      note: "ops 里的 x/y 都是画布世界坐标（左上角为原点，向右下为正）。对象在组内时由服务端换算成父级局部坐标；rotation/scale/skew 始终是对象本地量。",
      widthHeight:
        "transform/place 里的 width/height 是世界单位的目标尺寸，不是缩放倍数；只给一边时按原始长宽比缩放。",
      origin: { x: 0, y: 0, corner: "top-left" },
    },
    semantics: {
      undo: "一次 execute 调用 = 一个撤销步（走同一 store.batch）",
      revision:
        "execute 必须带上刚读到的 revision；不匹配会整批拒绝，避免在过期画布上盲改",
      forbidden: [
        "导入外部文件或目录",
        "修改生成配置（ComfyUI 工作流/参数）",
        "修改项目名称",
        "新建第二份场景状态",
      ],
      revisionFrozen:
        "revision 在执行前后都会返回，成功后请重新读取 scene 再继续",
    },
    ops: opCatalog(),
    commands: z.toJSONSchema(commandSchema, { io: "input" }),
    nodeTemplate: nodeTemplate(),
    /** MOSS Layout 目标格式的硬约束，来自项目内已固定的官方编译器语义。 */
    layout: {
      target: "MOSS-Image Layout（xyxy 绝对像素，编译后为 yxyx 居中整数）",
      canvasRule: "画布宽高必须是 16 的倍数，否则编译报错",
      participates:
        "只有 visible、participates、opacity>0、非 group、layoutLabel≠reference 且祖先全部满足的对象进入 Layout",
      labels: [
        "object：物件/背景等非人物单位",
        "character：人物单位，同一 entity 的多个碎片会合并为一个区域",
        "text：画面中真实可见的文字，必须填写 text 字段",
        "reference：仅供人参考，不进入编译结果",
      ],
      needs: [
        "每个参与对象要有 caption（属性里的描述，或采用 AI 描述）",
        "全局提示词不能为空",
        "包围盒不能超出画布；超出时报错，除非启用裁剪",
      ],
      warnings: [
        "旋转/斜切不会被表达成变换，只取轴对齐包围盒",
        "透明度与混合模式不进 Layout 字段，需要在描述里表达意图",
      ],
    },
    assets: project.assets.map((a) => ({
      id: a.id,
      name: a.name,
      width: a.width,
      height: a.height,
      hash: a.hash,
      managed: a.managed,
      description: a.metadata?.description ?? "",
      layoutLabel: a.metadata?.layoutLabel ?? "object",
      tags: a.metadata?.tags ?? [],
    })),
    workflow: workflow ?? null,
  };
}

/** 每个 op 的用途说明；schema 由 zod 生成，避免手写漂移。 */
function opCatalog() {
  const schema = z.toJSONSchema(opSchema, { io: "input" });
  const usage: Record<string, string> = {
 recipe:"应用起手配方","create-region":"创建区域，有 ownerNodeId 时使用图片本地像素，否则使用画布像素",transfer:"拼图方案与场景排版互送",
    place:
      "把已有素材放到画布上；x/y 省略时按列自动排布，width/height 省略时用原始尺寸",
    arrange: "把一组对象排成网格/单行/单列，可指定单元格与对齐方式",
    transform: "批量改位置、目标尺寸、旋转、透明度、混合、斜切、可见与锁定",
    crop: "设置归一化裁切（0–1，相对原图）",
    label: "改名称、外观描述、布局类型、提示词锁定",
    entity: "建实体并归入对象；实体用于声明同一人物，需人工确认语义",
    group: "把对象编成一个组",
    ungroup: "解散选中的组",
    reorder: "调整层级：up/down/top/bottom",
    align: "对齐或等距分布",
    delete: "删除对象（仅删实例，不动源图）",
    duplicate: "复制对象并偏移",
    split: "非破坏性切割：归一化切线 + 间隙",
    reassemble: "按 splitId 复原切割",
    canvas: "改画布宽高或背景色",
    prompt: "改全局提示词",
  };
  return Object.entries(usage).map(([name, summary]) => ({
    op: name,
    summary,
  })) as { op: string; summary: string }[];
}

function nodeTemplate() {
  const shape = z.toJSONSchema(nodeSchema, { io: "input" }) as {
    properties?: Record<string, unknown>;
    required?: string[];
  };
  const defaults: Record<string, unknown> = {
    id: "新对象的 uuid（用 place/label 时由服务端生成，不必手写）",
    kind: "image",
    name: "显示名称",
    parentId: null,
    x: 0,
    y: 0,
    width: 400,
    height: 300,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    skewX: 0,
    skewY: 0,
    opacity: 1,
    blend: "source-over",
    visible: true,
    locked: false,
    participates: true,
    sourceAssetId: "素材 id",
    crop: [0, 0, 1, 1],
    fragmentId: null,
    parentFragmentId: null,
    splitId: null,
    createdByOperationId: null,
    entityId: null,
    text: "",
    description: "",
    layoutLabel: "object",
    promptLocked: false,
    color: "#3a3a3a",
  };
  return {
    note: "通常不需要手写完整节点：用 place 放置素材即可。这里给出字段全貌与默认值。",
    required: shape.required ?? [],
    defaults,
    properties: shape.properties ?? {},
  };
}
