import {
  applyGraphNodePreset,
  type GraphNodePreset,
} from "../../shared/graph-presets";
import { createGraphNode } from "../../shared/prompt-graph";
import type { Point } from "../../shared/scene/geometry";
import { useStore } from "./store";
import { updatePromptGraph } from "./prompt-graph";
import { graphInsertionPoint, isWorkflowView } from "./workbench-view";

export const graphNodePresetMime = "application/x-tk-graph-node-preset";

export function applyPresetToGraphNode(id: string, preset: GraphNodePreset) {
  const node = useStore
    .getState()
    .project.promptGraph.nodes.find((item) => item.id === id);
  if (
    !node ||
    node.disabled ||
    (node.kind !== "transform" && node.kind !== "combine")
  )
    return false;
  return updatePromptGraph((graph) => ({
    ...graph,
    nodes: graph.nodes.map((item) =>
      item === node ? applyGraphNodePreset(node, preset,useStore.getState().project.workspace.graphPromptDefaults) : item,
    ),
  }));
}

export function addGraphNodePreset(preset: GraphNodePreset, at?: Point) {
  const state = useStore.getState();
  const project = state.project;
  const { x, y } =
    at ?? graphInsertionPoint(project, project.promptGraph.nodes);
  const base =
    preset.kind === "transform"
      ? createGraphNode("transform", x, y)
      : createGraphNode("combine", x, y);
  const node = applyGraphNodePreset({ ...base, label: preset.name }, preset,project.workspace.graphPromptDefaults);
  if (
    !updatePromptGraph((graph) => ({ ...graph, nodes: [...graph.nodes, node] }))
  )
    return;
  if (!isWorkflowView(project)) state.workspace({ editorView: "workflow" });
  state.notify("已加入工作流画布");
  return node.id;
}
