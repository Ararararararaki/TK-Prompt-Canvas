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
};
const content = z.string().max(20000);
const instruction = z.string().max(10000);
const graphTags = z.array(z.string().min(1).max(250));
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
  text: content,
  model: z.string().max(500).optional(),
  identityTags: graphTags.max(32).optional(),
  wd14: z
    .array(
      z.object({
        assetId: id,
        tags: graphTags.max(60),
        characters: graphTags.max(32),
        cached: z.boolean(),
      }),
    )
    .max(8)
    .optional(),
};
const computed = {
  manual: content.optional(),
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
        z.object({ kind: z.literal("character"), character }),
      ]),
    }),
    z.object({
      ...common,
      ...computed,
      kind: z.literal("transform"),
      role: z.enum(graphRoles),
      instruction,
      promptOptions: graphPromptOptionsSchema.optional(),
      anchorId: id.optional(),
      identityId: id.optional(),
    }),
    z.object({
      ...common,
      ...computed,
      kind: z.literal("combine"),
      instruction,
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

export function enabledGraphInputs(graph: PromptGraph, id: string): string[] {
  const disabled = new Set(
    graph.nodes.filter((node) => node.disabled).map((node) => node.id),
  );
  return disabled.has(id)
    ? []
    : graphInputs(graph, id).filter((from) => !disabled.has(from));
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

export function graphReplacementInputs(
  graph: PromptGraph,
  node: PromptGraphNode,
) {
  if (node.kind !== "transform" || node.role !== "replacement") return null;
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
                edge.purpose ??
                (source.id === node.identityId ? "identity" : undefined),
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
        source.id === node.anchorId && purpose !== "identity",
    )?.source ??
    active.find(({ source }) => isGraphImage(source))?.source ??
    active.find(
      ({ source }) =>
        source.kind === "transform" && source.role === "composition",
    )?.source ??
    (connected.length > 1
      ? active.find(({ source }) => textSource(source))?.source
      : undefined);
  const candidates = connected.filter(({ source }) => source.id !== anchor?.id);
  const identities = candidates
    .filter(
      ({ source, purpose }) =>
        !source.disabled &&
        (purpose === "identity" ||
          (!purpose && (characterSource(source) || textSource(source)))),
    )
    .map(({ source }) => source);
  if (!identities.length) {
    const images = candidates.filter(
      ({ source, purpose }) =>
        !purpose && !source.disabled && isGraphImage(source),
    );
    if (images.length === 1) identities.push(images[0].source);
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
  | { kind: "image"; assetId: string; crop?: Crop }
  | { kind: "character"; character: CharacterReference }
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
  if (source.kind === "image") {
    const asset = assets.get(source.assetId);
    if (!asset) return emptyState;
    const evidence = { ...source, crop: source.crop ?? asset.metadata?.crop };
    return {
      state: "ready",
      text: "",
      evidence,
      inputs: [],
      blocked: false,
      signature: fingerprint([source.assetId, asset.hash, evidence.crop]),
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
    signature: fingerprint([source.kind, text]),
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

/** Panning changes the project snapshot, while its graph and source catalog stay the same. */
const derived = new WeakMap<
  PromptGraph,
  {
    assets: Project["assets"];
    defaults: Project["workspace"]["graphPromptDefaults"];
    states: Map<string, GraphState>;
  }
>();
function graphStates(project: Project): Map<string, GraphState> {
  const graph = project.promptGraph;
  const defaults = project.workspace.graphPromptDefaults;
  const cached = derived.get(graph);
  if (cached?.assets === project.assets && cached.defaults === defaults)
    return cached.states;
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]));
  const inputs = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (nodes.get(edge.from)?.disabled) continue;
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
      const evidence = upstream.flatMap((item) =>
        item.evidence ? [item.evidence] : [],
      );
      const options =
        node.kind === "output" ? undefined : (node.promptOptions ?? defaults);
      const signature = fingerprint([
        node.kind,
        role,
        node.kind === "output" ? null : node.instruction,
        upstream.map((item) => item.signature),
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
        ...(targets?.some(Boolean) ? [targets] : []),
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
  derived.set(graph, { assets: project.assets, defaults, states });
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
    const original = graphReplacementInputs(graph, node)?.anchor;
    if (original && !original.disabled && isGraphImage(original))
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
    graphSkillFormatOf(options?.skill) === "layout" &&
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
