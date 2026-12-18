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
  edgeSlot,
  edgeMuted,
  graphReplacementWiring,
  type GraphEdge,
  enabledGraphInputs,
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

const isExtractorRole = (role: GraphRole) =>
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
          rep?.problem ??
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
  _project: Project,
  asset: Asset | null,
  graph: PromptGraph,
) {
  const store = useStore.getState();
  const graphCmd = { kind: "prompt-graph" as const, graph };
  if (asset) {
    return store.batch([{ kind: "add", assets: [asset], nodes: [] }, graphCmd]);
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
          taskNote: undefined,
          blankBoardId: undefined,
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
          taskNote: undefined,
          blankBoardId: undefined,
          x: at.x,
          y: at.y,
          label,
          result: undefined,
          manual: undefined,
          lastFailure: undefined,
        };

  const rep =
    source.kind === "transform" && source.role === "replacement"
      ? graphReplacementWiring(graph, source)
      : null;
  const sourceAnchorId =
    rep?.anchor?.id ??
    graph.edges.find(
      (e) =>
        e.to === sourceGroupId &&
        !e.slot &&
        !e.purpose &&
        isGraphImage(graph.nodes.find((n) => n.id === e.from)),
    )?.from;
  const copiedEdges = graph.edges
    .filter(
      (edge) =>
        edge.to === sourceGroupId &&
        edge.from !== sourceAnchorId &&
        edge.from !== targetImageNodeId,
    )
    .map((edge) => ({ ...edge, to: newId, point: undefined }));

  const blank = graph.nodes.some(
    (n) =>
      (n.kind === "transform" || n.kind === "combine") &&
      n.blankBoardId === targetImageNodeId,
  );
  return {
    node: blank
      ? {
          ...clone,
          blankBoardId: targetImageNodeId,
          ...(clone.kind === "transform"
            ? { role: "free" as const, anchorId: undefined }
            : {}),
        }
      : clone,
    edges: blank
      ? copiedEdges
      : [{ from: targetImageNodeId, to: newId }, ...copiedEdges],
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
      !node.materialId &&
      node.source.kind === "image" &&
      node.source.assetId === asset.id,
  );
  if (existing) {
    if (extraAsset) {
      useStore
        .getState()
        .command({ kind: "add", assets: [extraAsset], nodes: [] });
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
      label: role === "free" ? "方案 A" : "方案 A · 换人物",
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
      if (
        node.kind === "reference" &&
        !node.materialId &&
        (node.source.kind === "text" || node.coverAssetId)
      )
        continue;
      if (node.kind !== "reference" && (node.result || node.manual)) continue;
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
  const groups = projectPuzzleWorkspace(project).boards.find(
    (b) => b.imageNode.id === imageNodeId,
  )?.groups;
  if (!groups) return false;
  const blank = groups.some((g) => g.node.blankBoardId === imageNodeId);
  const ids = new Set(groups.map((g) => g.id));
  if (blank) {
    const at = graphInsertionPoint(project, graph.nodes);
    const ref = {
      ...createGraphNode("reference", at.x, at.y),
      id: imageNodeId,
      source: { kind: "image" as const, assetId: asset.id },
      label: asset.name.slice(0, 200),
    };
    return commitWithOptionalAsset(project, extraAsset, {
      nodes: [
        ref,
        ...graph.nodes.map((n) =>
          ids.has(n.id)
            ? { ...n, blankBoardId: undefined, taskNote: undefined, manual: undefined, result: undefined, lastFailure: undefined }
            : n,
        ),
      ],
      edges: [
        ...groups.map((g) => ({ from: ref.id, to: g.id })),
        ...graph.edges,
      ],
    });
  }
  const next: PromptGraph = {
    ...graph,
    edges: graph.edges.map((e) =>
      ids.has(e.to) ? { ...e, point: undefined } : e,
    ),
    nodes: graph.nodes.map((node) =>
      ids.has(node.id)
        ? { ...node, taskNote: undefined, manual: undefined, result: undefined, lastFailure: undefined }
        : node.id === imageNodeId && node.kind === "reference"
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

export function addBlankGroup(boardId: string = crypto.randomUUID()) {
  const { project } = useStore.getState();
  const pos = graphInsertionPoint(project, project.promptGraph.nodes);
  const group = {
    ...createGraphNode("combine", pos.x, pos.y),
    label: "自由组合",
    blankBoardId: boardId,
  };
  const ok = updatePromptGraph((g) => ({ ...g, nodes: [...g.nodes, group] }));
  return { boardId, groupId: ok ? group.id : "" };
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
  if (!imageNode) {
    if (
      !graph.nodes.some(
        (n) =>
          (n.kind === "combine" || n.kind === "transform") &&
          n.blankBoardId === imageNodeId,
      )
    )
      return null;
    return addBlankGroup(imageNodeId).groupId;
  }
  const existingCount = graph.edges.filter(
    (e) => e.from === imageNodeId,
  ).length;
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
  const targetImage =
    graph.nodes.find((n) => n.id === targetImageNodeId) ??
    projectPuzzleWorkspace(project).boards.find(
      (b) => b.imageNode.id === targetImageNodeId,
    )?.imageNode;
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

export function dressNewCharacters(p:Project,g:PromptGraph,previous:PromptGraph){
 if(typeof localStorage==="undefined"||localStorage.getItem("stage.dress")!=="1")return g;
 const nodes=[...g.nodes],edges=[...g.edges];
 for(const e of g.edges){
 if(e.purpose!=="identity"||previous.edges.some(v=>v.to===e.to&&v.from===e.from)||edges.some(v=>v.to===e.to&&v.forPerson===e.from&&v.slot==="clothes"))continue;
 const source=nodes.find(n=>n.id===e.from);
 if(!source||isGenerationNode(source))continue;
 const copy={...source,id:crypto.randomUUID(),...graphInsertionPoint(p,nodes)};
 nodes.push(copy);
 if(source.kind!=="reference")for(const link of g.edges.filter(v=>v.to===source.id))edges.push({...link,to:copy.id});
 edges.push({from:copy.id,to:e.to,purpose:"context",slot:"clothes",autoDress:true,forPerson:e.from})
 }
 return {nodes,edges}
}
function insertEdgeAtOrder(
  edges: PromptGraph["edges"],
  targetId: string,
  newEdge: PromptGraph["edges"][number],
  insertIndex?: number,
) {
  // Adding the same character again (including from a saved cast) must
  // respect the switch and any still-applicable pin in the receiving group.
  const existing = edges.find(
    (e) => e.from === newEdge.from && e.to === targetId,
  );
  if (existing) {
    newEdge = {
      ...newEdge,
      muted: existing.muted,
      solo: existing.solo,
      point: newEdge.point ?? (existing.replaceTarget === newEdge.replaceTarget
        ? existing.point
        : undefined),
    };
  }
  const withoutDup = edges.filter((e) => e !== existing);
  if (insertIndex === undefined || insertIndex < 0)
    return [...withoutDup, newEdge];

  const targetIndices: number[] = [];
  withoutDup.forEach((edge, idx) => {
    if (
      edge.to === targetId &&
      (newEdge.purpose !== "identity" ||
        edge.purpose === "identity" ||
        edge.slot === "character")
    )
      targetIndices.push(idx);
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
    near
      ? { x: near.x - graphCardSize.width - 56, y: near.y + 180 }
      : undefined,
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
    return dressNewCharacters(project,{nodes,edges},graph);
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
    return dressNewCharacters(project,{nodes,edges},graph);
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
  if (!preset.members.length) return null;
  if (!imageNode) {
    const id = addPuzzleParallelGroup(imageNodeId, "free", preset.name);
    if (id && attachCharacterGroupToPuzzleGroup(id, preset.members)) return id;
    return null;
  }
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
  const ok = updatePromptGraph(() => dressNewCharacters(project,{ nodes, edges },graph));
  return ok ? group.id : null;
}

/** Move, reorder, or Alt-copy an existing character edge within or across puzzle groups in ONE undo step! */
export function moveOrCopyCharacterBetweenGroups(
  fromGroupId: string,
  sourceNodeId: string,
  toGroupId: string,
  options: {
    insertIndex?: number;
    replaceTarget?: string;
    copy?: boolean;
  } = {},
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
      solo: fromGroupId === toGroupId ? oldEdge.solo : undefined,
      point:
        options.replaceTarget !== undefined || fromGroupId !== toGroupId
          ? undefined
          : oldEdge.point,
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
        ? {
            ...edge,
            point: undefined,
            replaceTarget: replaceTarget.trim() || undefined,
          }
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

export function setPuzzleReferenceRole(
  nodeId: string,
  role: GraphRole,
  groupId?: string,
) {
  return updatePromptGraph((graph) => {
    const node = graph.nodes.find((n) => n.id === nodeId);
    if (node?.kind !== "transform" || node.role === role) return graph;
    const shared =
      groupId && graph.edges.some((e) => e.from === nodeId && e.to !== groupId);
    const id = shared ? crypto.randomUUID() : nodeId;
    const replacement = {
      ...node,
      role,
      id,
      manual: undefined,
      result: undefined,
    };
    const edges = graph.edges.map((e) =>
      e.from === nodeId && (!groupId || e.to === groupId)
        ? { ...e, from: id, slot: role }
        : e,
    );
    if (shared) {
      const pos = graphInsertionPoint(useStore.getState().project, graph.nodes);
      edges.push(
        ...graph.edges
          .filter((e) => e.to === nodeId)
          .map((e) => ({ ...e, to: id })),
      );
      return { edges, nodes: [...graph.nodes, { ...replacement, ...pos }] };
    }
    return {
      edges,
      nodes: graph.nodes.map((n) => (n.id === nodeId ? replacement : n)),
    };
  });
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
        useStore.getState().notify(e instanceof Error ? e.message : String(e));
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
        ? applyGraphNodePreset(
            node,
            preset,
            useStore.getState().project.workspace.graphPromptDefaults,
          )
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
    const helpers = new Set(graph.edges.filter(e=>e.to===groupId&&e.autoDress&&e.forPerson===fromId&&e.slot==="clothes").map(e=>e.from));
    const remainingEdges = graph.edges.filter(
      (edge) => !(edge.to===groupId&&(edge.from===fromId||helpers.has(edge.from))),
    );
    if(helpers.size){
     for(const id of helpers)if(remainingEdges.some(e=>e.from===id))helpers.delete(id);
     if(graph.nodes.some(n=>n.id===fromId&&n.materialId)&&!remainingEdges.some(e=>e.to===fromId||e.from===fromId))helpers.add(fromId);
     return {nodes:graph.nodes.filter(n=>!helpers.has(n.id)),edges:remainingEdges.filter(e=>!helpers.has(e.to))}
    }
    const snapshot = graph.nodes.find((n) => n.id === fromId && n.materialId);
    if (
      snapshot &&
      !remainingEdges.some((e) => e.from === fromId || e.to === fromId)
    )
      return {
        nodes: graph.nodes.filter((n) => n !== snapshot),
        edges: remainingEdges,
      };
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
      !fromNode.manual &&
      !fromNode.coverAssetId &&
      !fromNode.taskNote &&
      !fromNode.instruction?.trim()
    ) {
      const incoming = remainingEdges.filter((e) => e.to === fromId);
      const dropIds = new Set([fromId]);
      if (incoming.length === 1) {
        const imgId = incoming[0].from;
        const imgUsedElsewhere = remainingEdges.some(
          (e) => e.from === imgId && e.to !== fromId,
        );
        if (
          !imgUsedElsewhere &&
          isGraphImage(graph.nodes.find((n) => n.id === imgId))
        )
          dropIds.add(imgId);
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
      (!includeDisabled && node.disabled) || (!includeSnapshots && node.materialId) ||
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

function isNaturalIdentityNode(node: PromptGraphNode | undefined): boolean {
  if (!node) return false;
  if (node.kind === "reference" && node.source.kind === "character")
    return true;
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

  const asIdentity = options?.asIdentity ?? isNaturalIdentityNode(source);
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
                  ? (targetText ?? e.replaceTarget)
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
      return dressNewCharacters(project,{ ...current, edges: [...current.edges, newEdge] },current);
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
    return dressNewCharacters(project,{...current,edges},current);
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
        if (
          asIdentity &&
          targetText &&
          nextEdges[existingIdx].replaceTarget !== targetText
        ) {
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

    return applied > 0 ? dressNewCharacters(useStore.getState().project,{ ...current, edges: nextEdges },current) : current;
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
  additional?: { node: PromptGraphNode; asset?: Asset },
): number {
  if (!oldSourceId || !newSourceId || oldSourceId === newSourceId) return 0;
  const scope = groupIds ? new Set(groupIds) : null;
  let swapped = 0;

  const change = (current: PromptGraph) => {
    const newSource = current.nodes.find((n) => n.id === newSourceId);
    if (!newSource) return current;
    const affected = new Set<string>();
    const updates = new Map<
      PromptGraph["edges"][number],
      PromptGraph["edges"][number]
    >();
    const duplicates = new Set<PromptGraph["edges"][number]>();
    for (const edge of current.edges) {
      if (
        edge.from !== oldSourceId ||
        (scope && !scope.has(edge.to)) ||
        wouldCreateGraphCycle(current, newSourceId, edge.to)
      )
        continue;
      const parallel = current.edges.find(
        (e) => e.from === newSourceId && e.to === edge.to,
      );
      if (parallel) {
        if (
          parallel.solo !== edge.solo ||
          parallel.muted !== edge.muted ||
          edgeSlot(current, parallel) !== edgeSlot(current, edge) ||
          (parallel.forPerson &&
            edge.forPerson &&
            parallel.forPerson !== edge.forPerson) ||
          (parallel.replaceTarget &&
            edge.replaceTarget &&
            parallel.replaceTarget !== edge.replaceTarget) ||
          (parallel.point &&
            edge.point &&
            JSON.stringify(parallel.point) !== JSON.stringify(edge.point))
        )
          continue;
        duplicates.add(parallel);
      }
      updates.set(edge, {
        ...edge,
        from: newSourceId,
        ...(parallel
          ? {
              replaceTarget: edge.replaceTarget ?? parallel.replaceTarget,
              point: edge.point ?? parallel.point,
              forPerson: edge.forPerson ?? parallel.forPerson,
            }
          : {}),
      });
      affected.add(edge.to);
    }
    swapped = updates.size;
    if (!swapped) return current;
    const edges = current.edges
      .filter((e) => !duplicates.has(e))
      .map((e) => updates.get(e) ?? e)
      .map((e) =>
        affected.has(e.to) && e.forPerson === oldSourceId
          ? { ...e, forPerson: newSourceId }
          : e,
      );
    const nodes = current.nodes.map((n) =>
      n.kind === "transform" && affected.has(n.id)
        ? {
            ...n,
            anchorId: n.anchorId === oldSourceId ? newSourceId : n.anchorId,
            identityId:
              n.identityId === oldSourceId ? newSourceId : n.identityId,
          }
        : n,
    );
    return { nodes, edges };
  };
  if (additional) {
    const { project } = useStore.getState();
    const graph = change({
      ...project.promptGraph,
      nodes: [...project.promptGraph.nodes, additional.node],
    });
    if (
      !swapped ||
      !commitWithOptionalAsset(project, additional.asset ?? null, graph)
    )
      return 0;
    return swapped;
  }
  const ok = updatePromptGraph(change);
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
              ...current.edges.find(
                (e) => e.from === ref.edgeFrom && e.to === sourceGroupId,
              ),
              from: ref.edgeFrom,
              solo: undefined,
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
              ...current.edges.find(
                (e) => e.from === ch.edgeFrom && e.to === sourceGroupId,
              ),
              from: ch.edgeFrom,
              solo: undefined,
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
      const blank = board.groups.some(
        (g) => g.node.blankBoardId === imgNode.id,
      );
      const at = graphInsertionPoint(project, [...allNodes, ...extraNodes], {
        x: imgNode.x + graphCardSize.width + 72,
        y: imgNode.y + board.groups.length * 140,
      });
      const cloneNode =
        sourceNode.kind === "transform"
          ? {
              ...createGraphNode("transform", at.x, at.y),
              label: `${sourceNode.label} (批量复用)`.slice(0, 200),
              role: blank ? ("free" as const) : sourceNode.role,
              instruction: sourceNode.instruction,
              anchorId:
                !blank && sourceNode.role === "replacement"
                  ? imgNode.id
                  : undefined,
              promptOptions: sourceNode.promptOptions,
            }
          : {
              ...createGraphNode("combine", at.x, at.y),
              label: `${sourceNode.label} (批量复用)`.slice(0, 200),
              instruction: sourceNode.instruction,
              promptOptions: sourceNode.promptOptions,
            };
      extraNodes.push({
        ...cloneNode,
        mutedSlots: sourceNode.mutedSlots,
        ...(blank ? { blankBoardId: imgNode.id } : {}),
      });
      if (!blank) extraEdges.push({ from: imgNode.id, to: cloneNode.id });
      for (const edge of sourceEdges) {
        if (edge.from === imgNode.id) continue;
        extraEdges.push({
          ...edge,
          point: undefined,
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
