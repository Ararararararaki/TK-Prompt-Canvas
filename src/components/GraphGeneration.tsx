import { useEffect, useState } from "react";
import type { Project } from "../../shared/model";
import {
  enabledGraphInputs,
  graphNodeText,
  isGenerationNode,
  isGraphImage,
  type GraphGenerationNode,
} from "../../shared/prompt-graph";
import { revision } from "../../shared/scene/commands";
import type {
  GenerationJob,
  GenerationPreview,
  WorkflowListEntry,
} from "../../shared/workflows";
import { addImported, archiveAssetsOnly } from "../core/actions";
import { runPromptGraph } from "../core/prompt-graph";
import { useStore } from "../core/store";

const jobLabels: Record<GenerationJob["status"], string> = {
  submitting: "正在提交",
  queued: "排队中",
  running: "生成中",
  completed: "已完成",
  failed: "失败",
  canceled: "已取消",
  unknown: "状态待核对",
};

function forGeneration(project: Project, id: string) {
  const node = project.promptGraph.nodes.find((item) => item.id === id);
  if (!isGenerationNode(node) || node.disabled || !node.workflowId)
    throw Error("请先选择生图模板");
  const defaults = project.generation;
  const sameWorkflow = defaults.workflowId === node.workflowId;
  return {
    ...project,
    generation: {
      ...defaults,
      workflowId: node.workflowId,
      graphOutputId: node.id,
      bindings: sameWorkflow ? defaults.bindings : {},
      parameters: sameWorkflow ? defaults.parameters : {},
    },
  };
}

