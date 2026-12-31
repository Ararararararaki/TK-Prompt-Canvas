import { wdFilterSchema } from "./wd-filter";
import { TK_TAG_TAXONOMY_VERSION } from "./tag-taxonomy-version";
import { z } from "zod";
import type { CharacterReference, Crop, Project } from "./model";
import {
  graphPromptOptionsSchema,
  graphSkillFormatOf,
} from "./graph-prompt-options";

export const graphRoles = [
  "character",
  "clothes",
  "expression",
  "action",
  "background",
  "composition",
  "light",
  "free",
  "replacement",
] as const;
export type GraphRole = (typeof graphRoles)[number];
export type GraphImageSource = { kind: "image"; assetId: string; crop?: Crop };

const id = z.string().min(1).max(100);
export const graphCardSize = {
  width: 272,
  height: 250,
  minWidth: 244,
  minHeight: 180,
  maxWidth: 1280,
  maxHeight: 960,
  disabledHeight: 46,
} as const;
export const graphGallerySize = {
  width: 460,
  height: 460,
  minWidth: 320,
  minHeight: 330,
};
const common = {
  id,
  label: z.string().max(200),
  x: z.number().finite().min(-1e7).max(1e7),
  y: z.number().finite().min(-1e7).max(1e7),
  cardWidth: z
    .number()
    .finite()
    .min(graphCardSize.minWidth)
    .max(graphCardSize.maxWidth)
    .optional(),
  cardHeight: z
    .number()
    .finite()
    .min(graphCardSize.minHeight)
    .max(graphCardSize.maxHeight)
    .optional(),
  disabled: z.boolean().optional(),
  coverAssetId: id.optional(),
  materialId: id.optional(),
  materialText: z.string().max(20000).optional(),
  useCoverAsInput:z.boolean().optional(),
  categories: z.array(z.string().max(40)).max(64).optional(),
  starred: z.boolean().optional(),
};
const content = z.string().max(20000);
const instruction = z.string().max(10000);
const graphTags = z.array(z.string().min(1).max(250));
export const graphTagFilterSchema = z.object({
              categories: z.array(z.string().min(1).max(100)).max(512).optional(),
              includeTags: graphTags.max(2048).optional(),
              excludeTags: graphTags.max(2048).optional(),
            });
export const graphRawOutputLimit = 16_384;
const graphModelFailureSchema = z.object({
  message: z.string().max(1000),
  attempts: z.array(z.object({
    text: z.string().min(1).max(graphRawOutputLimit),
    message: z.string().max(1000),
    truncated: z.boolean(),
  })).min(1).max(2),
});
const graphInference = {
  tokenInfo: z.string().max(250).optional(),
  warnings: z.array(z.string().max(500)).max(40).optional(),
  text: z.string(),
  model: z.string().max(500).optional(),
  identityTags: graphTags.max(32).optional(),
  wd14: z
    .array(
      z.object({
        assetId: id,
        sourceName: z.string().max(500).optional(),
        tags: graphTags.max(60),
        characters: graphTags.max(32),
        cached: z.boolean(),
        origin:z.enum(["inference","model-cache","imported","saved"]).optional(),
      }),
    )
    .max(8)
    .optional(),
};
const stageOptions = {
  wdFilter:wdFilterSchema.optional(),
  ocFusion:z.boolean().optional(), // legacy data only
  imageTagSource:z.enum(["wd14","imported"]).optional(),
  // Off retains the saved default/step requirement but does not send or interpret it.
  instructionEnabled: z.boolean().optional(),
  taskNote: instruction.optional(),
  blankBoardId: id.optional(),
  mutedSlots: z.array(z.enum(graphRoles)).optional(),
};
const computed = {
  manual: z.string().optional(),
  lastFailure: graphModelFailureSchema.optional(),
  result: z
    .object({
      ...graphInference,
      signature: z.string().min(1).max(100),
    })
    .optional(),
};

