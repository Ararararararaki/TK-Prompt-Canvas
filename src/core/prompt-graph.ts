import { useAi } from "./ai";
import { generatedVersion } from "./prompt-history";
import { create } from "zustand";
import type { Asset, CharacterReference } from "../../shared/model";
import type { GraphPromptOptions } from "../../shared/graph-prompt-options";
import {
  characterEvidenceText,
  createGraphNode,
  isGraphImage,
  type GraphRole,
  type GraphImageSource,
  type PromptGraphNode,
  graphConnectionProblem,
  enabledGraphInputs,
  inputLane,
  graphNodeStatus,
  graphNodeText,
  graphReplacementInputs,
  graphTask,
  localGraphPlan,
  usesLocalTagOutput,
  isGenerationNode,
  type GraphInferenceReply,
  type PromptGraph,
} from "../../shared/prompt-graph";
import { useStore } from "./store";

type RunStatus = { state: "running" | "failed"; error?: string; localOnly?: boolean };
export const usePromptGraphRun = create<{
  statuses: Record<string, RunStatus>;
}>(() => ({ statuses: {} }));

function setRunStatus(id: string, status: RunStatus | null) {
  usePromptGraphRun.setState(({ statuses }) => {
    const update = { ...statuses };
    if (status) update[id] = status;
    else delete update[id];
    return { statuses: update };
  });
}

export function updatePromptGraph(
  change: (graph: PromptGraph) => PromptGraph,
): boolean {
  const state = useStore.getState();
  const graph = change(state.project.promptGraph);
  return state.command({ kind: "prompt-graph", graph });
}

export function toggleGraphSolo(from: string, to: string) {
  return updatePromptGraph((graph) => {
    const selected = graph.edges.find((e) => e.from === from && e.to === to);
    const lane = selected && inputLane(graph, selected);
    if (!selected || !lane) return graph;
    return {
      ...graph,
      edges: graph.edges.map((e) => {
        if (e === selected) return { ...e, solo: selected.solo ? undefined : true as const };
        if (e.to === to && e.solo && inputLane(graph, e) === lane)
          return { ...e, solo: undefined };
        return e;
      }),
    };
  });
}

/** Pause only this input. Leave the source, scope, placement and sibling uses intact. */
export function setGraphInputMuted(from: string, to: string, muted: boolean) {
  return updatePromptGraph((graph) => ({
    ...graph,
    edges: graph.edges.map((edge) =>
      edge.from === from && edge.to === to
        ? { ...edge, muted: muted ? true as const : undefined }
        : edge,
    ),
  }));
}

export function commitGraphInstruction(id: string, instruction: string) {
  const node = useStore
    .getState()
    .project.promptGraph.nodes.find((item) => item.id === id);
  if (!node || (node.kind !== "transform" && node.kind !== "combine"))
    return false;
  if (node.instruction === instruction) return true;
  return updatePromptGraph((graph) => ({
    ...graph,
    nodes: graph.nodes.map((item) =>
      item === node ? { ...node, instruction } : item,
    ),
  }));
}

export function connectGraphNodes(from: string, to: string): boolean {
  const state = useStore.getState();
  const problem = graphConnectionProblem(state.project.promptGraph, from, to);
  if (problem) {
    state.notify(problem);
    return false;
  }
  return updatePromptGraph((graph) => {
    const source = graph.nodes.find((node) => node.id === from);
    return {
      ...graph,
      nodes: graph.nodes.map((node) => {
        if (
          node.id !== to ||
          node.kind !== "transform" ||
          node.role !== "replacement" ||
          source?.kind !== "reference"
        )
          return node;
        if (!node.anchorId && isGraphImage(source))
          return { ...node, anchorId: from };
        return node;
      }),
      edges: [...graph.edges, { from, to }],
    };
  });
}

export function disconnectGraphNodes(from: string, to: string): boolean {
  return updatePromptGraph((graph) => ({
    ...graph,
    nodes: graph.nodes.map((node) =>
      node.id === to &&
      node.kind === "transform" &&
      (node.anchorId === from || node.identityId === from)
        ? {
            ...node,
            anchorId: node.anchorId === from ? undefined : node.anchorId,
            identityId: node.identityId === from ? undefined : node.identityId,
          }
        : node,
    ),
    edges: graph.edges.filter((edge) => edge.from !== from || edge.to !== to),
  }));
}

