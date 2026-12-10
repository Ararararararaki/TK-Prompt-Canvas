import type { Asset, CharacterReference, Project } from "../../shared/model";
import {
  applyGraphInstructionPreset,
  applyGraphNodePreset,
  type GraphCharacterGroup,
  type GraphCharacterGroupMember,
  type GraphInstructionPreset,
  type GraphNodePreset,
} from "../../shared/graph-presets";
import {
  createGraphNode,
  graphCardSize,
  graphNodeStatus,
  graphNodeText,
  graphReplacementInputs,
  isGenerationNode,
  isGraphImage,
  type GraphNodeStatus,
  type GraphRole,
  type PromptGraph,
  type PromptGraphNode,
} from "../../shared/prompt-graph";
import { useAssetPreferences } from "./asset-preferences";
import { puzzleStagePreferences } from "./puzzle-stage-prefs";
import { updatePromptGraph } from "./prompt-graph";
import { useStore } from "./store";
import { graphInsertionPoint } from "./workbench-view";
import { usePuzzleBus } from "./workbench-drop";

export type PuzzleCharacterSlot = {
  edgeFrom: string;
  node: PromptGraphNode;
  character?: CharacterReference;
  label: string;
  replaceTarget: string;
  disabled: boolean;
};

export type PuzzleReferenceSlot = {
  edgeFrom: string;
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
  "expression",
  "light",
  "background",
  "composition",
  "free",
];

export const PUZZLE_ZONE_CYCLE = ["左侧", "居中", "右侧", ""] as const;

const isExtractorRole = (role: GraphRole) =>
  role === "clothes" ||
  role === "expression" ||
  role === "light" ||
  role === "background" ||
  role === "composition";

function isSubReferenceExtractor(
  graph: PromptGraph,
  node: PromptGraphNode,
  allAnchorIds: Set<string>,
) {
  if (node.kind !== "transform" || !isExtractorRole(node.role)) return false;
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
      const rep = graphReplacementInputs(graph, node);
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
          const rep = graphReplacementInputs(graph, target);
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
      !secondaryOnlyImages.has(node.id),
  );

  const represented = new Set<string>();
  const boards: PuzzleBoard[] = [];

  for (const imageNode of imageNodes) {
    represented.add(imageNode.id);
    const asset =
      imageNode.source.kind === "image"
        ? assetsById.get(imageNode.source.assetId)
        : undefined;

    const directGroupNodes = graph.edges
      .filter((edge) => edge.from === imageNode.id)
      .map((edge) => nodesById.get(edge.to))
      .filter(
        (
          node,
        ): node is Extract<PromptGraphNode, { kind: "transform" | "combine" }> =>
          !!node &&
          (node.kind === "transform" || node.kind === "combine") &&
          !helperTransformIds.has(node.id) &&
          (node.kind !== "transform" ||
            node.role !== "replacement" ||
            graphReplacementInputs(graph, node)?.anchor?.id === imageNode.id),
      );

    const uniqueGroups = [...new Map(directGroupNodes.map((n) => [n.id, n])).values()];
    const groups: PuzzleGroup[] = uniqueGroups.map((groupNode) => {
      represented.add(groupNode.id);
      const rep =
        groupNode.kind === "transform" && groupNode.role === "replacement"
          ? graphReplacementInputs(graph, groupNode)
          : null;
      const identityIds = new Set(rep?.identities.map((item) => item.id) ?? []);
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
          (source.kind === "reference" && source.source.kind === "character");

        if (isCharSlot) {
          characters.push({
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
            disabled: !!source.disabled,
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
            edgeFrom: source.id,
            node: source,
            asset: refAsset,
            imageNodeId: imgNode?.id,
            role: source.role,
            label: refAsset?.name ?? source.label,
            disabled: !!source.disabled,
          });
          continue;
        }

        const directAsset =
          source.kind === "reference" && source.source.kind === "image"
            ? assetsById.get(source.source.assetId)
            : undefined;
        references.push({
          edgeFrom: source.id,
          node: source,
          asset: directAsset,
          imageNodeId: directAsset ? source.id : undefined,
          role: source.kind === "transform" ? source.role : undefined,
          label: source.label,
          textPreview:
            source.kind === "reference" && source.source.kind === "text"
              ? source.source.text
              : graphNodeText(project, source.id),
          disabled: !!source.disabled,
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
        problem: rep?.problem ?? null,
      };
    });

    boards.push({ imageNode, asset, groups });
  }

  const looseNodes = graph.nodes.filter((node) => !represented.has(node.id));
  return { boards, looseNodes };
}

function ensureAssetRegistered(
  project: Project,
  asset: Asset,
  forceLibrary = false,
): Asset | null {
  const existing = project.assets.find((item) => item.id === asset.id);
  if (!existing) {
    const archive =
      forceLibrary || useAssetPreferences.getState().autoArchiveNodeImages;
    return archive ? asset : { ...asset, inLibrary: false };
  }
  if (forceLibrary && existing.inLibrary === false) {
    return { ...existing, inLibrary: undefined };
  }
  return null;
}