export function definePromptGraph(
  crop: z.ZodType<Crop>,
  character: z.ZodType<CharacterReference>,
) {
  const node = z.discriminatedUnion("kind", [
    z.object({
      ...common,
      kind: z.literal("reference"),
      gallery: z.literal(true).optional(),
      source: z.discriminatedUnion("kind", [
        z.object({
          kind: z.literal("image"),
          assetId: id,
          crop: crop.optional(),
        }),
        z.object({ kind: z.literal("text"), text: content }),
        z.object({ kind: z.literal("character"), character, usePortraitTags:z.boolean().optional() }),
      ]),
    }),
    z.object({
      ...common,
      ...computed,
      kind: z.literal("transform"),
      role: z.enum(graphRoles),
      instruction,
      ...stageOptions,
      promptOptions: graphPromptOptionsSchema.optional(),
      anchorId: id.optional(),
      identityId: id.optional(),
    }),
    z.object({
      ...common,
      ...computed,
      kind: z.literal("combine"),
      instruction,
      ...stageOptions,
      promptOptions: graphPromptOptionsSchema.optional(),
    }),
    z.object({
      ...common,
      ...computed,
      kind: z.literal("output"),
      width: z.number().int().min(64).max(16384),
      height: z.number().int().min(64).max(16384),
      workflowId: id.nullable().optional(),
      jobId: id.optional(),
    }),
  ]);
  return z
    .object({
      nodes: z.array(node).max(500),
      edges: z
        .array(
          z.object({
            from: id,
            to: id,
            purpose: z.enum(["identity", "context"]).optional(),
            slot: z.enum(graphRoles).optional(),
            forPerson: id.optional(),
            autoDress: z.literal(true).optional(),
            usePortraitTags:z.boolean().optional(),
            imageTagSource:z.enum(["wd14","imported"]).optional(),
            tagFilter: graphTagFilterSchema.optional(),
            // Local to this use in a group. Source nodes can be shared by other groups.
            muted: z.literal(true).optional(),
            solo: z.literal(true).optional(),
            point: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).optional(),
            replaceTarget: z.string().max(200).optional(),
          }),
        )
        .max(2000),
    })
    .superRefine((graph, context) => {
      const problem = graphProblem(graph);
      if (problem) context.addIssue({ code: "custom", message: problem });
    });
}

export type PromptGraph = z.infer<ReturnType<typeof definePromptGraph>>;
export type PromptGraphNode = PromptGraph["nodes"][number];
export type PromptGraphKind = PromptGraphNode["kind"];
export type GraphGenerationNode = Extract<
  PromptGraphNode,
  { kind: "output" }
> & { workflowId: string | null };
export function isGenerationNode(
  node: PromptGraphNode | undefined,
): node is GraphGenerationNode {
  return node?.kind === "output" && node.workflowId !== undefined;
}
export type PromptGraphResult = NonNullable<
  Extract<PromptGraphNode, { kind: "output" }>["result"]
>;
export type GraphInference = Omit<PromptGraphResult, "signature">;
export type GraphModelFailure = z.infer<typeof graphModelFailureSchema>;
export type GraphInferenceReply = GraphInference | { failure: GraphModelFailure };
export const emptyPromptGraph = (): PromptGraph => ({ nodes: [], edges: [] });

export function graphInputs(graph: PromptGraph, id: string): string[] {
  return graph.edges.filter((edge) => edge.to === id).map((edge) => edge.from);
}

export type GraphEdge = PromptGraph["edges"][number];
/** The visible LLM switch alone selects the execution path. */
export function mainTagSource(graph:PromptGraph,node:Extract<PromptGraphNode,{kind:"combine"|"transform"}>){
  return node.imageTagSource??graph.edges.find(e=>e.to===node.id&&!e.slot&&!e.purpose)?.imageTagSource??"wd14";
}
export function usesLocalTagOutput(project:Project,node:PromptGraphNode):boolean {
  return (node.kind==="combine" || node.kind==="transform") &&
    (node.promptOptions??project.workspace.graphPromptDefaults)?.llm===false;
}
export function edgeSlot(graph: PromptGraph, edge: GraphEdge): GraphRole {
  if (edge.slot) return edge.slot;
  if (edge.purpose === "context" && !edge.slot && edge.replaceTarget) return "free";
  if (edge.purpose === "identity" || edge.replaceTarget) return "character";
  const n = graph.nodes.find(n=>n.id===edge.from);
  if(edge.purpose==="context" && n?.kind==="transform" && n.role==="character")return "free";
  if (n?.kind==="reference" && n.source.kind==="character" && edge.purpose!=="context") return "character";
  if(n?.kind==="transform" && n.role!=="replacement") return n.role;
  return "free";
}
// Solo is an overlay. Underlying per-card switches survive edits, undo and reload.
export function inputLane(graph: PromptGraph, edge: GraphEdge) {
  const node = graph.nodes.find((n) => n.id === edge.to);
  if (!node || (node.kind !== "transform" && node.kind !== "combine")) return;
  if (!edge.slot && !edge.purpose) {
    const wiring = graphReplacementWiring(graph, node);
    if (wiring?.anchor?.id === edge.from) return;
    if (wiring?.identities.some((n) => n.id === edge.from)) return "character";
    if (isGraphImage(graph.nodes.find((n) => n.id === edge.from))) return;
  }
  const slot = edgeSlot(graph, edge);
  return slot === "replacement" ? "free" : slot;
}