export default function GraphGeneration({
  node,
  templates,
  setTemplates,
  onUpdate,
}: {
  node: GraphGenerationNode;
  templates: WorkflowListEntry[];
  setTemplates: (templates: WorkflowListEntry[]) => void;
  onUpdate: (
    update: (item: GraphGenerationNode) => GraphGenerationNode,
  ) => boolean;
}) {
  const project = useStore((s) => s.project);
  const [preview, setPreview] = useState<GenerationPreview | null>(null);
  const [job, setJob] = useState<GenerationJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const plan = preview?.revision === revision(project) ? preview : null;
  const trackedJob = node.jobId === job?.id ? job : null;
  const historical = templates.find(
    (item) => item.id === node.workflowId,
  )?.historical;
  const hasInput =
    !!node.manual?.trim() ||
    enabledGraphInputs(project.promptGraph, node.id).some(
      (id) =>
        !isGraphImage(project.promptGraph.nodes.find((item) => item.id === id)),
    );

  useEffect(() => {
    const id = node.jobId;
    if (!id) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll(id: string) {
      try {
        const result = await window.desktop.generationStatus(id);
        if (!active) return;
        setJob(result);
        if (
          result.status === "queued" ||
          result.status === "running" ||
          result.status === "submitting"
        )
          timer = setTimeout(() => void poll(id), 1800);
      } catch (error) {
        if (active) setError(String(error));
      }
    }
    void poll(id);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [node.jobId]);

  async function run(body: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await body();
    } catch (error) {
      setError(
        (error instanceof Error ? error.message : String(error)).replace(
          /^Error invoking remote method '[^']+': (?:Error: )?/,
          "",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  function selectTemplate(id: string | null) {
    if (useStore.getState().project.id !== project.id) return;
    onUpdate((item) => ({ ...item, workflowId: id, jobId: undefined }));
    setPreview(null);
  }

  async function prepare() {
    setPreview(null);
    if ((!historical || hasInput) && !(await runPromptGraph(node.id)))
      throw Error("请先完成上游提示词");
    const current = useStore.getState().project;
    if (current.id !== project.id) return;
    const prepared = forGeneration(current, node.id);
    if (prepared.generation.workflowId !== node.workflowId) return;
    setPreview(await window.desktop.generationPreview(prepared));
  }

  async function submit(plan: GenerationPreview) {
    const current = useStore.getState().project;
    if (current.id !== project.id) return;
    const result = await window.desktop.generationSubmit(
      plan.id,
      forGeneration(current, node.id),
    );
    setPreview(null);
    if (useStore.getState().project.id !== project.id) return;
    onUpdate((item) =>
      item.workflowId === plan.workflowId
        ? { ...item, jobId: result.id }
        : item,
    );
    setJob(result);
  }

  return (
    <section
      className="graph-generation graph-inputs"
      aria-label="生图节点设置"
    >
      <label>
        生图模板
        <select
          aria-label="节点生图模板"
          value={node.workflowId ?? ""}
          disabled={busy}
          onChange={(event) =>
            selectTemplate(event.currentTarget.value || null)
          }
        >
          <option value="">选择已保存模板…</option>
          {templates.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
          {node.workflowId &&
            !templates.some((item) => item.id === node.workflowId) && (
              <option value={node.workflowId}>当前模板</option>
            )}
        </select>
      </label>
      <div className="graph-inline">
        <button
          className="graph-button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const template = await window.desktop.generationImport();
              if (!template) return;
              selectTemplate(template.id);
              setTemplates(await window.desktop.generationWorkflows());
            })
          }
        >
          导入 API 模板
        </button>
        <button
          className="graph-button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const recent = (await window.desktop.generationRecent()).find(
                (item) => item.image,
              );
              if (!recent) throw Error("最近记录里没有成功出图。");
              const template = await window.desktop.generationFromHistory(
                recent.id,
              );
              selectTemplate(template.id);
              setTemplates(await window.desktop.generationWorkflows());
            })
          }
        >
          读取最近出图
        </button>
        <button
          className="graph-button graph-primary"
          disabled={busy || !node.workflowId || (!historical && !hasInput)}
          onClick={() => void run(prepare)}
        >
          预览生图提交
        </button>
      </div>
      {historical && <small>尺寸沿用原工作流。接入提示词后只换正向词。</small>}
      {error && (
        <p className="graph-error" role="alert">
          {error}
        </p>
      )}
      {plan && (
        <section className="graph-inputs" aria-label="节点生图预览">
          <strong>
            {plan.historyMode === "original"
              ? "完整复跑 · 原提示词与原参数"
              : plan.historyMode === "canvas-positive"
                ? "完整历史 · 只换正向提示词"
                : plan.reference
                  ? `图生图 · 原图 ${plan.reference.name}`
                  : "仅提交提示词"}
          </strong>
          {plan.historyMode !== "original" && (
            <textarea
              readOnly
              aria-label="节点提交提示词"
              value={graphNodeText(project, node.id)}
            />
          )}
          {plan.loras.map((item, index) => (
            <small key={`${item.path}-${index}`} title={item.path}>
              {item.path} · {item.weight} / {item.clipWeight}
            </small>
          ))}
          {plan.warnings.map((warning) => (
            <small key={warning}>{warning}</small>
          ))}
          {plan.errors.map((issue) => (
            <small key={issue} className="graph-error">
              {issue}
            </small>
          ))}
          {plan.historyMode && (
            <details>
              <summary>查看完整 API JSON</summary>
              <pre className="workflow-json">
                {JSON.stringify(plan.graph, null, 2)}
              </pre>
            </details>
          )}
          <button
            className="graph-button graph-primary"
            disabled={busy || !!plan.errors.length}
            onClick={() => void run(() => submit(plan))}
          >
            确认发送到 ComfyUI
          </button>
        </section>
      )}
      {trackedJob && (
        <div className="graph-inline">
          <span role="status" title={trackedJob.message}>
            {jobLabels[trackedJob.status]}
          </span>
          {trackedJob.status === "completed" && trackedJob.imageCount > 0 && (
            <>
              <button
                className="graph-button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const images = await window.desktop.generationCollect(
                      trackedJob.id,
                    );
                    if (useStore.getState().project.id === project.id)
                      addImported(
                        images,
                        { x: node.x + 336, y: node.y },
                        true,
                        false,
                      );
                  })
                }
              >
                回收 {trackedJob.imageCount} 张到画布
              </button>
              <button
                className="graph-button"
                disabled={busy}
                title="仅存入左侧项目素材，不在画布上新建节点"
                onClick={() =>
                  void run(async () => {
                    const images = await window.desktop.generationCollect(
                      trackedJob.id,
                    );
                    if (useStore.getState().project.id === project.id) {
                      if (images.errors.length)
                        useStore.getState().notify(images.errors.join("\n"));
                      archiveAssetsOnly(images.assets);
                    }
                  })
                }
              >
                存入项目素材
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