export function setGraphReplacementIdentity(
  target: string,
  source: PromptGraphNode,
  asIdentity = true,
): boolean {
  return updatePromptGraph((graph) => {
    const node = graph.nodes.find((item) => item.id === target);
    const replacement = node && graphReplacementInputs(graph, node);
    if (
      !replacement ||
      source.id === replacement.anchor?.id ||
      source.kind === "output"
    )
      return graph;
    const purpose = asIdentity ? ("identity" as const) : ("context" as const);
    const edges = graph.edges.map((edge) =>
      edge.to === target && edge.from === source.id
        ? { ...edge, purpose, ...(edge.slot?{slot:asIdentity?"character" as const:"free" as const}:{}) }
        : edge,
    );
    if (!edges.some((edge) => edge.from === source.id && edge.to === target))
      edges.push({ from: source.id, to: target, purpose });
    const nodes = [...graph.nodes];
    if (!nodes.some((item) => item.id === source.id)) nodes.push(source);
    return { nodes, edges };
  });
}

const active = new Map<string, Promise<string>>();

function currentProject(projectId: string) {
  const { project } = useStore.getState();
  if (project.id !== projectId) throw Error("项目已切换，原任务结果不会写入");
  return project;
}

function visit(projectId: string, id: string, force: boolean): Promise<string> {
  const key = `${projectId}/${id}`;
  const inProgress = active.get(key);
  if (inProgress) return inProgress;

  const run = async () => {
    const initial = currentProject(projectId);
    const node = initial.promptGraph.nodes.find((item) => item.id === id);
    if (!node) throw Error("卡片已删除");
    if (node.disabled) throw Error("此卡已停用，请先恢复");
    if (
      graphNodeStatus(initial, id) === "ready" &&
      (!force || node.kind === "reference" || node.manual?.trim())
    ) {
      setRunStatus(id, null);
      return graphNodeText(initial, id);
    }
    if (node.kind === "reference")
      throw Error(
        node.gallery
          ? "请在画廊节点选一张输出图"
          : "请为引用卡添加有效的图片、文字或角色",
      );
    const localOnly=usesLocalTagOutput(initial,node);
    setRunStatus(id, { state: "running",localOnly });

    if(localOnly){
      const plan=localGraphPlan(initial,id);if(plan.problem)throw Error(plan.problem);
    }else{
    const replacement = graphReplacementInputs(initial.promptGraph, node);
    if (replacement?.problem) throw Error(replacement.problem);
    const inputs = enabledGraphInputs(initial.promptGraph, id);
    if (!inputs.length) throw Error("请先连接或恢复上游卡片");
    const branches = await Promise.allSettled(
      inputs.map((upstreamId) => visit(projectId, upstreamId, false)),
    );
    const failed = branches.findIndex((branch) => branch.status === "rejected");
    if (failed !== -1) {
      const name =
        initial.promptGraph.nodes.find((item) => item.id === inputs[failed])
          ?.label || "上游卡片";
      throw Error(`「${name}」需要处理，已完成的支线已保留`);
    }

    }
    const project = currentProject(projectId);
    const latest = project.promptGraph.nodes.find((item) => item.id === id);
    if (!latest || latest.disabled || latest.kind !== node.kind)
      throw Error("卡片已变化，请重新运行");
    if (latest.manual?.trim()) return graphNodeText(project, id);
    const latestReplacement = graphReplacementInputs(
      project.promptGraph,
      latest,
    );
    if (!localOnly && latestReplacement?.problem) throw Error(latestReplacement.problem);
    if(localOnly !== usesLocalTagOutput(project,latest)) throw Error("模式已变化，请重新运行");
    const task = graphTask(project, id);
    if (!task) throw Error("上游内容已变化，请重新运行");

    let result: GraphInferenceReply;
    if (latest.kind === "output") {
      const text = task.inputs
        .filter((item) => !isGenerationNode(latest) || item.kind !== "image")
        .map((item) => {
          if (item.kind === "image") throw Error("请先为图片连接提取或组合卡");
          return item.kind === "text"
            ? item.text
            : characterEvidenceText(item.character);
        })
        .join("\n\n");
      if (!text.trim()) throw Error("上游没有可输出的提示词");
      result = { text };
    } else {
      // Regenerate the composition. Image scores have independent cache keys.
      result = await window.desktop.promptGraphRun(project,id);
    }
    const current = currentProject(projectId);
    const now = current.promptGraph.nodes.find((item) => item.id === id);
    if (
      !now ||
      now.kind === "reference" ||
      now.manual?.trim() ||
      graphTask(current, id)?.signature !== task.signature
    )
      throw Error("任务期间输入已变化，请重新运行");
    if (
      !updatePromptGraph((graph) => ({
        ...graph,
        nodes: graph.nodes.map((item) =>
          item.id === id && item.kind !== "reference"
            ? "failure" in result
              ? { ...item, lastFailure: result.failure }
              : {
                  ...item,
                  lastFailure: undefined,
                  result: { ...result, signature: task.signature },
                }
            : item,
        ),
      }))
    )
      throw Error("未能写入工作流结果");
    if ("failure" in result) throw Error(result.failure.message);
    if (latest.kind !== "output" && typeof indexedDB !== "undefined") {
      try { generatedVersion(project, id, result.text, result.model); }
      catch { useStore.getState().notify("出词成功，历史记录未保存"); }
    }
    return result.text;
  };
  const promise = Promise.resolve()
    .then(run)
    .then(
      (text) => {
        setRunStatus(id, null);
        return text;
      },
      (error) => {
        setRunStatus(id, {
          state: "failed",
          error: (error instanceof Error
            ? error.message
            : String(error)
          ).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ""),
        });
        throw error;
      },
    )
    .finally(() => active.delete(key));
  active.set(key, promise);
  return promise;
}

