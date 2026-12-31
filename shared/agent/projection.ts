import { usesLocalTagOutput } from "../prompt-graph";
import type { Material, Asset, CharacterReference, Project } from "../model";
import {
  createGraphNode,
  edgeSlot,
  edgeMuted,
  graphReplacementWiring,
  type GraphEdge,
  enabledGraphInputs,
  graphNodeStatus,
  graphNodeText,
  localGraphPlan,
  graphReplacementInputs,
  isGenerationNode,
  isGraphImage,
  type GraphNodeStatus,
  type GraphRole,
  type PromptGraph,
  type PromptGraphNode,
} from "../prompt-graph";
export type PuzzleCharacterSlot = {
  edgeFrom: string;
  edge: GraphEdge;
  node: PromptGraphNode;
  character?: CharacterReference;
  label: string;
  replaceTarget: string;
  disabled: boolean;
};

export type PuzzleReferenceSlot = {
  edgeFrom: string;
  edge: GraphEdge;
  node: PromptGraphNode;
  /** Underlying image asset when this reference is an image or an image->transform extractor. */
  asset?: Asset;
  imageNodeId?: string;
  role?: GraphRole;
  label: string;
  textPreview?: string;
  disabled: boolean;
};

export type PuzzleGroup = {
  id: string;
  node: Extract<PromptGraphNode, { kind: "transform" | "combine" }>;
  imageNodeId: string;
  characters: PuzzleCharacterSlot[];
  references: PuzzleReferenceSlot[];
  outputs: Extract<PromptGraphNode, { kind: "output" }>[];
  status: GraphNodeStatus;
  text: string;
  problem: string | null;
};

export type PuzzleBoard = {
  imageNode: Extract<PromptGraphNode, { kind: "reference" }>;
  asset?: Asset;
  groups: PuzzleGroup[];
};

export type PuzzleWorkspaceProjection = {
  boards: PuzzleBoard[];
  looseNodes: PromptGraphNode[];
};

export const PUZZLE_REF_ROLES: GraphRole[] = [
  "clothes",
  "action",
  "expression",
  "light",
  "background",
  "composition",
  "free",
];

export const PUZZLE_ZONE_CYCLE = ["左侧", "居中", "右侧", ""] as const;

export const isExtractorRole = (role: GraphRole) =>
  role === "clothes" ||
  role === "action" ||
  role === "expression" ||
  role === "light" ||
  role === "background" ||
  role === "composition";

function isSubReferenceExtractor(
  graph: PromptGraph,
  node: PromptGraphNode,
  allAnchorIds: Set<string>,
) {
  if (node.kind !== "transform") return false;
  if (
    !isExtractorRole(node.role) &&
    !graph.edges.some((e) => e.from === node.id && e.slot === node.role)
  )
    return false;
  const incoming = graph.edges.filter((edge) => edge.to === node.id);
  const outgoing = graph.edges.filter((edge) => edge.from === node.id);
  if (incoming.length !== 1 || !outgoing.length) return false;
  const source = graph.nodes.find((item) => item.id === incoming[0].from);
  if (!source || !isGraphImage(source) || allAnchorIds.has(source.id))
    return false;
  return outgoing.every((edge) => {
    const target = graph.nodes.find((item) => item.id === edge.to);
    return target?.kind === "transform" || target?.kind === "combine";
  });
}