export function soloState(graph: PromptGraph, edge: GraphEdge) {
  const selected = graph.edges.find((e) => e.to === edge.to && e.solo &&
    inputLane(graph, e) === inputLane(graph, edge));
  if (!selected || !inputLane(graph, edge)) return;
  return selected.from === edge.from ? "solo" : "other";
}
export function inputMuted(graph: PromptGraph, edge: GraphEdge) {
  const state = soloState(graph, edge);
  return state ? state === "other" : !!edge.muted;
}

export function edgeMuted(graph: PromptGraph, edge: GraphEdge): boolean {
  if (inputMuted(graph, edge)) return true;
  const target = graph.nodes.find((n) => n.id === edge.to);
  if (target?.kind !== "transform" && target?.kind !== "combine") return false;
  if (edge.forPerson) {
    const owner = graph.edges.find((e) => e.to === edge.to && e.from === edge.forPerson);
    if (!owner || inputMuted(graph, owner) || target.mutedSlots?.includes("character") ||
        graph.nodes.find((n) => n.id === owner.from)?.disabled ||
        (edgeSlot(graph, owner) !== "character" &&
         !graphReplacementWiring(graph, target)?.identities.some((n) => n.id === owner.from))) return true;
  }
  if (!target.mutedSlots?.length) return false;
  if (!edge.purpose && !edge.slot && !edge.replaceTarget) {
    // A pre-slot replacement may infer a character from a plain text or image wire.
    if (target.kind === "transform" && target.role === "replacement" &&
        graphReplacementWiring(graph, target)?.identities.some((n) => n.id === edge.from))
      return target.mutedSlots.includes("character");
    if (isGraphImage(graph.nodes.find((n) => n.id === edge.from))) return false;
  }
  return target.mutedSlots.includes(edgeSlot(graph, edge));
}
export function enabledGraphInputs(graph: PromptGraph, id: string): string[] {
  const disabled = new Set(
    graph.nodes.filter((node) => node.disabled).map((node) => node.id),
  );
  return disabled.has(id)
    ? []
    : graph.edges.filter(e=>e.to===id && !disabled.has(e.from) && !edgeMuted(graph,e)).map(e=>e.from);
}

export function graphCardDimensions(node: PromptGraphNode) {
  const size =
    node.kind === "reference" && node.gallery
      ? graphGallerySize
      : graphCardSize;
  return {
    width: node.cardWidth ?? size.width,
    height: node.disabled
      ? graphCardSize.disabledHeight
      : (node.cardHeight ?? size.height),
  };
}

export const isGraphImage = (node: PromptGraphNode | undefined) =>
  node?.kind === "reference" && (node.gallery || node.source.kind === "image");

/** Resolve the original and the full cast before applying group switches.
 * This keeps the board, slot type and anchor stable when the last actor is paused. */