/** Failures stay on their own cards, leaving completed branches available for retry. */
export async function runPromptGraph(
  targetId: string,
  force = false,
): Promise<string> {
  try {
    await useAi.getState().flushConfig();
    return await visit(useStore.getState().project.id, targetId, force);
  } catch {
    return "";
  }
}

export async function cancelLocalPromptGraph(id:string){
  if(!usePromptGraphRun.getState().statuses[id]?.localOnly)return false;
  return window.desktop.promptGraphCancelLocal(useStore.getState().project.id,id);
}

/** Run the same WD14 and caption pipeline without adding temporary cards to the saved canvas. */
export async function runQuickImagePrompt(
  asset: Asset,
  role: GraphRole,
  character: CharacterReference | null,
  instruction: string,
  source?: GraphImageSource,
  fromGallery = false,
  promptOptions?: GraphPromptOptions,
  target?:string,
) {
  const { project } = useStore.getState();
  const present = project.assets.some((item) => item.id === asset.id);
  if (!present && !fromGallery) throw Error("这张图已从项目素材移除");
  if (role === "replacement" && !character) throw Error("请先选择新人物");
  const reference: Extract<PromptGraphNode, { kind: "reference" }> = {
    ...createGraphNode("reference", 0, 0),
    label: asset.name.slice(0, 200),
    source: source ?? { kind: "image", assetId: asset.id },
  };
  const identity =
    role === "replacement" && character
      ? {
          ...createGraphNode("reference", 0, 0),
          source: { kind: "character" as const, character },
        }
      : null;
  const transform = {
    ...createGraphNode("transform", 0, 0),
    role,
    instruction: instruction.trim(),
    promptOptions,
    anchorId: identity ? reference.id : undefined,
    identityId: identity?.id,
  };
  const inputs = identity ? [reference, identity] : [reference];
  await useAi.getState().flushConfig();
  return window.desktop.promptGraphRun(
    {
      ...project,
      assets: present ? project.assets : [...project.assets, asset],
      promptGraph: {
        nodes: [...inputs, transform],
        edges: inputs.map(({ id }) => ({ from: id, to: transform.id,...(identity?.id===id?{purpose:"identity" as const,replaceTarget:target?.trim()||undefined}:{}) })),
      },
    },
    transform.id,
  );
}

export function removeGraphCards(ids: string[]) {
  const removed = new Set(ids);
  return updatePromptGraph((state) => ({
    nodes: state.nodes
      .filter((item) => !removed.has(item.id))
      .map((item) =>
        item.kind === "transform" &&
        ((item.anchorId && removed.has(item.anchorId)) ||
          (item.identityId && removed.has(item.identityId)))
          ? {
              ...item,
              anchorId:
                item.anchorId && removed.has(item.anchorId)
                  ? undefined
                  : item.anchorId,
              identityId:
                item.identityId && removed.has(item.identityId)
                  ? undefined
                  : item.identityId,
            }
          : item,
      ),
    edges: state.edges.filter(
      ({ from, to }) => !removed.has(from) && !removed.has(to),
    ),
  }));
}