/** Lossless projection from canonical promptGraph -> Visual Puzzle Stage boards. */
export function projectPuzzleWorkspace(
  project: Project,
): PuzzleWorkspaceProjection {
  const graph = project.promptGraph;
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const assetsById = new Map(project.assets.map((asset) => [asset.id, asset]));

  // Find every image node that acts as a primary anchor (or standalone image card).
  const replacementAnchors = new Set<string>();
  for (const node of graph.nodes) {
    if (node.kind === "transform" && node.role === "replacement") {
      const rep = graphReplacementWiring(graph, node);
      if (rep?.anchor && isGraphImage(rep.anchor))
        replacementAnchors.add(rep.anchor.id);
    }
  }

  // Detect helper extractor chains: [refImage] -> [transform(clothes/expression/...)] -> [mainGroup]
  const helperTransformIds = new Set<string>();
  const helperImageIds = new Set<string>();
  for (const node of graph.nodes) {
    if (isSubReferenceExtractor(graph, node, replacementAnchors)) {
      helperTransformIds.add(node.id);
      const srcId = graph.edges.find((e) => e.to === node.id)?.from;
      if (srcId) helperImageIds.add(srcId);
    }
  }

  // Also exclude images that are ONLY attached as secondary context/identity into another group.
  const secondaryOnlyImages = new Set<string>();
  for (const node of graph.nodes) {
    if (
      !isGraphImage(node) ||
      replacementAnchors.has(node.id) ||
      (node.kind === "reference" && node.gallery)
    )
      continue;
    const outEdges = graph.edges.filter((edge) => edge.from === node.id);
    if (
      outEdges.length > 0 &&
      outEdges.every((edge) => {
        if (edge.purpose === "context" || edge.purpose === "identity")
          return true;
        const target = nodesById.get(edge.to);
        if (target?.kind === "transform" && target.role === "replacement") {
          const rep = graphReplacementWiring(graph, target);
          return rep?.anchor?.id !== node.id;
        }
        return false;
      })
    ) {
      secondaryOnlyImages.add(node.id);
    }
  }

  const imageNodes = graph.nodes.filter(
    (node): node is Extract<PromptGraphNode, { kind: "reference" }> =>
      isGraphImage(node) &&
      !helperImageIds.has(node.id) &&
      !secondaryOnlyImages.has(node.id) &&
      !node.materialId,
  );

  // Blank boards exist only as group metadata. Never persist a fake source or image.
  const blanks = new Set<string>();
  for (const n of graph.nodes)
    if (
      (n.kind === "combine" || n.kind === "transform") &&
      n.blankBoardId &&
      !blanks.has(n.blankBoardId)
    ) {
      blanks.add(n.blankBoardId);
      imageNodes.push({
        kind: "reference",
        source: { kind: "text", text: "" },
        id: n.blankBoardId,
        label: "空白创作 " + blanks.size,
        x: n.x - 345,
        y: n.y,
      });
    }
  const represented = new Set<string>();
  const boards: PuzzleBoard[] = [];

  for (const imageNode of imageNodes) {
    represented.add(imageNode.id);
    const asset =
      imageNode.source.kind === "image"
        ? assetsById.get(imageNode.source.assetId)
        : undefined;

    const directGroupNodes = graph.edges
      .filter(
        (edge) => edge.from === imageNode.id && !edge.slot && !edge.purpose,
      )
      .map((edge) => nodesById.get(edge.to))
      .filter(
        (
          node,
        ): node is Extract<
          PromptGraphNode,
          { kind: "transform" | "combine" }
        > =>
          !!node &&
          (node.kind === "transform" || node.kind === "combine") &&
          !helperTransformIds.has(node.id) &&
          (node.kind !== "transform" ||
            node.role !== "replacement" ||
            graphReplacementWiring(graph, node)?.anchor?.id === imageNode.id),
      );

    if (blanks.has(imageNode.id))
      for (const n of graph.nodes)
        if (
          (n.kind === "combine" || n.kind === "transform") &&
          n.blankBoardId === imageNode.id
        )
          directGroupNodes.push(n);
    const uniqueGroups = [
      ...new Map(directGroupNodes.map((n) => [n.id, n])).values(),
    ];
    const groups: PuzzleGroup[] = uniqueGroups.map((groupNode) => {
      represented.add(groupNode.id);
      const rep = graphReplacementInputs(graph, groupNode);
      const wiring = graphReplacementWiring(graph, groupNode);
      const identityIds = new Set(
        wiring?.identities.map((item) => item.id) ?? [],
      );
      const incoming = graph.edges.filter(
        (edge) => edge.to === groupNode.id && edge.from !== imageNode.id,
      );

      const characters: PuzzleCharacterSlot[] = [];
      const references: PuzzleReferenceSlot[] = [];

      for (const edge of incoming) {
        const source = nodesById.get(edge.from);
        if (!source) continue;
        represented.add(source.id);

        const isCharSlot =
          identityIds.has(source.id) ||
          edge.purpose === "identity" ||
          edgeSlot(graph, edge) === "character";

        if (isCharSlot) {
          characters.push({
            edge,
            edgeFrom: source.id,
            node: source,
            character:
              source.kind === "reference" && source.source.kind === "character"
                ? source.source.character
                : undefined,
            label:
              source.kind === "reference" && source.source.kind === "character"
                ? source.source.character.name || source.label
                : source.label,
            replaceTarget: edge.replaceTarget ?? "",
            disabled: !!source.disabled || edgeMuted(graph, edge),
          });
          continue;
        }

        if (helperTransformIds.has(source.id) && source.kind === "transform") {
          const imgEdge = graph.edges.find((e) => e.to === source.id);
          const imgNode = imgEdge ? nodesById.get(imgEdge.from) : undefined;
          if (imgNode) represented.add(imgNode.id);
          const refAsset =
            imgNode?.kind === "reference" && imgNode.source.kind === "image"
              ? assetsById.get(imgNode.source.assetId)
              : undefined;
          references.push({
            edge,
            edgeFrom: source.id,
            node: source,
            asset: refAsset,
            imageNodeId: imgNode?.id,
            role: edge.slot ?? source.role,
            label: refAsset?.name ?? source.label,
            disabled: !!source.disabled || edgeMuted(graph, edge),
          });
          continue;
        }

        const directAsset = source.coverAssetId
          ? assetsById.get(source.coverAssetId)
          : source.kind === "reference" && source.source.kind === "image"
            ? assetsById.get(source.source.assetId)
            : undefined;
        references.push({
          edge,
          edgeFrom: source.id,
          node: source,
          asset: directAsset,
          imageNodeId: directAsset ? source.id : undefined,
          role: edgeSlot(graph, edge),
          label: source.label,
          textPreview:
            source.kind === "reference" && source.source.kind === "text"
              ? source.source.text
              : graphNodeText(project, source.id),
          disabled: !!source.disabled || edgeMuted(graph, edge),
        });
      }

      const outputs = graph.edges
        .filter((edge) => edge.from === groupNode.id)
        .map((edge) => nodesById.get(edge.to))
        .filter(
          (node): node is Extract<PromptGraphNode, { kind: "output" }> =>
            !!node && node.kind === "output",
        );
      outputs.forEach((out) => represented.add(out.id));

      return {
        id: groupNode.id,
        node: groupNode,
        imageNodeId: imageNode.id,
        characters,
        references,
        outputs,
        status: graphNodeStatus(project, groupNode.id),
        text: graphNodeText(project, groupNode.id),
        problem:
          usesLocalTagOutput(project,groupNode) && !groupNode.manual ? localGraphPlan(project,groupNode.id).problem : rep?.problem ??
          (groupNode.blankBoardId &&
          !groupNode.manual &&
          !enabledGraphInputs(graph, groupNode.id).length
            ? "先添加或启用一个栏目"
            : null),
      };
    });

    boards.push({ imageNode, asset, groups });
  }

  const looseNodes = graph.nodes.filter((node) => !represented.has(node.id));
  return { boards, looseNodes };
}
export type ReusableNodeCategory = "character" | "reference" | "text" | "image";

