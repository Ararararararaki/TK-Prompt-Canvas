import { z } from "zod";
import {
  aiPresetSchema,
  auxiliarySkillSchema,
  type AiSkillSnapshot,
} from "./ai-presets";
import { guidancePresetSchema, type GuidancePreset } from "./guidance";
import { graphSkillPresetSchema } from "./graph-prompt-options";
import {
  graphCharacterGroupsSchema,
  graphInstructionPresetsSchema,
  graphNodePresetsSchema,
  pinnedCharactersSchema,
} from "./graph-presets";
import type { ResearchEvent } from "./characters";
import {
  characterReferenceSchema,
  type CharacterReference,
  type PromptRegion,
  type Wd14Evidence,
} from "./model";
export const interrogationPipelineSchema = z.enum([
  "wd14-tags",
  "wd14-supplement",
  "wd14-natural",
  "wd14-layout",
]);
export type InterrogationPipeline = z.infer<typeof interrogationPipelineSchema>;
export const INTERROGATION_PIPELINES = [
  { id: "wd14-tags", name: "仅 WD14 标签" },
  { id: "wd14-supplement", name: "WD14 + 补充描述" },
  { id: "wd14-natural", name: "WD14 → 自然语言" },
  { id: "wd14-layout", name: "WD14 → MOSS 区域描述" },
] as const;
const apiSessionHeader = z.enum([
  "auto",
  "none",
  "x-opencode-session",
  "x-session-id",
]);
export const aiStartOptionsSchema = z.object({
  /** Ephemeral real canvas context for creation; omitted from persisted jobs. */
  contextImage: z
    .string()
    .max(4000000)
    .regex(/^data:image\/png;base64,[a-zA-Z0-9+/=]+$/)
    .optional(),
  pipeline: interrogationPipelineSchema.optional(),
  discoverRegions: z.boolean().default(false),
  replacements: z.record(z.string(), characterReferenceSchema).default({}),
  characterQueries: z
    .record(z.string(), z.string().trim().min(1).max(160))
    .optional(),
  connection: z
    .object({
      source: z.enum(["dsh", "manual"]),
      transport: z.enum(["api", "bridge"]),
      provider: z.string().max(200),
      model: z.string().max(500),
      url: z.string().max(2000),
      bridgeUrl: z.string().max(2000),
      sessionHeader: apiSessionHeader.optional(),
      outputLimit: z.number().int().min(1024).max(65536).optional(),
      retryEmptyLength: z.boolean().optional(),
      reasoningEffort: z
        .enum(["low", "medium", "high", "off", "max", "xhigh", "default"])
        .optional(),
    })
    .optional(),
});
export type AiStartOptions = z.infer<typeof aiStartOptionsSchema>;
export const DEFAULT_AI_INSTRUCTION =
  "描述外观、服装、动作和光影；区分已确认身份与不确定信息。";