function commitWithOptionalAsset(
  project: Project,
  asset: Asset | null,
  graph: PromptGraph,
) {
  const store = useStore.getState();
  const graphCmd = { kind: "prompt-graph" as const, graph };
  if (asset) {
    return store.batch([
      { kind: "add", assets: [asset], nodes: [] },
      graphCmd,
    ]);
  }
  return store.command(graphCmd);
}

export type EnsureBoardResult = {
  imageNodeId: string;
  groupId: string;
  /** 是否从既有方案组继承了换人物/参考图/额外修改/反推设置。 */
  inherited: boolean;
};

/**
 * 决定新主图从哪个方案组继承设置。
 * - 显式传 null：不继承（要一张干净的新图）。
 * - 显式传 groupId：从它继承。
 * - 省略：读舞台记忆开关；优先舞台当前组，其次最新一张主图的首组。
 */
function resolveInheritGroupId(explicit?: string | null): string | null {
  if (explicit !== undefined) return explicit;
  if (!puzzleStagePreferences().inheritNewBoard) return null;
  const bus = usePuzzleBus.getState();
  if (bus.activeGroupId) return bus.activeGroupId;
  const boards = projectPuzzleWorkspace(useStore.getState().project).boards;
  return boards.at(-1)?.groups[0]?.id ?? null;
}

/**
 * 生成一个方案组的克隆节点与边（不写入画布）。
 * 复制：角色与 replaceTarget、参考图与用途、instruction（额外修改）、promptOptions（扩写设置）。
 * 清空：旧结果、手工稿、失败信息与身份缓存。
 */
function buildGroupClone(
  graph: PromptGraph,
  sourceGroupId: string,
  targetImageNodeId: string,
  at: { x: number; y: number },
  labelSuffix = " (复用)",
): { node: PromptGraphNode; edges: PromptGraph["edges"] } | null {
  const source = graph.nodes.find((node) => node.id === sourceGroupId);
  if (!source || (source.kind !== "transform" && source.kind !== "combine"))
    return null;
  const newId = crypto.randomUUID();
  const label = (source.label + labelSuffix).slice(0, 200);
  const clone: PromptGraphNode =
    source.kind === "transform"
      ? {
          ...source,
          id: newId,
          x: at.x,
          y: at.y,
          label,
          anchorId:
            source.role === "replacement" ? targetImageNodeId : undefined,
          identityId: undefined,
          result: undefined,
          manual: undefined,
          lastFailure: undefined,
        }
      : {
          ...source,
          id: newId,
          x: at.x,
          y: at.y,
          label,
          result: undefined,
          manual: undefined,
          lastFailure: undefined,
        };

  const rep =
    source.kind === "transform" && source.role === "replacement"
      ? graphReplacementInputs(graph, source)
      : null;
  const sourceAnchorId = rep?.anchor?.id;
  const copiedEdges = graph.edges
    .filter(
      (edge) =>
        edge.to === sourceGroupId &&
        edge.from !== sourceAnchorId &&
        edge.from !== targetImageNodeId,
    )
    .map((edge) => ({ ...edge, to: newId }));

  return {
    node: clone,
    edges: [{ from: targetImageNodeId, to: newId }, ...copiedEdges],
  };
}

/**
 * Add an image asset to the puzzle stage as a board.
 * 默认从「正在用的方案」继承整套设置（换人物、参考图、额外修改、扩写设置），
 * 一次提交、一步撤销。传 `inheritGroupId: null` 可显式要一张干净的新图。
 */
export function ensurePuzzleImageBoard(
  asset: Asset,
  role: GraphRole = "replacement",
  forceLibrary = false,
  inheritGroupId?: string | null,
): EnsureBoardResult | null {
  const { project } = useStore.getState();
  const extraAsset = ensureAssetRegistered(project, asset, forceLibrary);
  const graph = project.promptGraph;
  const sourceGroupId = resolveInheritGroupId(inheritGroupId);
  const existing = graph.nodes.find(
    (node) =>
      node.kind === "reference" &&
      !node.gallery &&
      node.source.kind === "image" &&
      node.source.assetId === asset.id,
  );
  if (existing) {
    if (extraAsset) {
      useStore.getState().command({ kind: "add", assets: [extraAsset], nodes: [] });
    }
    const latestProject = useStore.getState().project;
    const projection = projectPuzzleWorkspace(latestProject);
    const board = projection.boards.find((b) => b.imageNode.id === existing.id);
    if (board?.groups.length) {
      return {
        imageNodeId: existing.id,
        groupId: board.groups[0].id,
        inherited: false,
      };
    }
    if (sourceGroupId && sourceGroupId !== existing.id) {
      const cloned = clonePuzzleGroupToImage(sourceGroupId, existing.id);
      if (cloned)
        return { imageNodeId: existing.id, groupId: cloned, inherited: true };
    }
    const createdGroup = addPuzzleParallelGroup(existing.id, role);
    return createdGroup
      ? { imageNodeId: existing.id, groupId: createdGroup, inherited: false }
      : null;
  }

  const at = graphInsertionPoint(project, graph.nodes);
  const reference = {
    ...createGraphNode("reference", at.x, at.y),
    label: asset.name.slice(0, 200),
    source: { kind: "image" as const, assetId: asset.id },
  };
  const groupPos = graphInsertionPoint(project, [...graph.nodes, reference], {
    x: at.x + graphCardSize.width + 72,
    y: at.y,
  });
  const clone = sourceGroupId
    ? buildGroupClone(graph, sourceGroupId, reference.id, groupPos, "")
    : null;
  const group: PromptGraphNode =
    clone?.node ??
    ({
      ...createGraphNode("transform", groupPos.x, groupPos.y),
      label: "方案 A · 换人物",
      role,
      anchorId: role === "replacement" ? reference.id : undefined,
    } as PromptGraphNode);
  const nextEdges = clone
    ? clone.edges
    : [{ from: reference.id, to: group.id }];
  const ok = commitWithOptionalAsset(project, extraAsset, {
    nodes: [...graph.nodes, reference, group],
    edges: [...graph.edges, ...nextEdges],
  });
  return ok
    ? {
        imageNodeId: reference.id,
        groupId: group.id,
        inherited: !!clone,
      }
    : null;
}