export type PuzzleReusableNode = {
  nodeId: string;
  node: PromptGraphNode;
  category: ReusableNodeCategory;
  roleLabel: string;
  label: string;
  sublabel: string;
  thumbAssetId?: string;
  asset?: Asset;
  textPreview: string;
  status: GraphNodeStatus;
  usageCount: number;
};

const NODE_ROLE_BADGES: Record<GraphRole, string> = {
  action: "动作",
  free: "完整提取",
  composition: "构图提取",
  replacement: "换人物",
  character: "人物外观",
  clothes: "服装提取",
  expression: "表情提取",
  background: "背景提取",
  light: "光线提取",
};

/**
 * Collect ALL reusable cards directly from the live workflow graph (characters,
 * extractors, text prompts, canvas images, combines & non-generation outputs)
 * so users can reuse them immediately without manual starring or archiving.
 */
export function collectReusableGraphNodes(
  project: Project,
  includeSnapshots = false,
  includeDisabled = false,
): PuzzleReusableNode[] {
  const graph = project.promptGraph;
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const assetsById = new Map(project.assets.map((asset) => [asset.id, asset]));
  const usageCounts = new Map<string, number>();

  for (const edge of graph.edges) {
    const target = nodesById.get(edge.to);
    if (target && !target.disabled) {
      usageCounts.set(edge.from, (usageCounts.get(edge.from) ?? 0) + 1);
    }
  }

  const findUpstreamImageAsset = (nodeId: string): Asset | undefined => {
    const incoming = graph.edges.filter((edge) => edge.to === nodeId);
    for (const edge of incoming) {
      const src = nodesById.get(edge.from);
      if (src?.kind === "reference" && src.source.kind === "image") {
        const asset = assetsById.get(src.source.assetId);
        if (asset) return asset;
      }
    }
    return undefined;
  };

  const items: PuzzleReusableNode[] = [];
  for (const node of graph.nodes) {
    if (
      (!includeDisabled && node.disabled) ||
      (!includeSnapshots && node.materialId) ||
      isGenerationNode(node)
    )
      continue;
    const liveText = graphNodeText(project, node.id).trim();
    const textPreview =
      liveText ||
      (node.kind !== "reference"
        ? node.manual?.trim() || node.result?.text?.trim() || ""
        : "");
    const status = graphNodeStatus(project, node.id);
    const usageCount = usageCounts.get(node.id) ?? 0;

    if (node.kind === "reference") {
      if (node.source.kind === "character") {
        items.push({
          nodeId: node.id,
          node,
          category: "character",
          roleLabel: "角色卡",
          label: node.source.character.name || node.label,
          sublabel:
            node.source.character.series || node.source.character.trigger || "",
          textPreview,
          status,
          usageCount,
        });
        continue;
      }
      if (node.source.kind === "image") {
        const asset = assetsById.get(node.source.assetId);
        items.push({
          nodeId: node.id,
          node,
          category: "image",
          roleLabel: node.gallery ? "画廊卡" : "画布图",
          label: asset?.name || node.label,
          sublabel: asset ? `${asset.width}×${asset.height}` : "画布图片",
          thumbAssetId: node.source.assetId,
          asset,
          textPreview,
          status,
          usageCount,
        });
        continue;
      }
      if (node.source.kind === "text") {
        items.push({
          nodeId: node.id,
          node,
          category: "text",
          roleLabel: "文字卡",
          label: node.label,
          sublabel: node.source.text.replace(/\s+/g, " ").trim().slice(0, 48),
          textPreview,
          status,
          usageCount,
        });
        continue;
      }
    }

    if (node.kind === "transform") {
      const upstreamAsset = findUpstreamImageAsset(node.id);
      const isChar = node.role === "character";
      items.push({
        nodeId: node.id,
        node,
        category: isChar ? "character" : "reference",
        roleLabel: NODE_ROLE_BADGES[node.role] ?? "处理卡",
        label: node.label,
        sublabel:
          textPreview.slice(0, 48) ||
          upstreamAsset?.name ||
          (node.instruction?.trim().slice(0, 40) ?? ""),
        thumbAssetId: upstreamAsset?.id,
        asset: upstreamAsset,
        textPreview,
        status,
        usageCount,
      });
      continue;
    }

    if (node.kind === "combine" || node.kind === "output") {
      items.push({
        nodeId: node.id,
        node,
        category: "reference",
        roleLabel: node.kind === "combine" ? "组合卡" : "输出卡",
        label: node.label,
        sublabel: textPreview.slice(0, 48) || "可作为上游引用",
        textPreview,
        status,
        usageCount,
      });
    }
  }

  return items;
}