export function graphReplacementWiring(
  graph: PromptGraph,
  node: PromptGraphNode,
) {
  if (node.kind !== "transform" && node.kind !== "combine") return null;
  const classic = node.kind==="transform" && node.role==="replacement";
  if (!classic && !graph.edges.some(
    (e) => e.to === node.id && edgeSlot(graph, e) === "character",
  )) return null;
  const sources = new Map(graph.nodes.map((source) => [source.id, source]));
  const connected = graph.edges
    .filter((edge) => edge.to === node.id)
    .flatMap((edge) => {
      const source = sources.get(edge.from);
      return source
        ? [
            {
              source,
              purpose:
                edge.purpose ?? (edge.slot==="character" || edge.replaceTarget || (node.kind==="transform" && source.id === node.identityId) ? "identity" : edge.slot ? "context":undefined),
            },
          ]
        : [];
    });
  const active = connected.filter(
    ({ source, purpose }) => !source.disabled && !purpose,
  );
  const characterSource = (source: PromptGraphNode) =>
    (source.kind === "reference" && source.source.kind === "character") ||
    (source.kind === "transform" &&
      ["character", "replacement"].includes(source.role));
  const textSource = (source: PromptGraphNode) =>
    (source.kind === "reference" &&
      !source.gallery &&
      source.source.kind === "text" &&
      !!source.source.text.trim()) ||
    source.kind === "combine" ||
    (source.kind === "transform" && source.role === "free");
  const anchor =
    connected.find(
      ({ source, purpose }) =>
        node.kind==="transform" && source.id === node.anchorId && purpose !== "identity",
    )?.source ??
    active.find(({ source }) => isGraphImage(source))?.source ??
    active.find(
      ({ source }) =>
        source.kind === "transform" && source.role === "composition",
    )?.source ??
    (classic && connected.length > 1
      ? active.find(({ source }) => textSource(source))?.source
      : undefined);
  const candidates = connected.filter(({ source }) => source.id !== anchor?.id);
  const identities = candidates
    .filter(
      ({ source, purpose }) =>
        !source.disabled &&
        (purpose === "identity" ||
          (!purpose && (characterSource(source) || (classic && textSource(source))))),
    )
    .map(({ source }) => source);
  if (classic && !identities.length) {
    const images = candidates.filter(
      ({ source, purpose }) =>
        !purpose && !source.disabled && isGraphImage(source),
    );
    if (images.length === 1) identities.push(images[0].source);
  }
  if (!classic) {
    if(!identities.length) return null;
    return {anchor,identities,problem:anchor?.disabled?"原始构图节点已停用":null};
  }
  const problem = !anchor
    ? "请接入原始构图图片或提示词"
    : anchor.disabled
      ? "原始构图节点已停用"
      : identities.length
        ? null
        : "请接入或恢复新人物来源";
  return { anchor, identities, problem };
}

export function graphReplacementInputs(graph: PromptGraph, node: PromptGraphNode) {
  const wiring = graphReplacementWiring(graph, node);
  if (!wiring || (node.kind !== "transform" && node.kind !== "combine")) return null;
  if (node.mutedSlots?.includes("character")) return null;
  const identities = wiring.identities.filter((n) => {
    const edge = graph.edges.find((e) => e.to === node.id && e.from === n.id);
    return edge && !edgeMuted(graph, edge);
  });
  // Pausing every identity intentionally leaves an ordinary composition task.
  if (wiring.identities.length && !identities.length) return null;
  return { ...wiring, identities };
}

export function graphConnectionProblem(
  graph: PromptGraph,
  from: string,
  to: string,
) {
  const source = graph.nodes.find((node) => node.id === from);
  const target = graph.nodes.find((node) => node.id === to);
  if (
    isGraphImage(source) &&
    target?.kind === "output" &&
    !isGenerationNode(target)
  )
    return "图片要先接到处理或组合卡，输出卡只接文字或人物身份";
  return graphProblem({ ...graph, edges: [...graph.edges, { from, to }] });
}

export function graphProblem(graph: PromptGraph): string | null {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  if (nodes.size !== graph.nodes.length) return "工作流卡片 ID 重复";
  const links = new Map<string, Set<string>>();
  const generationWithImage = new Set<string>();
  const incoming = new Map(graph.nodes.map((node) => [node.id, 0]));
  for (const { from, to } of graph.edges) {
    const a = nodes.get(from),
      b = nodes.get(to);
    if (!a || !b) return "连线的卡片不存在";
    if (
      b.kind === "reference" ||
      (a.kind === "output" && (!isGenerationNode(b) || isGenerationNode(a)))
    )
      return "输出卡是终点，引用卡是起点";
    const next = links.get(from) ?? new Set<string>();
    if (next.has(to)) return "这两张卡片已经连线";
    if (isGenerationNode(b) && isGraphImage(a)) {
      if (generationWithImage.has(to))
        return "生图节点只能接一张原图，请先断开现有原图";
      generationWithImage.add(to);
    }
    next.add(to);
    links.set(from, next);
    incoming.set(to, incoming.get(to)! + 1);
  }
  const pending = [...incoming]
    .filter(([, count]) => count === 0)
    .map(([id]) => id);
  for (let index = 0; index < pending.length; index++) {
    for (const next of links.get(pending[index]) ?? []) {
      const count = incoming.get(next)! - 1;
      incoming.set(next, count);
      if (!count) pending.push(next);
    }
  }
  return pending.length !== nodes.size ? "这条线会让工作流成环" : null;
}