/**
 * 从舞台移除一张主图：连同它的全部方案组、参考图与相关边一起删除。
 * 只清理「仅服务于这张主图」的辅助节点（服装/表情提取链、单用角色卡）；
 * 与别的方案组共用的节点保留。可一次撤销。返回被删除的节点数。
 */
export function removePuzzleBoard(imageNodeId: string): number {
  const { project } = useStore.getState();
  const graph = project.promptGraph;
  const projection = projectPuzzleWorkspace(project);
  const board = projection.boards.find((b) => b.imageNode.id === imageNodeId);
  if (!board) return 0;
  const groupIds = new Set(board.groups.map((group) => group.id));
  const otherImageIds = new Set(
    projection.boards
      .filter((item) => item.imageNode.id !== imageNodeId)
      .map((item) => item.imageNode.id),
  );
  const drop = new Set<string>([imageNodeId, ...groupIds]);

  let grew = true;
  while (grew) {
    grew = false;
    for (const node of graph.nodes) {
      if (drop.has(node.id) || otherImageIds.has(node.id)) continue;
      const outgoing = graph.edges.filter((edge) => edge.from === node.id);
      if (!outgoing.length) continue;
      if (!outgoing.every((edge) => drop.has(edge.to))) continue;
      drop.add(node.id);
      grew = true;
    }
  }

  const ok = updatePromptGraph((current) => ({
    nodes: current.nodes.filter((node) => !drop.has(node.id)),
    edges: current.edges.filter(
      (edge) => !drop.has(edge.from) && !drop.has(edge.to),
    ),
  }));
  return ok ? drop.size : 0;
}

/** Swap a board's base image while preserving EVERY parallel group, character, and modifier! */
export function swapPuzzleBoardImage(imageNodeId: string, asset: Asset) {
  const { project } = useStore.getState();
  const extraAsset = ensureAssetRegistered(project, asset);
  const graph = project.promptGraph;
  if (!graph.nodes.some((n) => n.id === imageNodeId && n.kind === "reference"))
    return false;
  const next: PromptGraph = {
    ...graph,
    nodes: graph.nodes.map((node) =>
      node.id === imageNodeId && node.kind === "reference"
        ? {
            ...node,
            label: asset.name.slice(0, 200),
            source: { kind: "image", assetId: asset.id },
          }
        : node,
    ),
  };
  return commitWithOptionalAsset(project, extraAsset, next);
}

/** Add a new parallel group acting on the same base image card. */
export function addPuzzleParallelGroup(
  imageNodeId: string,
  role: GraphRole = "replacement",
  label?: string,
): string | null {
  const { project } = useStore.getState();
  const graph = project.promptGraph;
  const imageNode = graph.nodes.find((n) => n.id === imageNodeId);
  if (!imageNode) return null;
  const existingCount = graph.edges.filter((e) => e.from === imageNodeId).length;
  const letter = String.fromCharCode(65 + Math.min(25, existingCount));
  const at = graphInsertionPoint(project, graph.nodes, {
    x: imageNode.x + graphCardSize.width + 72,
    y: imageNode.y + existingCount * (graphCardSize.height + 28),
  });
  const group = {
    ...createGraphNode("transform", at.x, at.y),
    label: (label || `方案 ${letter} · 并行组`).slice(0, 200),
    role,
    anchorId: role === "replacement" ? imageNodeId : undefined,
  };
  const ok = updatePromptGraph((current) => ({
    nodes: [...current.nodes, group],
    edges: [...current.edges, { from: imageNodeId, to: group.id }],
  }));
  return ok ? group.id : null;
}

