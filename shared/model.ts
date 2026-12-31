import { z } from "zod";
export const SCHEMA_VERSION = 8;
import { loraItemSchema } from "./loras";
import { graphPromptOptionsSchema } from "./graph-prompt-options";
import {
  definePromptGraph,
  graphTagFilterSchema,
  emptyPromptGraph,
  graphRoles,
} from "./prompt-graph";

const finite = z.number().finite();
const id = z.string().min(1).max(100);
export const characterReferenceSchema = z.object({
  id: z.string().min(1).max(300),
  localizedName: z.string().max(300).optional(),
  name: z.string().min(1).max(300),
  aliases: z.array(z.string().max(300)).max(80).optional(),
  series: z.string().max(500).default(""),
  trigger: z.string().max(500).default(""),
  features: z.array(z.string().max(200)).max(80).default([]),
  outfit: z.array(z.string().max(200)).max(80).default([]),
  source: z.enum(["local", "animadex", "danbooru", "manual"]),
  sourceUrl: z.string().max(2000).default(""),
  fetchedAt: z.string().max(100).default(""),
  thumb: z.string().max(2000).default(""),
});
export const generationSchema = z.object({
  workflowId: z.string().nullable(),
  loraStack: z.array(loraItemSchema).max(64),
  positiveMode: z.enum(["global", "moss"]),
  graphOutputId: id.nullable().optional(),
  negativePrompt: z.string().max(100000),
  seed: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  includeTriggers: z.boolean(),
  bindings: z.record(
    z.string(),
    z.object({ nodeId: z.string(), input: z.string() }),
  ),
  parameters: z
    .record(z.string(), z.union([z.string(), z.number().finite(), z.boolean()]))
    .default({}),
});
export const emptyGeneration = () => ({
  workflowId: null,
  loraStack: [],
  positiveMode: "global" as const,
  negativePrompt: "",
  seed: 0,
  includeTriggers: false,
  bindings: {},
  parameters: {},
});
export const cropSchema = z
  .tuple([
    finite.min(0).max(1),
    finite.min(0).max(1),
    finite.positive().max(1),
    finite.positive().max(1),
  ])
  .refine(
    ([x, y, w, h]) => x + w <= 1.0000001 && y + h <= 1.0000001,
    "裁切超出源图",
  );
export const promptGraphSchema = definePromptGraph(
  cropSchema,
  characterReferenceSchema,
);
export const wd14EvidenceSchema = z.object({
  tags: z.array(z.string().max(200)).max(1000),
  characters: z.array(z.string().max(200)).max(100).default([]),
  model: z.string().max(32768).default(""),
  crop: cropSchema.optional(),
  edited: z.boolean().optional(),
});
export const imageAnalysisSchema = z.object({
  wd14: wd14EvidenceSchema.optional(),
  guidance: z.string().max(10000).optional(),
  creationCharacter: characterReferenceSchema.optional(),
  resultId: z.string().max(100).optional(),
  provider: z.string().max(200).optional(),
  model: z.string().max(500).optional(),
});
export type Wd14Evidence = z.infer<typeof wd14EvidenceSchema>;
export const assetMetadataSchema = z.object({
  description: z.string().max(10000).default(""),
  tags: z.array(z.string().trim().min(1).max(100)).max(100).default([]),
  category: z.string().max(100).default(""),
  layoutLabel: z
    .enum(["object", "character", "text", "reference"])
    .default("object"),
  crop: cropSchema.optional(),
  preferredSize: finite.min(32).max(2048).optional(),
  provenance: z
    .object({
      library: z.string().max(200),
      source: z.string().max(2000),
      license: z.string().max(200),
      author: z.string().max(200),
    })
    .optional(),
});
export const assetSchema = z.object({
  id,
  name: z.string().max(500),
  path: z.string().max(32768),
  width: finite.positive().max(100000),
  height: finite.positive().max(100000),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  bytes: finite.nonnegative(),
  modified: finite.nonnegative(),
  managed: z.boolean().default(false),
  /** False keeps a node-referenced image working without listing it in Project Assets. */
  inLibrary: z.boolean().optional(),
  libraryFolder: z.string().max(32772).optional(),
  metadata: assetMetadataSchema.optional(),
});
export const isLibraryAsset = (asset: Pick<Asset, "inLibrary">) =>
  asset.inLibrary !== false;
