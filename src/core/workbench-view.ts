import type { Asset, CharacterReference, Project } from "../../shared/model";
import {
  createGraphNode,
  graphCardDimensions,
  graphCardSize,
  type GraphRole,
  type PromptGraphNode,
} from "../../shared/prompt-graph";
import type { Point } from "../../shared/scene/geometry";
import { useAssetPreferences } from "./asset-preferences";
import { useStore } from "./store";

export const initialGraphViewport = { x: 68, y: 94, zoom: 1 };

export function isWorkflowView(project: Project) {
  return project.workspace.editorView === undefined
    ? Boolean(project.promptGraph.nodes.length || !project.nodes.length)
    : project.workspace.editorView === "workflow";
}

export function graphInsertionPoint(
  project: Project,
  occupied: PromptGraphNode[],
  at?: Point,
  size = {
    width: graphCardSize.width as number,
    height: graphCardSize.height as number,
  },
) {
  const viewport = project.workspace.graphViewport ?? initialGraphViewport;
  const view =
    typeof document !== "undefined"
      ? document.querySelector(".graph-canvas")
      : null;
  const width = view?.clientWidth ?? 900;
  const height = view?.clientHeight ?? 600;
  const origin = at ?? {
    x: (Math.min(106, width / 5) - viewport.x) / viewport.zoom,
    y: (Math.min(104, height / 4) - viewport.y) / viewport.zoom,
  };
  const stepX = size.width + 50,
    stepY = size.height + 32;
  const columns = Math.max(
    1,
    Math.floor((width - 135) / viewport.zoom / stepX),
  );
  for (let index = 0; index <= occupied.length * 4 + 1; index++) {
    const x = origin.x + (index % columns) * stepX;
    const y = origin.y + Math.floor(index / columns) * stepY;
    if (
      occupied.every((node) => {
        const { width, height } = graphCardDimensions(node);
        return (
          x >= node.x + width + 16 ||
          y >= node.y + height + 16 ||
          x + size.width + 16 <= node.x ||
          y + size.height + 16 <= node.y
        );
      })
    )
      return { x, y };
  }
  return {
    x: origin.x,
    y: Math.max(
      origin.y,
      ...occupied.map((node) => node.y + graphCardDimensions(node).height + 16),
    ),
  };
}

export const graphImageEntryEvent = "canvas:offer-graph-images";
export type GraphImageEntry = {
  assets: Asset[];
  at?: Point;
  forceLibrary?: boolean;
};

export function requestGraphImageReferences(
  assets: Asset[],
  at?: Point,
  forceLibrary = false,
) {
  if (!assets.length) return;
  if (
    window.dispatchEvent(
      new CustomEvent<GraphImageEntry>(graphImageEntryEvent, {
        cancelable: true,
        detail: { assets, at, forceLibrary },
      }),
    )
  )
    addGraphImageReferences(assets, at, undefined, forceLibrary);
}

export function addGraphImageReferences(
  assets: Asset[],
  at?: Point,
  role?: GraphRole,
  forceLibrary = false,
) {
  if (!assets.length) return;
  const state = useStore.getState(),
    project = state.project;
  const archive =
    forceLibrary || useAssetPreferences.getState().autoArchiveNodeImages;
  const total = assets.length * (role ? 2 : 1);
  if (
    project.promptGraph.nodes.length + total > 500 ||
    project.promptGraph.edges.length + (role ? assets.length : 0) > 2000
  ) {
    state.notify("这个工作流最多放 500 张卡片，可分项目继续整理。");
    return;
  }
  const graph = {
    ...project.promptGraph,
    nodes: [...project.promptGraph.nodes],
    edges: [...project.promptGraph.edges],
  };
  const missing = new Map<string, Asset>();
  for (const [index, asset] of assets.entries()) {
    const existing = project.assets.find((item) => item.id === asset.id);
    if (!existing) {
      missing.set(
        asset.id,
        archive ? asset : { ...asset, inLibrary: false },
      );
    } else if (forceLibrary && existing.inLibrary === false) {
      missing.set(asset.id, { ...existing, inLibrary: undefined });
    }
    const { x, y } =
      index === 0 && at ? at : graphInsertionPoint(project, graph.nodes, at);
    const reference = {
      ...createGraphNode("reference", x, y),
      label: asset.name.slice(0, 200),
      source: { kind: "image" as const, assetId: asset.id },
    };
    graph.nodes.push(reference);
    if (!role) continue;
    const after = graphInsertionPoint(project, graph.nodes, {
      x: x + graphCardSize.width + 70,
      y,
    });
    const transform = {
      ...createGraphNode("transform", after.x, after.y),
      label: ("处理 · " + reference.label).slice(0, 200),
      role,
      anchorId: role === "replacement" ? reference.id : undefined,
    };
    graph.nodes.push(transform);
    graph.edges.push({ from: reference.id, to: transform.id });
  }
  const update = { kind: "prompt-graph" as const, graph };
  if (missing.size)
    return state.batch([
      { kind: "add", assets: [...missing.values()], nodes: [] },
      update,
    ]);
  return state.command(update);
}

export function addGraphCharacterReference(
  character: CharacterReference,
  at?: Point,
) {
  const state = useStore.getState(),
    project = state.project,
    graph = project.promptGraph;
  const { x, y } = at ?? graphInsertionPoint(project, graph.nodes);
  return state.command({
    kind: "prompt-graph",
    graph: {
      ...graph,
      nodes: [
        ...graph.nodes,
        {
          ...createGraphNode("reference", x, y),
          label: character.name.slice(0, 200),
          source: { kind: "character", character },
        },
      ],
    },
  });
}

export function addGraphTextReference(
  text: string,
  label = "文字引用",
  at?: Point,
) {
  const state = useStore.getState(),
    project = state.project,
    graph = project.promptGraph;
  const { x, y } = at ?? graphInsertionPoint(project, graph.nodes);
  const node = {
    ...createGraphNode("reference", x, y),
    label,
    source: { kind: "text" as const, text },
  };
  return state.command({
    kind: "prompt-graph",
    graph: { ...graph, nodes: [...graph.nodes, node] },
  })
    ? node.id
    : null;
}