/** Clone a full parallel group (characters, replaceTargets, modifiers, settings) onto another image board! */
export function clonePuzzleGroupToImage(
  sourceGroupId: string,
  targetImageNodeId: string,
): string | null {
  const { project } = useStore.getState();
  const graph = project.promptGraph;
  const source = graph.nodes.find((n) => n.id === sourceGroupId);
  const targetImage = graph.nodes.find((n) => n.id === targetImageNodeId);
  if (
    !source ||
    (source.kind !== "transform" && source.kind !== "combine") ||
    !targetImage
  )
    return null;

  const existingCount = graph.edges.filter(
    (e) => e.from === targetImageNodeId,
  ).length;
  const at = graphInsertionPoint(project, graph.nodes, {
    x: targetImage.x + graphCardSize.width + 72,
    y: targetImage.y + existingCount * (graphCardSize.height + 28),
  });
  const clone = buildGroupClone(graph, sourceGroupId, targetImageNodeId, at);
  if (!clone) return null;
  const newId = clone.node.id;

  const ok = updatePromptGraph((current) => ({
    nodes: [...current.nodes, clone.node],
    edges: [...current.edges, ...clone.edges],
  }));
  return ok ? newId : null;
}

function insertEdgeAtOrder(
  edges: PromptGraph["edges"],
  targetId: string,
  newEdge: PromptGraph["edges"][number],
  insertIndex?: number,
) {
  const withoutDup = edges.filter(
    (e) => !(e.from === newEdge.from && e.to === targetId),
  );
  if (insertIndex === undefined || insertIndex < 0)
    return [...withoutDup, newEdge];

  const targetIndices: number[] = [];
  withoutDup.forEach((edge, idx) => {
    if (edge.to === targetId) targetIndices.push(idx);
  });
  if (!targetIndices.length || insertIndex >= targetIndices.length)
    return [...withoutDup, newEdge];

  const at = targetIndices[insertIndex];
  const next = [...withoutDup];
  next.splice(at, 0, newEdge);
  return next;
}

function findOrMakeCharacterNode(
  project: Project,
  nodes: PromptGraphNode[],
  character: CharacterReference,
  near?: PromptGraphNode,
): { node: Extract<PromptGraphNode, { kind: "reference" }>; created: boolean } {
  const existing = nodes.find(
    (node): node is Extract<PromptGraphNode, { kind: "reference" }> =>
      node.kind === "reference" &&
      node.source.kind === "character" &&
      node.source.character.id === character.id,
  );
  if (existing) return { node: existing, created: false };
  const at = graphInsertionPoint(
    project,
    nodes,
    near ? { x: near.x - graphCardSize.width - 56, y: near.y + 180 } : undefined,
  );
  return {
    node: {
      ...createGraphNode("reference", at.x, at.y),
      label: (character.name || character.id).slice(0, 200),
      source: { kind: "character", character },
    },
    created: true,
  };
}

/** Attach a character card into a puzzle group (optionally at a specific index & image zone target). */
export function attachCharacterToPuzzleGroup(
  groupId: string,
  character: CharacterReference,
  options: { replaceTarget?: string; insertIndex?: number } = {},
) {
  const { project } = useStore.getState();
  return updatePromptGraph((graph) => {
    const group = graph.nodes.find((n) => n.id === groupId);
    if (!group || (group.kind !== "transform" && group.kind !== "combine"))
      return graph;
    const { node: charNode, created } = findOrMakeCharacterNode(
      project,
      graph.nodes,
      character,
      group,
    );
    const nodes = created ? [...graph.nodes, charNode] : graph.nodes;
    const existingEdge = graph.edges.find(
      (e) => e.from === charNode.id && e.to === groupId,
    );
    const edge: PromptGraph["edges"][number] = {
      from: charNode.id,
      to: groupId,
      purpose: "identity",
      replaceTarget:
        options.replaceTarget !== undefined
          ? options.replaceTarget || undefined
          : existingEdge?.replaceTarget,
    };
    const edges = insertEdgeAtOrder(
      graph.edges,
      groupId,
      edge,
      options.insertIndex,
    );
    return { nodes, edges };
  });
}

/** Attach an entire saved character group pack into a target puzzle group in ONE atomic undo step! */
export function attachCharacterGroupToPuzzleGroup(
  groupId: string,
  members: GraphCharacterGroupMember[],
  options: { forcedTarget?: string; insertIndex?: number } = {},
) {
  if (!members.length) return false;
  const { project } = useStore.getState();
  return updatePromptGraph((graph) => {
    const group = graph.nodes.find((n) => n.id === groupId);
    if (!group || (group.kind !== "transform" && group.kind !== "combine"))
      return graph;
    let nodes = [...graph.nodes];
    let edges = [...graph.edges];
    let cursor = options.insertIndex;
    for (const member of members) {
      const { node: charNode, created } = findOrMakeCharacterNode(
        project,
        nodes,
        member.character,
        group,
      );
      if (created) nodes = [...nodes, charNode];
      const existing = edges.find(
        (e) => e.from === charNode.id && e.to === groupId,
      );
      const replaceTarget =
        options.forcedTarget ||
        member.replaceTarget ||
        existing?.replaceTarget ||
        undefined;
      edges = insertEdgeAtOrder(
        edges,
        groupId,
        {
          from: charNode.id,
          to: groupId,
          purpose: "identity",
          replaceTarget,
        },
        cursor,
      );
      if (cursor !== undefined && cursor >= 0) cursor++;
    }
    return { nodes, edges };
  });
}