export function referencedAssetIds(project: Project): Set<string> {
  const ids = new Set<string>();
  for (const node of project.nodes)
    if (node.sourceAssetId) ids.add(node.sourceAssetId);
  for (const record of project.splits)
    if (record.parent.sourceAssetId) ids.add(record.parent.sourceAssetId);
  for (const node of project.promptGraph.nodes)
    if (node.kind === "reference" && node.source.kind === "image")
      ids.add(node.source.assetId);
  for(const n of project.promptGraph.nodes) if(n.coverAssetId) ids.add(n.coverAssetId);
  for(const m of project.materials??[]) {
    if(m.assetId) ids.add(m.assetId);
    for(const n of m.recipe?.node.nodes??[]){
      if(n.coverAssetId) ids.add(n.coverAssetId);
      if(n.kind==="reference" && n.source.kind==="image") ids.add(n.source.assetId);
    }
  }
  return ids;
}
export const blendModes = [
  "source-over",
  "multiply",
  "screen",
  "overlay",
  "darken",
  "lighten",
  "soft-light",
  "difference",
] as const;
export const nodeSchema = z.object({
  id,
  kind: z.enum(["image", "fragment", "group", "prompt", "region"]),
  name: z.string().max(500),
  parentId: id.nullable(),
  x: finite.min(-1e7).max(1e7),
  y: finite.min(-1e7).max(1e7),
  width: finite.positive().max(1e6),
  height: finite.positive().max(1e6),
  rotation: finite,
  scaleX: finite.positive().max(1e4),
  scaleY: finite.positive().max(1e4),
  skewX: finite,
  skewY: finite,
  opacity: finite.min(0).max(1),
  blend: z.enum(blendModes),
  visible: z.boolean(),
  locked: z.boolean(),
  participates: z.boolean(),
  /** Source-free creation regions enter output automatically when complete. */
  requireOutput: z.boolean().optional(),
  sourceAssetId: id.nullable(),
  crop: cropSchema,
  fragmentId: id.nullable(),
  parentFragmentId: id.nullable(),
  splitId: id.nullable(),
  createdByOperationId: id.nullable().default(null),
  entityId: id.nullable(),
  text: z.string().max(100000),
  description: z.string().max(20000).default(""),
  layoutLabel: z
    .enum(["object", "character", "text", "reference"])
    .default("object"),
  promptLocked: z.boolean().default(false),
  tags: z.array(z.string().trim().min(1).max(200)).max(200).default([]),
  panel: z.boolean().default(false),
  analysis: imageAnalysisSchema.optional(),
  color: z.string().regex(/^#[a-fA-F0-9]{6}$/),
});
export const regionSchema = z.object({
  id,
  ownerNodeId: id,
  originId: id.nullable().default(null),
  parentRegionId: id.nullable().default(null),
  name: z.string().trim().min(1).max(500),
  /** Normalized original-source x/y/width/height. Never canvas coordinates. */
  crop: cropSchema,
  label: z
    .enum(["object", "character", "text", "reference"])
    .default("character"),
  description: z.string().max(20000).default(""),
  text: z.string().max(4000).default(""),
  tags: z.array(z.string().trim().min(1).max(200)).max(200).default([]),
  entityId: id.nullable().default(null),
  promptLocked: z.boolean().default(false),
  locked: z.boolean().default(false),
  visible: z.boolean().default(true),
  participates: z.boolean().default(true),
  analysis: imageAnalysisSchema.optional(),
});
export const entitySchema = z.object({
  id,
  name: z.string().min(1).max(200),
  description: z.string().max(10000),
  color: z.string().regex(/^#[a-fA-F0-9]{6}$/),
  character: characterReferenceSchema.optional(),
});
export const viewportSchema = z.object({
  x: finite,
  y: finite,
  zoom: finite.min(0.02).max(8),
});
export const materialSchema = z.object({
  id, name:z.string().trim().min(1).max(200), text:z.string().max(20000), assetId:id.optional(),
  imageInput:z.boolean(), categories:z.array(z.string().trim().min(1).max(40)).max(64),
  note:z.string().max(2000), starred:z.boolean(), updated:z.number(),
  recipe:z.object({node:promptGraphSchema,groupId:id,mainInput:z.object({tagFilter:graphTagFilterSchema.optional(),imageTagSource:z.enum(["wd14","imported"]).optional()}).optional()}).optional(),
});
export type Material=z.infer<typeof materialSchema>;
export const materialsSchema=z.array(materialSchema).max(5000);
import { assetFolderSchema } from "./asset-folders";
export const projectSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    id,
    name: z.string().min(1).max(200),
    canvas: z.object({
      width: finite.min(64).max(16384),
      height: finite.min(64).max(16384),
      background: z.string().regex(/^#[a-fA-F0-9]{6}$/),
    }),
    assets: z.array(assetSchema).max(20000),
    assetFolders: z.array(assetFolderSchema).max(100000).optional(),
    folderCheckpoint: z.object({id:z.string().uuid(),assetOffset:z.number().int().min(0).max(20000).optional(),offset:z.number().int().min(0).max(100000)}).optional(),
    nodes: z.array(nodeSchema).max(20000),
    regions: z.array(regionSchema).max(20000).default([]),
    composition: z
      .enum(["single", "multi_panel", "collage"])
      .default("collage"),
    entities: z.array(entitySchema).max(20000),
    splits: z
      .array(
        z.object({
          id,
          parent: nodeSchema,
          childIds: z.array(id),
          parentWorld: z.tuple([
            finite,
            finite,
            finite,
            finite,
            finite,
            finite,
          ]),
        }),
      )
      .max(20000),
    prompt: z.string().max(100000),
    materials: materialsSchema.default([]),
    promptGraph: promptGraphSchema.default(emptyPromptGraph),
    generation: generationSchema.default(emptyGeneration),
    workspace: z.object({
      viewport: viewportSchema,
      editorView: z.enum(["workflow", "layout"]).optional(),
      graphViewport: viewportSchema.optional(),
      graphPromptDefaults: graphPromptOptionsSchema.optional(),
      quickPromptRole: z.enum(graphRoles).optional(),
      quickPromptCharacter: characterReferenceSchema.nullable().optional(),
      left: finite.min(0).max(500),
      right: finite.min(0).max(600),
      layers: finite.min(0).max(400).default(200),
      aiConsumed: z.array(z.string().max(100)).max(50000).default([]),
      dock: finite.min(0).max(600),
      theme: z.enum(["beige", "dark", "light"]),
      motion: z.enum(["off", "subtle", "expressive"]),
      grid: z.boolean(),
      snap: z.boolean(),
      gridVisible: z.boolean().default(false),
      gridSnap: z.boolean().default(false),
      gridSize: finite.int().min(4).max(512).default(32),
    }),
    audit: z
      .array(
        z.object({
          id,
          at: z.string(),
          kind: z.string(),
          actor: z.enum(["user", "agent", "system"]),
          targets: z.array(id),
        }),
      )
      .max(300),
  })
  .superRefine((p, ctx) => {
    const ids = new Set<string>();
    for (const n of p.nodes) {
      if (ids.has(n.id))
        ctx.addIssue({ code: "custom", message: "重复节点 ID" });
      ids.add(n.id);
    }
    const nodes = new Map(p.nodes.map((n) => [n.id, n]));
    const assets = new Set(p.assets.map((a) => a.id));
    const entities = new Set(p.entities.map((e) => e.id));
    const regions = new Map(p.regions.map((r) => [r.id, r]));
    for (const r of p.regions) {
      if (ids.has(r.id))
        ctx.addIssue({ code: "custom", message: "重复区域 ID" });
      ids.add(r.id);
      const owner = nodes.get(r.ownerNodeId);
      if (!owner || !["image", "fragment"].includes(owner.kind))
        ctx.addIssue({ code: "custom", message: "区域必须归属图片或碎片" });
      if (r.entityId && !entities.has(r.entityId))
        ctx.addIssue({ code: "custom", message: "区域身份不存在" });
      let cur = r;
      const seen = new Set([r.id]);
      while (cur.parentRegionId) {
        const parent = regions.get(cur.parentRegionId);
        if (
          !parent ||
          parent.ownerNodeId !== r.ownerNodeId ||
          seen.has(parent.id)
        ) {
          ctx.addIssue({ code: "custom", message: "区域父级无效或成环" });
          break;
        }
        seen.add(parent.id);
        cur = parent;
      }
    }
    for (const n of p.nodes) {
      if (n.sourceAssetId && !assets.has(n.sourceAssetId))
        ctx.addIssue({ code: "custom", message: "来源不存在" });
      if ((n.kind === "image" || n.kind === "fragment") && !n.sourceAssetId)
        ctx.addIssue({ code: "custom", message: "图像缺少来源" });
      if (n.entityId && !entities.has(n.entityId))
        ctx.addIssue({ code: "custom", message: "身份不存在" });
      const seen = new Set([n.id]);
      let cur = n;
      while (cur.parentId) {
        const parent = nodes.get(cur.parentId);
        if (!parent || parent.kind !== "group" || seen.has(parent.id)) {
          ctx.addIssue({ code: "custom", message: "分组父级无效或成环" });
          break;
        }
        seen.add(parent.id);
        cur = parent;
      }
    }
  });
export type Asset = z.infer<typeof assetSchema>;
export type SceneNode = z.infer<typeof nodeSchema>;
export type Entity = z.infer<typeof entitySchema>;
export type Project = z.infer<typeof projectSchema>;
export type Viewport = z.infer<typeof viewportSchema>;
export type Crop = z.infer<typeof cropSchema>;
export type PromptRegion = z.infer<typeof regionSchema>;
export type CharacterReference = z.infer<typeof characterReferenceSchema>;
export const uid = () => crypto.randomUUID();
/** Legacy projects upgrade only in memory; persistence backs up before current-version writes. */
export function decodeProject(raw: unknown): Project {
  if (
    raw &&
    typeof raw === "object" &&
    "schemaVersion" in raw &&
    typeof raw.schemaVersion === "number" &&
    Number.isInteger(raw.schemaVersion) &&
    raw.schemaVersion >= 1 &&
    raw.schemaVersion < SCHEMA_VERSION
  )
    return projectSchema.parse({ ...raw, schemaVersion: SCHEMA_VERSION });
  return projectSchema.parse(raw);
}
export function emptyProject(): Project {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: uid(),
    name: "未命名画布",
    canvas: { width: 1200, height: 896, background: "#eeece8" },
    assets: [],
    nodes: [],
    regions: [],
    composition: "collage",
    entities: [],
    splits: [],
    prompt: "",
    materials: [],
    promptGraph: emptyPromptGraph(),
    generation: emptyGeneration(),
    audit: [],
    workspace: {
      viewport: { x: 100, y: 80, zoom: 0.6 },
      left: 296,
      right: 292,
      layers: 200,
      aiConsumed: [],
      dock: 174,
      theme: "beige",
      motion: "subtle",
      grid: false,
      snap: true,
      gridVisible: false,
      gridSnap: false,
      gridSize: 32,
    },
  };
}
export function makeNode(patch: Partial<SceneNode> = {}): SceneNode {
  return {
    id: uid(),
    kind: "image",
    name: "图片",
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
    sourceAssetId: null,
    crop: [0, 0, 1, 1],
    fragmentId: null,
    parentFragmentId: null,
    splitId: null,
    createdByOperationId: null,
    entityId: null,
    text: "",
    description: "",
    layoutLabel: patch.kind === "prompt" ? "text" : "object",
    promptLocked: false,
    tags: [],
    panel: false,
    color: "#b8c8be",
    ...patch,
  };
}