const graphLabels: Record<PromptGraphKind, string> = {
  reference: "引用",
  transform: "处理",
  combine: "组合",
  output: "输出",
};

export function createGraphNode<K extends PromptGraphKind>(
  kind: K,
  x: number,
  y: number,
): Extract<PromptGraphNode, { kind: K }>;
export function createGraphNode(
  kind: PromptGraphKind,
  x: number,
  y: number,
): PromptGraphNode {
  const base = { id: crypto.randomUUID(), label: graphLabels[kind], x, y };
  switch (kind) {
    case "reference":
      return { ...base, kind, source: { kind: "text", text: "" } };
    case "transform":
      return { ...base, kind, role: "free", instruction: "" };
    case "combine":
      return { ...base, kind, instruction: "" };
    case "output":
      return { ...base, kind, width: 1536, height: 1024 };
  }
}

export type GraphEvidence =
  | { kind: "image"; assetId: string; crop?: Crop; text?: string;imageTagSource?:"wd14"|"imported" }
  | { kind: "character"; character: CharacterReference; usePortraitTags?:boolean }
  | { kind: "text"; text: string; role?: GraphRole; identityTags?: string[] };
export type GraphNodeStatus = "empty" | "ready" | "stale";
type GraphState = {
  state: GraphNodeStatus;
  text: string;
  signature: string;
  inputSignature?: string;
  evidence?: GraphEvidence;
  inputs: GraphEvidence[];
  blocked: boolean;
};
const emptyState: GraphState = {
  state: "empty",
  text: "",
  signature: "",
  inputs: [],
  blocked: true,
};

/** A deterministic cache key. Positions and card labels have no effect on inference. */
function fingerprint(value: unknown): string {
  const text = JSON.stringify(value);
  let a = 0x811c9dc5,
    b = 5381;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    a = Math.imul(a ^ unit, 0x01000193);
    b = Math.imul(b, 33) ^ unit;
  }
  return `1.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}.${text.length}`;
}

function referenceState(
  node: Extract<PromptGraphNode, { kind: "reference" }>,
  assets: Map<string, Project["assets"][number]>,
): GraphState {
  const source = node.source;
  if(source.kind==="text"&&node.useCoverAsInput&&node.coverAssetId){
    return referenceState({...node,source:{kind:"image",assetId:node.coverAssetId},materialText:source.text},assets);
  }
  if (source.kind === "image") {
    const asset = assets.get(source.assetId);
    if (!asset) return emptyState;
    const evidence = { ...source, ...(node.materialText ? {text:node.materialText}:{}), crop: source.crop ?? asset.metadata?.crop };
    return {
      state: "ready",
      text: "",
      evidence,
      inputs: [],
      blocked: false,
      signature: fingerprint([source.assetId, asset.hash, evidence.crop, ...(node.materialText?[node.materialText]:[])]),
    };
  }
  const text =
    source.kind === "text"
      ? source.text.trim()
      : characterEvidenceText(source.character);
  if (!text) return emptyState;
  return {
    state: "ready",
    text,
    evidence: source.kind === "text" ? { ...source, text } : source,
    inputs: [],
    blocked: false,
    signature: fingerprint([source.kind, text,...(source.kind==="character" && source.usePortraitTags?["portrait-wd14",source.character.thumb]:[])]),
  };
}

export function characterEvidenceText(character: CharacterReference): string {
  return [
    ...new Set(
      [
        character.id,
        character.name,
        character.series,
        character.trigger,
        ...character.features,
        ...character.outfit,
      ].filter(Boolean),
    ),
  ].join(", ");
}

/** Local mode deliberately resolves raw active sources rather than triggering upstream LLM work.
 * A source extracted by a transform is still scoped to its receiving slot. Manual text wins.
 */