/** Drop a saved character group pack directly onto an image board to spawn a new parallel group pre-loaded with all members! */
export function attachCharacterGroupAsParallel(
  imageNodeId: string,
  preset: GraphCharacterGroup,
): string | null {
  const { project } = useStore.getState();
  const graph = project.promptGraph;
  const imageNode = graph.nodes.find((n) => n.id === imageNodeId);
  if (!imageNode || !preset.members.length) return null;
  const existingCount = graph.edges.filter(
    (e) => e.from === imageNodeId,
  ).length;
  const at = graphInsertionPoint(project, graph.nodes, {
    x: imageNode.x + graphCardSize.width + 72,
    y: imageNode.y + existingCount * (graphCardSize.height + 28),
  });
  const group = {
    ...createGraphNode("transform", at.x, at.y),
    label: preset.name.slice(0, 200),
    role: "replacement" as const,
    anchorId: imageNodeId,
  };
  let nodes: PromptGraphNode[] = [...graph.nodes, group];
  const edges: PromptGraph["edges"] = [
    ...graph.edges,
    { from: imageNodeId, to: group.id },
  ];
  for (const member of preset.members) {
    const { node: charNode, created } = findOrMakeCharacterNode(
      project,
      nodes,
      member.character,
      group,
    );
    if (created) nodes = [...nodes, charNode];
    if (!edges.some((e) => e.from === charNode.id && e.to === group.id)) {
      edges.push({
        from: charNode.id,
        to: group.id,
        purpose: "identity",
        replaceTarget: member.replaceTarget || undefined,
      });
    }
  }
  const ok = updatePromptGraph(() => ({ nodes, edges }));
  return ok ? group.id : null;
}

/** Move, reorder, or Alt-copy an existing character edge within or across puzzle groups in ONE undo step! */
export function moveOrCopyCharacterBetweenGroups(
  fromGroupId: string,
  sourceNodeId: string,
  toGroupId: string,
  options: { insertIndex?: number; replaceTarget?: string; copy?: boolean } = {},
) {
  return updatePromptGraph((graph) => {
    const oldEdge = graph.edges.find(
      (e) => e.from === sourceNodeId && e.to === fromGroupId,
    );
    if (!oldEdge) return graph;
    let edges = options.copy
      ? [...graph.edges]
      : graph.edges.filter(
          (e) => !(e.from === sourceNodeId && e.to === fromGroupId),
        );
    const nextEdge: PromptGraph["edges"][number] = {
      ...oldEdge,
      to: toGroupId,
      purpose: "identity",
      replaceTarget:
        options.replaceTarget !== undefined
          ? options.replaceTarget || undefined
          : oldEdge.replaceTarget,
    };
    edges = insertEdgeAtOrder(edges, toGroupId, nextEdge, options.insertIndex);
    return { ...graph, edges };
  });
}

export function setPuzzleEdgeTarget(
  groupId: string,
  fromId: string,
  replaceTarget: string,
) {
  return updatePromptGraph((graph) => ({
    ...graph,
    edges: graph.edges.map((edge) =>
      edge.from === fromId && edge.to === groupId
        ? { ...edge, replaceTarget: replaceTarget.trim() || undefined }
        : edge,
    ),
  }));
}

/** Attach an image from Library into a group's reference slot as a clean [refImage -> extractorTransform(role) -> group] chain. */
export function attachReferenceImageToPuzzleGroup(
  groupId: string,
  asset: Asset,
  role: GraphRole = "clothes",
) {
  const { project } = useStore.getState();
  const graph = project.promptGraph;
  const group = graph.nodes.find((n) => n.id === groupId);
  if (!group || (group.kind !== "transform" && group.kind !== "combine"))
    return false;
  const extraAsset = ensureAssetRegistered(project, asset);
  const refPos = graphInsertionPoint(project, graph.nodes, {
    x: group.x - graphCardSize.width - 72,
    y: group.y + 220,
  });
  const refNode = {
    ...createGraphNode("reference", refPos.x, refPos.y),
    label: asset.name.slice(0, 200),
    source: { kind: "image" as const, assetId: asset.id },
  };
  const extPos = graphInsertionPoint(project, [...graph.nodes, refNode], {
    x: refPos.x + graphCardSize.width + 48,
    y: refPos.y,
  });
  const extractor = {
    ...createGraphNode("transform", extPos.x, extPos.y),
    label: asset.name.slice(0, 200),
    role,
  };
  const next: PromptGraph = {
    nodes: [...graph.nodes, refNode, extractor],
    edges: [
      ...graph.edges,
      { from: refNode.id, to: extractor.id },
      { from: extractor.id, to: groupId, purpose: "context" },
    ],
  };
  return commitWithOptionalAsset(project, extraAsset, next);
}

export function setPuzzleReferenceRole(nodeId: string, role: GraphRole) {
  return updatePromptGraph((graph) => ({
    ...graph,
    nodes: graph.nodes.map((node) =>
      node.id === nodeId && node.kind === "transform"
        ? { ...node, role }
        : node,
    ),
  }));
}