export function wouldCreateGraphCycle(
  graph: PromptGraph,
  fromId: string,
  toId: string,
): boolean {
  if (fromId === toId) return true;
  const visited = new Set<string>();
  const queue = [toId];
  while (queue.length) {
    const cur = queue.shift()!;
    if (cur === fromId) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const edge of graph.edges) {
      if (edge.from === cur && !visited.has(edge.to)) queue.push(edge.to);
    }
  }
  return false;
}
export const slots = {
  character: "角色",
  clothes: "服装",
  action: "动作",
  expression: "表情",
  background: "背景",
  light: "光影",
  composition: "构图",
  free: "其他",
} as const;
export type Slot = keyof typeof slots;
export const slotKeys = Object.keys(slots) as Slot[];
export const slotOf = (role: GraphRole | undefined): Slot =>
  role === "replacement" || !role ? "free" : role;
export type Card = Material & {
  characterThumb?: string;
  live?: PromptGraphNode;
  assets?: Asset[];
  usage?: number;
};
export function newMaterial(): Material {
  return {
    id: crypto.randomUUID(),
    name: "",
    text: "",
    imageInput: false,
    categories: [],
    note: "",
    starred: false,
    updated: Date.now(),
  };
}
export function nodeCards(project: Project, includeSnapshots = false): Card[] {
  const g = project.promptGraph;
  return collectReusableGraphNodes(
    project,
    includeSnapshots,
    includeSnapshots,
  ).map((r) => {
    const n = r.node;
    const types = new Set(n.categories);
    if (n.kind === "reference" && n.source.kind === "character")
      types.add(slots.character);
    if (n.kind === "transform" && n.role !== "replacement" && n.role !== "free")
      types.add(slots[n.role]);
    for (const e of g.edges.filter((e) => e.from === n.id)) {
      const target = g.nodes.find((t) => t.id === e.to);
      if (e.slot || e.purpose || e.replaceTarget)
        types.add(slots[slotOf(edgeSlot(g, e))]);
      else if (
        target?.kind === "transform" &&
        target.role !== "replacement" &&
        target.role !== "free"
      )
        types.add(slots[target.role]);
    }
    return {
      id: n.id,
      name: n.coverAssetId ? n.label : r.label,
      text:
        n.kind === "reference" && n.source.kind === "text"
          ? n.source.text
          : (n.materialText ?? r.textPreview ?? ""),
      note: r.roleLabel,
      assetId: n.coverAssetId ?? r.thumbAssetId,
      imageInput:
        n.kind === "reference" &&
        (n.source.kind === "image" || !!n.useCoverAsInput),
      categories: [...types],
      starred: !!n.starred,
      updated: 0,
      characterThumb:
        n.kind === "reference" && n.source.kind === "character"
          ? n.source.character.thumb
          : undefined,
      live: n,
      usage: r.usageCount,
    };
  });
}
export function cardSlot(card: Card): Slot {
  return slotKeys.find((k) => card.categories.includes(slots[k])) ?? "free";
}
export function recipeOf(p: Project, group: PuzzleGroup): Material {
  const g = p.promptGraph;
  const mainEdge=g.edges.find(e=>e.to===group.id&&e.from===group.imageNodeId);
  const ids = new Set([group.id]);
  for (const id of ids)
    for (const e of g.edges)
      if (e.to === id && e.from !== group.imageNodeId) ids.add(e.from);
  const node: PromptGraph = {
    nodes: g.nodes
      .filter((n) => ids.has(n.id))
      .map((n) =>
        n.id === group.id
          ? {
              ...group.node,
              taskNote: undefined,
              manual: undefined,
              result: undefined,
              lastFailure: undefined,
              blankBoardId: undefined,
            }
          : n,
      ),
    edges: g.edges
      .filter((e) => ids.has(e.from) && ids.has(e.to))
      .map((e) => ({ ...e, point: undefined })),
  };
  return {
    ...newMaterial(),
    name: group.node.label || "组合方案",
    categories: ["组合"],
    recipe: { groupId: group.id, node, ...(mainEdge?.tagFilter||mainEdge?.imageTagSource?{mainInput:{tagFilter:mainEdge.tagFilter,imageTagSource:mainEdge.imageTagSource}}:{}) },
  };
}

export function frozen(card: Card, n: PromptGraphNode): PromptGraphNode {
  const img = card.assetId && (card.imageInput || !card.text.trim());
  return {
    ...createGraphNode("reference", n.x, n.y),
    id: n.id,
    label: card.name,
    materialId: card.id,
    coverAssetId: card.assetId,
    materialText: img ? card.text : undefined,
    source: img
      ? { kind: "image", assetId: card.assetId! }
      : { kind: "text", text: card.text },
  };
}