export type LocalGraphSource = {
  edge: GraphEdge;
  role: GraphRole;
  evidence: GraphEvidence[];
  instructions: string[];
  presets?: string[];
  problem?: string;
};
export function localGraphPlan(project: Project, id: string, previewFrom?: string) {
  const graph = project.promptGraph;
  const target = graph.nodes.find(n=>n.id===id);
  if(!target || target.disabled || (target.kind!=="combine" && target.kind!=="transform"))
    return {sources:[] as LocalGraphSource[], problem:"无可用组合卡", instructions:[] as string[],presets:[] as string[]};
  const assets = new Map(project.assets.map(a=>[a.id,a]));
  const get = (key:string)=>graph.nodes.find(n=>n.id===key);
  const activeEdges=(key:string)=>graph.edges.filter(e=>e.to===key && !edgeMuted(graph,e) && get(e.from) && !get(e.from)!.disabled);
  const read = (key:string, ancestors:Set<string>):{evidence:GraphEvidence[];instructions:string[];presets?:string[]}=>{
    const n=get(key);
    if(!n || n.disabled) throw Error("来源卡已移除");
    if(ancestors.has(key)) throw Error("本地组合的上游存在循环");
    if(n.kind==="reference"){
      const item=referenceState(n,assets).evidence;
      if(!item) throw Error("请为「"+n.label+"」添加有效图片或标签");
      return {evidence:[item],instructions:[]};
    }
    if(n.manual?.trim()) return {evidence:[{kind:"text",text:n.manual.trim(),...(n.kind==="transform"?{role:n.role}:{})}],instructions:[]};
    // Nested multi-person compositions cannot safely be flattened into a single slot.
    if(n.kind==="combine") throw Error("组合内的组合卡请先整理为手动英文标签，或开启 LLM");
    if(n.kind!=="transform") throw Error("请选择可用的引用卡或提取卡");
    const next=new Set(ancestors).add(key);
    const children=activeEdges(key).map(e=>read(e.from,next));
    if(!children.length) throw Error("提取卡「"+n.label+"」还没有来源");
    return {evidence:children.flatMap(c=>c.evidence),instructions:[...children.flatMap(c=>c.instructions),n.taskNote??""].filter(Boolean),presets:[...children.flatMap(c=>c.presets??[]),...(n.instructionEnabled===false?[]:[n.instruction])].filter(Boolean)};
  };
  try{
    const sources:LocalGraphSource[]=(previewFrom ? graph.edges.filter(e=>e.to===id && e.from===previewFrom) : activeEdges(id)).map(edge=>{
      const role=target.kind==="transform"&&!edge.slot&&!edge.purpose?(target.role==="replacement"&&target.anchorId===edge.from?"free":target.role):edgeSlot(graph,edge);
      try{
        const raw=read(edge.from,new Set([id]));
        return {edge,role,...raw,evidence:raw.evidence.map(e=>e.kind==="character"&&edge.usePortraitTags!==undefined?{...e,usePortraitTags:edge.usePortraitTags}:e.kind==="image" && (target.imageTagSource??edge.imageTagSource)?{...e,imageTagSource:target.imageTagSource??edge.imageTagSource}:e)};
      }
      catch(e){return {edge,role,evidence:[],instructions:[],problem:(e as Error).message};}
    });
    // Keep both request fields. In local mode their explicit labels can contribute, while
    // natural-language expansion instructions stay intact and do not trigger LLM execution.
    const instructions=[target.taskNote??""].filter(x=>x.trim());
    const presets=target.instructionEnabled===false?[]:[target.instruction].filter(x=>x.trim());
    if(target.instructionEnabled===false)for(const source of sources)source.presets=[];
    if(!sources.length && !instructions.length && !presets.length && !(mainTagSource(graph,target)!=="imported" && target.wdFilter?.append.trim())) throw Error("请先连接或恢复上游卡片");
    return {sources,instructions,presets,problem:null};
  }catch(e){return {sources:[] as LocalGraphSource[],instructions:[] as string[],problem:(e as Error).message,ignoredInstructions:false};}
}

/** Panning changes the project snapshot, while its graph and source catalog stay the same. */
const derived = new WeakMap<
  PromptGraph,
  {
    assets: Project["assets"];
    sceneNodes: Project["nodes"];
    defaults: Project["workspace"]["graphPromptDefaults"];
    states: Map<string, GraphState>;
  }