export function attachTextToPuzzleGroup(
  groupId: string,
  text: string,
  label = "补充条件",
) {
  const { project } = useStore.getState();
  return updatePromptGraph((graph) => {
    const group = graph.nodes.find((n) => n.id === groupId);
    if (!group) return graph;
    const at = graphInsertionPoint(project, graph.nodes, {
      x: group.x - graphCardSize.width - 56,
      y: group.y + 240,
    });
    const refNode = {
      ...createGraphNode("reference", at.x, at.y),
      label: label.slice(0, 200),
      source: { kind: "text" as const, text },
    };
    return {
      nodes: [...graph.nodes, refNode],
      edges: [
        ...graph.edges,
        { from: refNode.id, to: groupId, purpose: "context" },
      ],
    };
  });
}

export function applyInstructionPresetToPuzzleGroup(
  groupId: string,
  preset: GraphInstructionPreset,
) {
  return updatePromptGraph((graph) => ({
    ...graph,
    nodes: graph.nodes.map((node) => {
      if (
        node.id !== groupId ||
        (node.kind !== "transform" && node.kind !== "combine")
      )
        return node;
      try {
        return {
          ...node,
          instruction: applyGraphInstructionPreset(
            node.instruction,
            preset,
            true,
          ),
        };
      } catch (e) {
        useStore
          .getState()
          .notify(e instanceof Error ? e.message : String(e));
        return node;
      }
    }),
  }));
}

export function applyNodePresetToPuzzleGroup(
  groupId: string,
  preset: GraphNodePreset,
) {
  return updatePromptGraph((graph) => ({
    ...graph,
    nodes: graph.nodes.map((node) =>
      node.id === groupId &&
      (node.kind === "transform" || node.kind === "combine")
        ? applyGraphNodePreset(node, preset)
        : node,
    ),
  }));
}

export function detachSourceFromPuzzleGroup(
  groupId: string,
  fromId: string,
  cleanupHelper = true,
) {
  return updatePromptGraph((graph) => {
    const remainingEdges = graph.edges.filter(
      (edge) => !(edge.from === fromId && edge.to === groupId),
    );
    if (!cleanupHelper) return { ...graph, edges: remainingEdges };
    // Clean up orphaned single-use helper reference extractors so graph stays tidy!
    const fromNode = graph.nodes.find((n) => n.id === fromId);
    const stillUsed = remainingEdges.some((e) => e.from === fromId);
    if (
      fromNode &&
      fromNode.kind === "transform" &&
      isExtractorRole(fromNode.role) &&
      !stillUsed &&
      !fromNode.result &&
      !fromNode.instruction?.trim()
    ) {
      const incoming = remainingEdges.filter((e) => e.to === fromId);
      const dropIds = new Set([fromId]);
      if (incoming.length === 1) {
        const imgId = incoming[0].from;
        const imgUsedElsewhere = remainingEdges.some(
          (e) => e.from === imgId && e.to !== fromId,
        );
        if (!imgUsedElsewhere) dropIds.add(imgId);
      }
      return {
        nodes: graph.nodes.filter((n) => !dropIds.has(n.id)),
        edges: remainingEdges.filter(
          (e) => !dropIds.has(e.from) && !dropIds.has(e.to),
        ),
      };
    }
    return { ...graph, edges: remainingEdges };
  });
}

export function removePuzzleGroup(groupId: string) {
  return updatePromptGraph((graph) => ({
    nodes: graph.nodes.filter((n) => n.id !== groupId),
    edges: graph.edges.filter((e) => e.from !== groupId && e.to !== groupId),
  }));
}