export const AI_LIMITS = {
  wdSources: 500,
  visionSources: 200,
  visionNodes: 2000,
  nodesPerSource: 64,
} as const;
export const aiConfigSchema = z.object({
  modelDirs: z.array(z.string().max(32768)).max(20).default([]),
  wdModel: z.string().max(32768).default(""),
  wdDevice: z.enum(["auto", "cuda", "cpu"]).default("auto"),
  wdReuseScores: z.boolean().default(true),
  wdIdleSeconds: z.union([z.literal(30),z.literal(120),z.literal(600)]).default(120),
  threshold: z.number().min(0).max(1).default(0.35),
  characterThreshold: z.number().min(0).max(1).default(0.85),
  source: z.enum(["dsh", "manual"]).default("dsh"),
  /** API credentials can be read from a static profile with no running host. */
  transport: z.enum(["api", "bridge"]).default("api"),
  bridgeUrl: z.string().max(2000).default("http://127.0.0.1:3080"),
  sessionHeader: apiSessionHeader.default("auto"),
  provider: z.string().max(200).default(""),
  model: z.string().max(500).default(""),
  reasoningEffort: z
    .enum(["low", "medium", "high", "off", "max", "xhigh", "default"])
    .default("low"),
  url: z.string().max(2000).default(""),
  wdConcurrency: z.number().int().min(1).max(4).default(2),
  outputLimit: z.number().int().min(1024).max(65536).default(16384),
  retryEmptyLength: z.boolean().default(false),
  llmConcurrency: z.number().int().min(1).max(8).default(2),
  instruction: z.string().max(10000).default(DEFAULT_AI_INSTRUCTION),
  agentInstruction: z.string().max(10000).default(""),
  extra: z.string().max(10000).default(""),
  preset: aiPresetSchema.default("faithful"),
  pipeline: interrogationPipelineSchema.optional(),
  auxiliarySkills: z
    .array(auxiliarySkillSchema)
    .max(4)
    .default(["count-occlusion", "fragment-scope"]),
  guidancePresets: z.array(guidancePresetSchema).max(100).default([]),
  graphSkills: z.array(graphSkillPresetSchema).max(40).default([]),
  graphSkillDirs: z.array(z.string().max(32768)).max(20).default([]),
  graphInstructionPresets: graphInstructionPresetsSchema.default([]),
  graphNodePresets: graphNodePresetsSchema.default([]),
  graphCharacterGroups: graphCharacterGroupsSchema.default([]),
  pinnedCharacters: pinnedCharactersSchema.default([]),
});
export type AiConfig = z.infer<typeof aiConfigSchema>;
export const aiPresetCollectionSchema = z.enum([
  "graphInstructionPresets",
  "graphNodePresets",
  "graphCharacterGroups",
  "pinnedCharacters",
]);
export type AiPresetCollection = z.infer<typeof aiPresetCollectionSchema>;
export type AiModel = {
  id: string;
  name: string;
  bytes: number;
  labels: string;
};
export type AiBridge = {
  url: string;
  ok: boolean;
  version?: string;
  error?: string;
  tokenRequired?: boolean;
  agentReady?: boolean;
  providers: { id: string; name: string }[];
};
export type AiConnectionTest = {
  provider: string;
  models: string[];
  capabilities?: { id: string; vision: boolean }[];
};
export type AiCatalog = {
  default: { provider?: string; model?: string };
  providers: {
    id: string;
    url: string;
    live?: boolean;
    models: { id: string; name: string; reasoning?: string[] }[];
  }[];
};
export type AiItem = {
  id: string;
  assetId: string | null;
  nodeId?: string;
  hash: string | null;
  description: string;
  previous: string;
  label?: "object" | "character" | "text";
  uncertainty?: string;
  /** 模型输出被自动修正或忽略的部分；有内容不代表失败，只是让人知道发生了什么。 */
  warnings?: string[];
  /** 可见文字（逐字），应用时写入节点 text。 */
  text?: string;
  tags?: string[];
  scores?: Record<string, number>;
  provider?: string;
  elapsed?: number;
  regionProposal?: PromptRegion;
  replacement?: CharacterReference;
  stage?: "wd14" | "llm";
  wd14?: Wd14Evidence;
  targetCrop?: PromptRegion["crop"];
  rejectedTags?: { tag: string; reason: string }[];
  /** 中文整句已从 description 移入 text（不是失败，是自动纠正）。 */
  repaired?: boolean;
};
export type AiJob = {
  research?: ResearchEvent[];
  id: string;
  projectId: string;
  revision: string;
  kind: "wd14" | "vision" | "create";
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  total: number;
  done: number;
  created: string;
  task: string;
  extra?: string;
  skill?: AiSkillSnapshot;
  options?: AiStartOptions;
  concurrency?: { wd14: number; llm: number };
  failures?: { assetId: string | null; nodeId?: string; error: string }[];
  /** 自动修正或忽略的内容（不是失败）：例如中文移入 text、截断后保留、缺少细分框。 */
  warnings?: string[];
  /** 每个来源的整图概括，对齐 MOSS Layout draft 的 summary。 */
  summaries?: {
    assetId: string;
    caption?: string;
    meta?: string[];
    palette?: string[];
  }[];
  items: AiItem[];
  initial?: AiItem[];
  error?: string;
  model?: string;
  stage?: string;
  requests?: {
    assetId: string | null;
    nodeIds: string[];
    wd14Tags: string[];
    wd14Cached: boolean;
    visionCalls: number;
    researchCalls?: number;
    stage?: "wd14" | "vision" | "completed" | "failed" | "cancelled";
    started?: string;
    visionStarted?: string;
    retry?: number;
    /** 语言门拒绝（中文 caption）后要求英文重写一次 */
    repair?: number;
    finished?: string;
    error?: string;
  }[];
};
export const visionResponseSchema = z.object({
  /** 来源级概括：对齐 MOSS Layout draft 的 summary（本画布只用于展示与后续编排）。 */
  summary: z
    .object({
      caption: z.string().max(4000).optional(),
      meta: z.array(z.string().max(60)).max(12).optional(),
      palette: z.array(z.string().max(40)).max(24).optional(),
    })
    .optional(),
  items: z
    .array(
      z.object({
        nodeId: z.string(),
        description: z.string().max(20000),
        label: z.enum(["object", "character", "text"]).optional(),
        /** danbooru 标签：优先沿用 WD14 候选写法，英文 snake_case。 */
        tags: z.array(z.string().max(120)).max(200).optional(),
        rejectedTags: z
          .array(
            z.object({
              tag: z.string().max(200),
              reason: z.string().min(1).max(500),
            }),
          )
          .max(200)
          .optional(),
        /** 可见文字，逐字照抄（MOSS Layout 的 text 字段语义）。 */
        text: z.string().max(4000).optional(),
        uncertainty: z.string().max(4000).optional(),
        regions: z
          .array(
            z.object({
              name: z.string().trim().min(1).max(200),
              /** Relative to this node's visible sourceCrop, x1/y1/x2/y2 in [0,1]. */
              bbox: z
                .tuple([
                  z.number().min(0).max(1),
                  z.number().min(0).max(1),
                  z.number().min(0).max(1),
                  z.number().min(0).max(1),
                ])
                .refine(
                  (b) => b[2] > b[0] && b[3] > b[1],
                  "局部 bbox 必须具有面积",
                ),
              description: z.string().max(20000),
              label: z.enum(["object", "character", "text"]),
              tags: z.array(z.string().max(120)).max(200).optional(),
              text: z.string().max(4000).optional(),
              uncertainty: z.string().max(4000).optional(),
            }),
          )
          .max(32)
          .optional(),
      }),
    )
    .max(AI_LIMITS.nodesPerSource),
});