>();
function graphStates(project: Project): Map<string, GraphState> {
  const graph = project.promptGraph;
  const defaults = project.workspace.graphPromptDefaults;
  const cached = derived.get(graph);
  if (cached?.assets === project.assets && cached.sceneNodes===project.nodes && cached.defaults === defaults)
    return cached.states;
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]));
  const inputs = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (nodes.get(edge.from)?.disabled || edgeMuted(graph,edge)) continue;
    const upstream = inputs.get(edge.to) ?? [];
    upstream.push(edge.from);
    inputs.set(edge.to, upstream);
  }
  const states = new Map<string, GraphState>();
  const visit = (id: string): GraphState => {
    const existing = states.get(id);
    if (existing) return existing;
    const node = nodes.get(id);
    if (!node || node.disabled) return emptyState;
    let state: GraphState;
    if (node.kind === "reference") state = referenceState(node, assets);
    else {
      const manual = node.manual?.trim();
      const localOnly = usesLocalTagOutput(project,node);
      if(localOnly && !manual){
        const plan=localGraphPlan(project,id), evidence=plan.sources.flatMap(s=>s.evidence);
        const sourceData=evidence.filter((e):e is Extract<GraphEvidence,{kind:"image"}>=>e.kind==="image")
          .map(e=>[assets.get(e.assetId)?.hash,assets.get(e.assetId)?.metadata, project.nodes.filter(n=>n.sourceAssetId===e.assetId).map(n=>[n.crop,n.analysis?.wd14,n.tags])]);
        const filter=node.kind!=="output" && node.wdFilter;
        const signature=fingerprint(["wd14-local-compose-v2",plan,sourceData,...(filter?[filter,TK_TAG_TAXONOMY_VERSION]:[])]);
        const valid=!plan.problem && node.result?.signature===signature;
        const text=valid? node.result!.text:"";
        state={
          state:text?"ready":node.result?.text?"stale":"empty",text,
          inputs:evidence,evidence:text?{kind:"text",text,role:node.kind==="transform"?node.role:undefined,identityTags:node.result?.identityTags}:undefined,
          signature:fingerprint([signature,text]),inputSignature:signature,blocked:!!plan.problem
        };
        states.set(id,state);return state;
      }
      const upstream = manual ? [] : (inputs.get(id) ?? []).map(visit);
      const role = node.kind === "transform" ? node.role : undefined;
      const replacement = graphReplacementInputs(graph, node);
      const targets = replacement?.identities.map(
        ({ id: from }) =>
          graph.edges.find((edge) => edge.to === id && edge.from === from)
            ?.replaceTarget ?? "",
      );
      const blocked =
        !manual &&
        (!!replacement?.problem ||
          !upstream.length ||
          upstream.some((item) => item.state !== "ready"));
      const evidence = upstream.flatMap((item,i) => {
        const e=item.evidence,edge=graph.edges.find(edge=>edge.from===inputs.get(id)?.[i]&&edge.to===id);
        const imageTagSource=(node.kind!=="output"?node.imageTagSource:undefined)??edge?.imageTagSource;
        return e?[e.kind==="character"&&edge?.usePortraitTags!==undefined?{...e,usePortraitTags:edge.usePortraitTags}:e.kind==="image"&&imageTagSource?{...e,imageTagSource}:e]:[];
      });
      const options =
        node.kind === "output" ? undefined : (node.promptOptions ?? defaults);
      const signature = fingerprint([
        node.kind,
        role,
        node.kind === "output" ? null : node.instructionEnabled===false?"":node.instruction,
        upstream.map((item) => item.signature),
        ...((inputs.get(id)??[]).some(from=>graph.edges.some(e=>e.from===from&&e.to===id&&e.usePortraitTags!==undefined))?[evidence.map(e=>e.kind==="character"?e.usePortraitTags:null)]:[]),
        ...(node.kind !== "output" &&
        evidence.some((item) => item.kind === "image")
          ? ["visual-wd14-v1"]
          : []),
        ...(replacement?.anchor
          ? replacement.identities.length <= 1
            ? [replacement.anchor.id, replacement.identities[0]?.id ?? ""]
            : [
                replacement.anchor.id,
                replacement.identities.map(({ id }) => id),
              ]
          : node.kind === "transform" && node.anchorId
            ? [node.anchorId, node.identityId ?? ""]
            : []),
        ...(evidence.some(e=>e.kind==="image"&&e.imageTagSource)?[evidence.map(e=>e.kind==="image"?e.imageTagSource:null)]:[]),
        ...(targets?.some(Boolean) ? ["bound-targets-v2",targets] : []),
        ...(node.kind!=="output" && node.taskNote?.trim() ? [node.taskNote.trim()] : []),
        ...graph.edges.filter(e=>e.to===id && !edgeMuted(graph,e) && (e.slot || e.forPerson || e.point || (e.purpose && !replacement?.anchor))).map(e=>[e.from,e.slot,e.purpose,e.forPerson,e.point]),
        ...(options && Object.keys(options).length ? [options] : []),
      ]);
      const valid = !blocked && node.result?.signature === signature;
      const text = manual || (valid ? node.result!.text : "");
      const identityTags =
        !manual && valid ? node.result?.identityTags : undefined;
      state = {
        state: text ? "ready" : node.result?.text ? "stale" : "empty",
        text,
        inputs: evidence,
        evidence: text ? { kind: "text", text, role, identityTags } : undefined,
        signature: fingerprint(
          manual
            ? [node.kind, role, manual]
            : [
                signature,
                text,
                ...(identityTags?.length ? [identityTags] : []),
              ],
        ),
        inputSignature: manual ? undefined : signature,
        blocked,
      };
    }
    states.set(id, state);
    return state;
  };
  for (const node of graph.nodes) visit(node.id);
  derived.set(graph, { assets: project.assets, sceneNodes: project.nodes, defaults, states });
  return states;
}

