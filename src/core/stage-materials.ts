import { type Asset, type Material, type Project } from "../../shared/model";
import {
  createGraphNode,
  characterEvidenceText,
  edgeSlot,
  graphProblem,
  type GraphRole,
  type PromptGraph,
  type PromptGraphNode,
} from "../../shared/prompt-graph";
import { useAssetPreferences } from "./asset-preferences";
import { useStore } from "./store";
import { graphInsertionPoint } from "./workbench-view";
import {
  dressNewCharacters,
  collectReusableGraphNodes,
  batchSwapSourceAcrossGraph,
  projectPuzzleWorkspace,
  type PuzzleGroup,
  wouldCreateGraphCycle,
} from "./graph-puzzle";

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
      characterThumb: n.kind === "reference" && n.source.kind === "character" ? n.source.character.thumb : undefined,
      live: n,
      usage: r.usageCount,
    };
  });
}
/** Character presets have no canvas node until attached. Keep member targets in a portable recipe. */
export function presetCard(
  payload: Extract<
    import("./workbench-drop").ResourcePayload,
    { kind: "character" | "character-group" }
  >,
): Card {
  if (payload.kind === "character") {
    const { character } = payload;
    return {
      ...newMaterial(),
      name: character.name || character.id,
      categories: [slots.character],
      text: characterEvidenceText(character),
      characterThumb: character.thumb,
    };
  }
  const { group } = payload;
  const root = {
    ...createGraphNode("combine", 400, 0),
    id: "group",
    label: group.name,
  };
  const members = group.members.map(({ character }, index) => ({
    ...createGraphNode("reference", 0, index * 160),
    id: "member-" + index,
    label: character.name || character.id,
    source: { kind: "character" as const, character },
  }));
  return {
    ...newMaterial(),
    name: group.name,
    categories: ["组合"],
    recipe: {
      groupId: root.id,
      node: {
        nodes: [root, ...members],
        edges: members.map((n, index) => ({
          from: n.id,
          to: root.id,
          purpose: "identity",
          slot: "character",
          replaceTarget: group.members[index].replaceTarget,
        })),
      },
    },
  };
}
export function cardSlot(card: Card): Slot {
  return slotKeys.find((k) => card.categories.includes(slots[k])) ?? "free";
}
export function storeCard(
  c: Card,
  asset?: Asset,
  copy = false,
  sync?: string[],
) {
  const s = useStore.getState(),
    p = s.project;
  const { live, assets, usage, ...m } = c;
  const fresh = (assets ?? [])
    .concat(
      asset && !(assets ?? []).some((a) => a.id === asset.id)
        ? [{ ...asset, inLibrary: false }]
        : [],
    )
    .filter((a) => !p.assets.some((x) => x.id === a.id));
  const add = fresh.length
    ? [{ kind: "add" as const, assets: fresh, nodes: [] }]
    : [];
  if (live && !copy) {
    const nodes = p.promptGraph.nodes.map((n) =>
      n.id !== live.id
        ? n
        : {
            ...n,
            label: m.name,
            coverAssetId: m.assetId,
            categories: m.categories,
            starred: m.starred,
            ...(n.kind === "reference" && n.source.kind === "image"
              ? { materialText: m.text || undefined }
              : {}),
            ...(n.kind === "reference" && n.source.kind === "text"
              ? {
                  useCoverAsInput:
                    !!m.assetId && (m.imageInput || !m.text.trim()),
                }
              : {}),
            ...(n.kind === "reference" && n.source.kind === "text"
              ? { source: { kind: "text" as const, text: m.text } }
              : {}),
          },
    );
    return s.batch([
      ...add,
      { kind: "prompt-graph", graph: { ...p.promptGraph, nodes } },
    ]);
  }
  const card = {
    ...m,
    updated: Date.now(),
    id: copy ? crypto.randomUUID() : m.id,
  };
  return s.batch([
    ...add,
    {
      kind: "materials",
      materials: [card, ...p.materials.filter((a) => a.id !== card.id)],
    },
    ...(sync
      ? [{ kind: "prompt-graph" as const, graph: syncedGraph(card, sync) }]
      : []),
  ]);
}
function frozen(card: Card, n: PromptGraphNode): PromptGraphNode {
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
export function swapForCard(fromId: string, c: Card, targets?: string[]) {
  if (c.recipe) return 0;
  if (c.live) return batchSwapSourceAcrossGraph(fromId, c.id, targets);
  const p = useStore.getState().project;
  const pos = graphInsertionPoint(p, p.promptGraph.nodes);
  const node = frozen(c, createGraphNode("reference", pos.x, pos.y));
  const asset = c.assets?.find(
    (a) => a.id === c.assetId && !p.assets.some((x) => x.id === a.id),
  );
  return batchSwapSourceAcrossGraph(fromId, node.id, targets, { node, asset });
}
function syncedGraph(card: Card, groupIds: string[]) {
  const s = useStore.getState(),
    p = s.project;
  const g = structuredClone(p.promptGraph);
  for (const n of [...g.nodes]) {
    if (n.materialId !== card.id) continue;
    const links = g.edges.filter((e) => e.from === n.id);
    const wanted = links.filter((e) => groupIds.includes(e.to));
    if (!wanted.length) continue;
    const next = frozen(card, n);
    if (wanted.length === links.length) g.nodes[g.nodes.indexOf(n)] = next;
    else {
      next.id = crypto.randomUUID();
      Object.assign(next, graphInsertionPoint(p, g.nodes));
      g.nodes.push(next);
      for (const e of wanted) {
        e.from = next.id;
        for (const ref of g.edges)
          if (ref.to === e.to && ref.forPerson === n.id)
            ref.forPerson = next.id;
      }
    }
  }
  return g;
}
export function attachCards(
  cards: Card[],
  targets: string[],
  slot?: Slot,
  target?: string,
  extract = false,
  onUsed?: (card: Card, role: Slot) => void,
) {
  const s = useStore.getState(),
    p = s.project;
  const g = structuredClone(p.promptGraph);
  const materials = structuredClone(p.materials);
  const assets = new Map<string, Asset>();
  let count = 0;
  const applied = new Map<Card, Slot>();
  for (const card of cards) {
    if (card.recipe) continue;
    const role = slot ?? cardSlot(card),
      category = slots[role];
    const record = materials.find((m) => m.id === card.id);
    const live = card.live && g.nodes.find((n) => n.id === card.live!.id);
    if (!live && !card.text.trim() && !card.assetId) continue;
    if (card.live && !live) continue;
    for (const a of card.assets ?? [])
      if (!p.assets.some((x) => x.id === a.id))
        assets.set(
          a.id,
          useAssetPreferences.getState().autoArchiveNodeImages
            ? a
            : { ...a, inLibrary: false },
        );
    let used = record ?? live;
    if (
      !used &&
      card.assets?.length &&
      (card.id === card.assetId || card.id.startsWith("variant-"))
    ) {
      const { assets: _, ...m } = card;
      materials.unshift(m);
      used = m;
    }
    let source = live;
    if (!source) {
      source = g.nodes.find(
        (n) =>
          n.materialId === card.id &&
          n.kind === "reference" &&
          n.coverAssetId === card.assetId &&
          (n.source.kind === "text"
            ? n.source.text === card.text && !card.imageInput
            : n.source.kind === "image" &&
              n.source.assetId === card.assetId &&
              (n.materialText ?? "") === card.text &&
              (card.imageInput || !card.text)),
      );
    }
    for (const id of targets) {
      const group = g.nodes.find((n) => n.id === id);
      if (!group || (group.kind !== "combine" && group.kind !== "transform"))
        continue;
      if (!live && !extract) {
        const linked = g.edges.find(
          (e) =>
            e.to === id &&
            edgeSlot(g, e) === role &&
            g.nodes.find((n) => n.id === e.from)?.materialId === card.id,
        );
        if (linked) {
          if (
            target &&
            role === "character" &&
            target !== linked.replaceTarget
          ) {
            linked.replaceTarget = target;
            linked.point = undefined;
            count++;
            applied.set(card, role);
          }
          continue;
        }
      }
      if (!source) {
        const pos = graphInsertionPoint(p, g.nodes);
        source = frozen(card, createGraphNode("reference", pos.x, pos.y));
        g.nodes.push(source);
      }
      if (wouldCreateGraphCycle(g, source.id, id)) continue;
      let input = source;
      if (
        extract &&
        card.assetId &&
        input.kind === "reference" &&
        (input.source.kind === "image" || input.useCoverAsInput)
      ) {
        const { model, wd14 } =
          group.promptOptions ?? p.workspace.graphPromptDefaults ?? {};
        const promptOptions = {
          model,
          wd14,
          skill: "caption" as const,
        };
        let prepared = g.nodes.find(
          (n) =>
            n.kind === "transform" &&
            n.id !== id &&
            !n.taskNote &&
            n.promptOptions?.model === model &&
            n.promptOptions?.wd14 === wd14 &&
            n.promptOptions?.skill === "caption" &&
            n.role === role &&
            !n.disabled &&
            !n.manual &&
            !n.instruction &&
            g.edges.some((e) => e.from === source!.id && e.to === n.id) &&
            g.edges.filter((e) => e.to === n.id).length === 1 &&
            g.edges.some((e) => e.from === n.id && e.slot === role),
        );
        if (!prepared) {
          const pos = graphInsertionPoint(p, g.nodes);
          prepared = {
            ...createGraphNode("transform", pos.x, pos.y),
            role,
            promptOptions,
            label: category + " · " + card.name.slice(0, 170),
          };
          g.nodes.push(prepared);
          g.edges.push({ from: source.id, to: prepared.id });
        }
        input = prepared;
      }
      const existing = g.edges.find((e) => e.from === input.id && e.to === id);
      if (existing) {
        if (!existing.purpose && !existing.slot) continue;
        if (edgeSlot(g, existing) === role) {
          if (!target || existing.replaceTarget === target) continue;
          existing.replaceTarget = target;
          existing.point = undefined;
          count++;
          applied.set(card, role);
          continue;
        }
        // One edge per pair. A second use gets a separate frozen source.
        if (input.kind !== "reference") continue;
        input = {
          ...input,
          ...graphInsertionPoint(p, g.nodes),
          id: crypto.randomUUID(),
        };
        g.nodes.push(input);
      }
      g.edges.push({
        from: input.id,
        to: id,
        purpose: role === "character" ? "identity" : "context",
        slot: role,
        replaceTarget: role === "character" ? target : undefined,
      });
      if (used)
        used.categories = [...new Set([...(used.categories ?? []), category])];
      count++;
      applied.set(card, role);
    }
  }
  if (!count) {
    s.notify("未添加，请检查是否重复、引用自身或未选择方案");
    return false;
  }
  Object.assign(g, dressNewCharacters(p, g, p.promptGraph));
  const problem = graphProblem(g);
  if (problem) {
    s.notify(problem);
    return false;
  }
  const ok = s.batch([
    ...(assets.size
      ? [{ kind: "add" as const, assets: [...assets.values()], nodes: [] }]
      : []),
    { kind: "materials", materials },
    { kind: "prompt-graph", graph: g },
  ]);
  if (ok) applied.forEach((role, card) => onUsed?.(card, role));
  return ok;
}
export function recipeOf(p: Project, group: PuzzleGroup): Material {
  const g = p.promptGraph;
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
    recipe: { groupId: group.id, node },
  };
}
export function applyRecipe(
  card: Card,
  targetBoardId?: string,
  replace?: string,
) {
  const boardId = targetBoardId ?? crypto.randomUUID();
  if (!card.recipe) return;
  const s = useStore.getState(),
    p = s.project;
  const board = projectPuzzleWorkspace(p).boards.find(
    (b) => b.imageNode.id === boardId,
  );
  if (targetBoardId && !board) return;
  const { node: g, groupId } = card.recipe;
  const ids = new Map(
    g.nodes.map((n) => [n.id, crypto.randomUUID() as string]),
  );
  const graph = structuredClone(p.promptGraph);
  if (replace) {
    if (!board?.groups.some((v) => v.id === replace)) return;
    ids.set(groupId, replace);
    graph.nodes = graph.nodes.filter((n) => n.id !== replace);
    graph.edges = graph.edges.filter((e) => e.to !== replace);
  }
  const blank =
    !board || board.groups.some((g) => g.node.blankBoardId === boardId);
  // Reuse detached snapshots on repeated preset changes. Never merge two
  // distinct roles or remove a user's node just because the values match.
  const reused = new Set<string>();
  const snapshot = ({ id, x, y, ...data }: PromptGraphNode) =>
    JSON.stringify(data);
  for (const n of g.nodes) {
    if (replace && n.kind === "reference") {
      const match = graph.nodes.find(
        (v) =>
          v.kind === "reference" &&
          !reused.has(v.id) &&
          !graph.edges.some((e) => e.from === v.id || e.to === v.id) &&
          snapshot(n) === snapshot(v),
      );
      if (match) {
        ids.set(n.id, match.id);
        reused.add(match.id);
        continue;
      }
    }
    const next = {
      ...n,
      id: ids.get(n.id)!,
      ...graphInsertionPoint(p, graph.nodes),
    };
    if (next.kind === "transform") {
      next.anchorId =
        n.id === groupId
          ? blank
            ? undefined
            : boardId
          : ids.get(next.anchorId ?? "");
      next.identityId = ids.get(next.identityId ?? "");
      if (blank && n.id === groupId) next.role = "free";
    }
    if (
      n.id === groupId &&
      (next.kind === "combine" || next.kind === "transform")
    )
      next.blankBoardId = blank ? boardId : undefined;
    graph.nodes.push(next);
  }
  for (const e of g.edges)
    graph.edges.push({
      ...e,
      from: ids.get(e.from)!,
      to: ids.get(e.to)!,
      forPerson: ids.get(e.forPerson ?? ""),
    });
  const id = ids.get(groupId)!;
  if (!blank) graph.edges.unshift({ from: boardId, to: id });
  const previous = replace && p.promptGraph.nodes.find((n) => n.id === replace);
  const current = graph.nodes.find((n) => n.id === id);
  if (previous && current) {
    current.x = previous.x;
    current.y = previous.y;
  }
  const assets =
    card.assets?.filter((a) => !p.assets.some((x) => x.id === a.id)) ?? [];
  if (
    s.batch([
      ...(assets.length ? [{ kind: "add" as const, assets, nodes: [] }] : []),
      { kind: "prompt-graph", graph },
    ])
  )
    return { boardId, id };
}