export function ensureGroupGenerationNode(groupId: string): string | null {
  const { project } = useStore.getState();
  const graph = project.promptGraph;
  const existing = graph.edges
    .filter((e) => e.from === groupId)
    .map((e) => graph.nodes.find((n) => n.id === e.to))
    .find((n) => isGenerationNode(n));
  if (existing) return existing.id;
  const group = graph.nodes.find((n) => n.id === groupId);
  if (!group) return null;
  const at = graphInsertionPoint(project, graph.nodes, {
    x: group.x + graphCardSize.width + 72,
    y: group.y,
  });
  const gen = {
    ...createGraphNode("output", at.x, at.y),
    label: `生图 · ${group.label}`.slice(0, 200),
    workflowId: null as string | null,
  };
  const ok = updatePromptGraph((current) => ({
    nodes: [...current.nodes, gen],
    edges: [...current.edges, { from: groupId, to: gen.id }],
  }));
  return ok ? gen.id : null;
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
    if (node.disabled || isGenerationNode(node)) continue;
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

function isNaturalIdentityNode(node: PromptGraphNode | undefined): boolean {
  if (!node) return false;
  if (node.kind === "reference" && node.source.kind === "character") return true;
  if (node.kind === "transform" && node.role === "character") return true;
  return false;
}

/**
 * Directly wire an existing workflow node into a puzzle group without duplicating it,
 * preserving its existing prompt result and live upstream link.
 */
export function attachExistingNodeToPuzzleGroup(
  groupId: string,
  sourceNodeId: string,
  options?: {
    asIdentity?: boolean;
    replaceTarget?: string;
    insertIndex?: number;
  },
): boolean {
  const { project } = useStore.getState();
  const graph = project.promptGraph;
  const source = graph.nodes.find((n) => n.id === sourceNodeId);
  const group = graph.nodes.find((n) => n.id === groupId);
  if (!source || !group) return false;
  if (wouldCreateGraphCycle(graph, sourceNodeId, groupId)) return false;

  const asIdentity =
    options?.asIdentity ?? isNaturalIdentityNode(source);
  const purpose = asIdentity ? ("identity" as const) : ("context" as const);
  const targetText = options?.replaceTarget?.trim() || undefined;

  return updatePromptGraph((current) => {
    const existingEdge = current.edges.find(
      (e) => e.from === sourceNodeId && e.to === groupId,
    );
    if (existingEdge) {
      return {
        ...current,
        edges: current.edges.map((e) =>
          e === existingEdge
            ? {
                ...e,
                purpose,
                replaceTarget: asIdentity
                  ? targetText ?? e.replaceTarget
                  : undefined,
              }
            : e,
        ),
      };
    }

    const newEdge = {
      from: sourceNodeId,
      to: groupId,
      purpose,
      replaceTarget: asIdentity ? targetText : undefined,
    };

    if (options?.insertIndex === undefined) {
      return { ...current, edges: [...current.edges, newEdge] };
    }

    // Splice at requested visual slot index among edges entering groupId
    const edges = [...current.edges];
    const incomingPositions: number[] = [];
    for (let i = 0; i < edges.length; i++) {
      if (edges[i].to === groupId) incomingPositions.push(i);
    }
    const anchorPos = incomingPositions[options.insertIndex];
    if (anchorPos === undefined) {
      edges.push(newEdge);
    } else {
      edges.splice(anchorPos, 0, newEdge);
    }
    return { ...current, edges };
  });
}

/**
 * Batch-apply a single existing workflow node to multiple puzzle groups in ONE atomic undoable step.
 * Returns the number of groups updated.
 */
export function batchApplyNodeToGroups(
  groupIds: string[],
  sourceNodeId: string,
  options?: { asIdentity?: boolean; replaceTarget?: string },
): number {
  const uniqueGroups = [...new Set(groupIds)];
  if (!uniqueGroups.length) return 0;
  let applied = 0;

  const ok = updatePromptGraph((current) => {
    const source = current.nodes.find((n) => n.id === sourceNodeId);
    if (!source) return current;
    const asIdentity = options?.asIdentity ?? isNaturalIdentityNode(source);
    const purpose = asIdentity ? ("identity" as const) : ("context" as const);
    const targetText = options?.replaceTarget?.trim() || undefined;
    const nextEdges = [...current.edges];

    for (const gid of uniqueGroups) {
      const group = current.nodes.find((n) => n.id === gid);
      if (!group || wouldCreateGraphCycle(current, sourceNodeId, gid)) continue;
      const existingIdx = nextEdges.findIndex(
        (e) => e.from === sourceNodeId && e.to === gid,
      );
      if (existingIdx >= 0) {
        if (asIdentity && targetText && nextEdges[existingIdx].replaceTarget !== targetText) {
          nextEdges[existingIdx] = {
            ...nextEdges[existingIdx],
            purpose,
            replaceTarget: targetText,
          };
          applied += 1;
        }
        continue;
      }
      nextEdges.push({
        from: sourceNodeId,
        to: gid,
        purpose,
        replaceTarget: asIdentity ? targetText : undefined,
      });
      applied += 1;
    }

    return applied > 0 ? { ...current, edges: nextEdges } : current;
  });

  return ok ? applied : 0;
}

/**
 * Bulk-replace one workflow source node with another across all matching groups
 * (or a subset of groupIds) in ONE undoable step, preserving replaceTarget & order.
 */
export function batchSwapSourceAcrossGraph(
  oldSourceId: string,
  newSourceId: string,
  groupIds?: string[],
): number {
  if (!oldSourceId || !newSourceId || oldSourceId === newSourceId) return 0;
  const scope = groupIds ? new Set(groupIds) : null;
  let swapped = 0;

  const ok = updatePromptGraph((current) => {
    const newSource = current.nodes.find((n) => n.id === newSourceId);
    if (!newSource) return current;
    const nextEdges: PromptGraph["edges"] = [];

    for (const edge of current.edges) {
      const inScope = !scope || scope.has(edge.to);
      if (
        edge.from === oldSourceId &&
        inScope &&
        !wouldCreateGraphCycle(current, newSourceId, edge.to)
      ) {
        // Avoid duplicate edge if target already receives newSourceId
        const alreadyWired =
          current.edges.some(
            (other) => other !== edge && other.from === newSourceId && other.to === edge.to,
          ) ||
          nextEdges.some(
            (other) => other.from === newSourceId && other.to === edge.to,
          );
        swapped += 1;
        if (!alreadyWired) {
          nextEdges.push({ ...edge, from: newSourceId });
        }
      } else {
        nextEdges.push(edge);
      }
    }

    return swapped > 0 ? { ...current, edges: nextEdges } : current;
  });

  return ok ? swapped : 0;
}

/**
 * Sync the active group's references & extra instruction (or characters) to every other
 * parallel group on the same image board in ONE atomic undoable step.
 */
export function batchSyncGroupSetupToBoard(
  sourceGroupId: string,
  boardImageNodeId: string,
  mode: "refs-and-instruction" | "characters",
): number {
  const { project } = useStore.getState();
  const projection = projectPuzzleWorkspace(project);
  const board = projection.boards.find(
    (b) => b.imageNode.id === boardImageNodeId,
  );
  if (!board) return 0;
  const sourceGroup = board.groups.find((g) => g.id === sourceGroupId);
  if (!sourceGroup) return 0;
  const siblings = board.groups.filter((g) => g.id !== sourceGroupId);
  if (!siblings.length) return 0;

  let touched = 0;
  const ok = updatePromptGraph((current) => {
    const sourceNode = current.nodes.find((n) => n.id === sourceGroupId);
    if (!sourceNode || sourceNode.kind === "reference") return current;
    const siblingIds = new Set(siblings.map((g) => g.id));
    const nextEdges = [...current.edges];

    for (const sib of siblings) {
      if (mode === "refs-and-instruction") {
        for (const ref of sourceGroup.references) {
          if (wouldCreateGraphCycle(current, ref.edgeFrom, sib.id)) continue;
          const exists = nextEdges.some(
            (e) => e.from === ref.edgeFrom && e.to === sib.id,
          );
          if (!exists) {
            nextEdges.push({
              from: ref.edgeFrom,
              to: sib.id,
              purpose: "context",
            });
          }
        }
      } else {
        for (const ch of sourceGroup.characters) {
          if (wouldCreateGraphCycle(current, ch.edgeFrom, sib.id)) continue;
          const exists = nextEdges.some(
            (e) => e.from === ch.edgeFrom && e.to === sib.id,
          );
          if (!exists) {
            nextEdges.push({
              from: ch.edgeFrom,
              to: sib.id,
              purpose: "identity",
              replaceTarget: ch.replaceTarget || undefined,
            });
          }
        }
      }
      touched += 1;
    }

    const nextNodes =
      mode === "refs-and-instruction" &&
      (sourceNode.kind === "transform" || sourceNode.kind === "combine")
        ? current.nodes.map((node) =>
            siblingIds.has(node.id) &&
            (node.kind === "transform" || node.kind === "combine")
              ? { ...node, instruction: sourceNode.instruction }
              : node,
          )
        : current.nodes;

    return { nodes: nextNodes, edges: nextEdges };
  });

  return ok ? touched : 0;
}

/**
 * Clone one tuned puzzle group (characters + targets + refs + instruction) onto EVERY OTHER
 * board on the stage filmstrip in ONE atomic undoable step.
 */
export function batchCloneGroupToAllBoards(sourceGroupId: string): number {
  const { project } = useStore.getState();
  const projection = projectPuzzleWorkspace(project);
  const sourceBoard = projection.boards.find((b) =>
    b.groups.some((g) => g.id === sourceGroupId),
  );
  if (!sourceBoard) return 0;
  const targetBoards = projection.boards.filter(
    (b) => b.imageNode.id !== sourceBoard.imageNode.id,
  );
  if (!targetBoards.length) return 0;

  let cloned = 0;
  const ok = updatePromptGraph((current) => {
    const sourceNode = current.nodes.find((n) => n.id === sourceGroupId);
    if (
      !sourceNode ||
      (sourceNode.kind !== "transform" && sourceNode.kind !== "combine")
    )
      return current;
    const sourceEdges = current.edges.filter(
      (e) => e.to === sourceGroupId && e.from !== sourceBoard.imageNode.id,
    );
    const extraNodes: PromptGraphNode[] = [];
    const extraEdges: PromptGraph["edges"] = [];
    const allNodes = [...current.nodes];

    for (const board of targetBoards) {
      const imgNode = board.imageNode;
      const at = graphInsertionPoint(project, [...allNodes, ...extraNodes], {
        x: imgNode.x + graphCardSize.width + 72,
        y: imgNode.y + board.groups.length * 140,
      });
      const cloneNode =
        sourceNode.kind === "transform"
          ? {
              ...createGraphNode("transform", at.x, at.y),
              label: `${sourceNode.label} (批量复用)`.slice(0, 200),
              role: sourceNode.role,
              instruction: sourceNode.instruction,
              anchorId:
                sourceNode.role === "replacement" ? imgNode.id : undefined,
              promptOptions: sourceNode.promptOptions,
            }
          : {
              ...createGraphNode("combine", at.x, at.y),
              label: `${sourceNode.label} (批量复用)`.slice(0, 200),
              instruction: sourceNode.instruction,
              promptOptions: sourceNode.promptOptions,
            };
      extraNodes.push(cloneNode);
      extraEdges.push({ from: imgNode.id, to: cloneNode.id });
      for (const edge of sourceEdges) {
        if (edge.from === imgNode.id) continue;
        extraEdges.push({
          from: edge.from,
          to: cloneNode.id,
          purpose: edge.purpose,
          replaceTarget: edge.replaceTarget,
        });
      }
      cloned += 1;
    }

    return {
      nodes: [...current.nodes, ...extraNodes],
      edges: [...current.edges, ...extraEdges],
    };
  });

  return ok ? cloned : 0;
}