export function graphNodeStatus(project: Project, id: string): GraphNodeStatus {
  return graphStates(project).get(id)?.state ?? "empty";
}
export function graphNodeText(project: Project, id: string): string {
  return graphStates(project).get(id)?.text ?? "";
}

export function graphTask(project: Project, id: string) {
  const state = graphStates(project).get(id);
  return state?.inputSignature && !state.blocked
    ? { signature: state.inputSignature, inputs: state.inputs }
    : null;
}

export function graphOutputAnchor(project: Project, outputId: string) {
  const graph = project.promptGraph;
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  if (nodes.get(outputId)?.disabled) return null;
  if (isGenerationNode(nodes.get(outputId))) {
    for (const id of enabledGraphInputs(graph, outputId)) {
      const node = nodes.get(id);
      if (node?.kind === "reference" && node.source.kind === "image")
        return { source: node.source, name: node.label };
    }
  }
  const visited = new Set<string>(),
    anchors = new Set<string>();
  const visit = (id: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    const node = nodes.get(id);
    if (!node || node.disabled) return;
    const inputs = enabledGraphInputs(graph, id);
    const original = graphReplacementWiring(graph, node)?.anchor;
    if (original && inputs.includes(original.id) && isGraphImage(original))
      anchors.add(original.id);
    inputs.forEach(visit);
  };
  visit(outputId);
  if (anchors.size !== 1) return null;
  const node = nodes.get([...anchors][0]);
  return node?.kind === "reference" && node.source.kind === "image"
    ? { source: node.source, name: node.label }
    : null;
}

export function graphOutputSize(
  project: Project,
  node: Exclude<PromptGraphNode, { kind: "reference" }>,
  useLayoutOverride = true,
) {
  if (node.kind === "output") return { width: node.width, height: node.height };
  const options = node.promptOptions ?? project.workspace.graphPromptDefaults;
  if (
    useLayoutOverride &&
    !usesLocalTagOutput(project,node) && graphSkillFormatOf(options?.skill) === "layout" &&
    options?.layoutSize
  )
    return options.layoutSize;
  const original = graphOutputAnchor(project, node.id);
  const asset =
    original &&
    project.assets.find((item) => item.id === original.source.assetId);
  if (!original || !asset) return { width: 1536, height: 1024 };
  const [, , w, h] = original.source.crop ??
    asset.metadata?.crop ?? [0, 0, 1, 1];
  const width = asset.width * w;
  const height = asset.height * h;
  return graphLayoutSizeForImage(width, height);
}

export function graphLayoutSizeForImage(width: number, height: number) {
  const scale = 1536 / Math.max(width, height);
  return {
    width: Math.max(64, Math.round((width * scale) / 16) * 16),
    height: Math.max(64, Math.round((height * scale) / 16) * 16),
  };
}
