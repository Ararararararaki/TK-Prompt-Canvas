import { useEffect, useState } from "react";
import {
  FileInput,
  History,
  LoaderCircle,
  Send,
  Eye,
  Download,
  Plus,
  Square,
  Shuffle,
} from "lucide-react";
import type {
  Workflow,
  GenerationPreview,
  GenerationJob,
} from "../../shared/workflows";
import { revision } from "../../shared/scene/commands";
import { graphOutputSize } from "../../shared/prompt-graph";
import { useStore } from "../core/store";
import { addImported } from "../core/actions";

export default function WorkflowPanel() {
  const p = useStore((s) => s.project),
    settings = p.generation;
  const graphOutputs = p.promptGraph.nodes.filter(
    (node) => node.kind !== "reference",
  );
  const graphOutput = graphOutputs.find(
    (node) => node.id === settings.graphOutputId,
  );
  const [workflow, setWorkflow] = useState<Workflow | null>(null),
    [saved, setSaved] = useState<{ id: string; name: string }[]>([]),
    [recent, setRecent] = useState<{ id: string; name: string }[]>([]),
    [recentId, setRecentId] = useState("");
  const [preview, setPreview] = useState<GenerationPreview | null>(null),
    [jobs, setJobs] = useState<GenerationJob[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [showJson, setShowJson] = useState(false),
    [acknowledged, setAcknowledged] = useState(false);
  const run = async <T,>(fn: () => Promise<T>) => {
    setBusy(true);
    setError("");
    try {
      return await fn();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const change = (patch: Partial<typeof settings>) => {
    setPreview(null);
    setAcknowledged(false);
    useStore.getState().command({ kind: "generation", patch });
  };
  const adopt = async (w: Workflow | null) => {
    if (!w) return;
    setWorkflow(w);
    change({
      workflowId: w.id,
      bindings: {},
      parameters: {},
      ...(w.history ? { graphOutputId: null } : {}),
    });
    setSaved(await window.desktop.generationWorkflows());
  };
  useEffect(() => {
    void run(async () => {
      setSaved(await window.desktop.generationWorkflows());
      setJobs(await window.desktop.generationJobs());
      if (settings.workflowId)
        setWorkflow(await window.desktop.generationLoad(settings.workflowId));
    });
  }, []);
  useEffect(() => {
    if (preview && preview.revision !== revision(p)) {
      setPreview(null);
      setAcknowledged(false);
    }
  }, [p, preview]);
  useEffect(() => {
    let ended = false,
      timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const current = await window.desktop.generationJobs();
        const next = [];
        for (const job of current.slice(0, 30))
          next.push(
            ["queued", "running", "submitting"].includes(job.status)
              ? await window.desktop.generationStatus(job.id)
              : job,
          );
        if (!ended) setJobs(next);
      } catch (e) {
        if (!ended) setError(String(e));
      }
      if (!ended) timer = setTimeout(() => void poll(), 1800);
    }
    void poll();
    return () => {
      ended = true;
      clearTimeout(timer);
    };
  }, []);
  const binding = (name: string) =>
    settings.bindings[name] || workflow?.defaults[name];
  return (
    <div className="workflow-workspace">
      <section className="workflow-config">
        <div className="section-label">工作流来源</div>
        <select
          aria-label="已保存工作流"
          value={settings.workflowId || ""}
          onChange={(e) =>
            void run(async () =>
              adopt(await window.desktop.generationLoad(e.target.value)),
            )
          }
        >
          <option value="">选择已导入的 API 工作流…</option>
          {saved.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
        <div className="workflow-source-buttons">
          <button
            disabled={busy}
            onClick={() =>
              void run(async () =>
                adopt(await window.desktop.generationImport()),
              )
            }
          >
            <FileInput size={14} />
            导入 API JSON
          </button>
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const list = await window.desktop.generationRecent();
                setRecent(list);
                setRecentId(list[0]?.id || "");
              })
            }
          >
            <History size={14} />
            最近工作流
          </button>
        </div>
        {recent.length > 0 && (
          <div className="workflow-history-select">
            <select
              aria-label="ComfyUI 最近工作流"
              value={recentId}
              onChange={(e) => setRecentId(e.target.value)}
            >
              {recent.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
            <button
              disabled={busy || !recentId}
              onClick={() =>
                void run(async () =>
                  adopt(await window.desktop.generationFromHistory(recentId)),
                )
              }
            >
              读取
            </button>
          </div>
        )}
        <p className="hint">
          使用 API
          JSON，或读取曾在当前宿主运行的工作流。原工作流文件保持只读；参数替换先预览。
        </p>
        <div className="section-label">提示词与种子</div>
        <label>
          正向内容
          <select
            aria-label="工作流正向内容"
            value={
              settings.graphOutputId
                ? `graph:${settings.graphOutputId}`
                : workflow?.history
                  ? "history"
                  : settings.positiveMode
            }
            onChange={(e) => {
              const value = e.target.value;
              if (value.startsWith("graph:"))
                change({ graphOutputId: value.slice(6) });
              else if (value === "history") change({ graphOutputId: null });
              else
                change({
                  graphOutputId: null,
                  positiveMode: value as "global" | "moss",
                });
            }}
          >
            {workflow?.history ? (
              <option value="history">使用历史提示词</option>
            ) : (
              <>
                <option value="global">各区域描述 · 纯文本（不含 bbox）</option>
                <option value="moss">完整 MOSS Layout（含 bbox）</option>
              </>
            )}
            {graphOutputs.map((node) => {
              const { width, height } = graphOutputSize(p, node);
              return (
                <option key={node.id} value={`graph:${node.id}`}>
                  {node.label || "输出"}
                  {!workflow?.history && ` · ${width} × ${height}`}
                </option>
              );
            })}
            {settings.graphOutputId && !graphOutput && (
              <option value={`graph:${settings.graphOutputId}`}>
                输出卡已删除
              </option>
            )}
          </select>
        </label>
        {workflow?.history ? (
          <p className="hint">
            融模、LoRA、采样、尺寸和负向词沿用历史。选输出卡时只换正向提示词。
          </p>
        ) : (
          <>
            <label>
              负向提示词
              <textarea
                aria-label="工作流负向提示词"
                value={settings.negativePrompt}
                onChange={(e) => change({ negativePrompt: e.target.value })}
                placeholder="绑定后替换工作流负向输入"
              />
            </label>
            <label>
              种子
              <div className="workflow-seed">
                <input
                  aria-label="生成种子"
                  type="number"
                  min="0"
                  max={Number.MAX_SAFE_INTEGER}
                  value={settings.seed}
                  onChange={(e) => {
                    const seed = Number(e.target.value);
                    if (Number.isSafeInteger(seed) && seed >= 0)
                      change({ seed });
                  }}
                />
                <button
                  aria-label="随机生成种子"
                  onClick={() =>
                    change({
                      seed: crypto.getRandomValues(new Uint32Array(1))[0],
                    })
                  }
                >
                  <Shuffle size={14} />
                </button>
              </div>
            </label>
          </>
        )}
        {workflow && !workflow.history && (
          <>
            <div className="section-label">
              输入绑定 · {Object.keys(workflow.graph).length} 个节点
            </div>
            {(
              [
                ["positive", "正向提示词", "STRING"],
                ["negative", "负向提示词", "STRING"],
                ["seed", "种子", "INT"],
                ["width", "输出宽度", "INT"],
                ["height", "输出高度", "INT"],
                ["reference", "换人原图", "COMBO"],
                ["loras", "TK LoRA 堆", "STRING"],
                ["steps", "步数", "INT"],
                ["cfg", "CFG", "FLOAT"],
              ] as const
            ).map(([name, label, type]) => {
              const current = binding(name),
                value = current?.nodeId
                  ? current.nodeId + ":" + current.input
                  : "";
              const fields = workflow.fields
                .filter((f) =>
                  type === "FLOAT"
                    ? ["INT", "FLOAT"].includes(f.type)
                    : f.type === type,
                )
                .filter((f) => name !== "loras" || f.input === "lora_syntax")
                .filter(
                  (f) =>
                    name !== "reference" ||
                    (f.input === "image" &&
                      workflow.graph[f.nodeId]?.class_type === "LoadImage"),
                );
              const bound = workflow.fields.find((f) => f.key === value);
              return (
                <label key={name}>
                  {label}
                  <select
                    aria-label={`绑定 ${label}`}
                    value={value}
                    onChange={(e) => {
                      const f = workflow.fields.find(
                        (v) => v.key === e.target.value,
                      );
                      change({
                        bindings: {
                          ...settings.bindings,
                          [name]: f
                            ? { nodeId: f.nodeId, input: f.input }
                            : { nodeId: "", input: "" },
                        },
                      });
                    }}
                  >
                    <option value="">
                      {name === "positive"
                        ? "必须指定正向输入"
                        : name === "reference"
                          ? "自动辨认接入采样的 LoadImage"
                          : "保留工作流原值"}
                    </option>
                    {fields.map((f) => (
                      <option key={f.key} value={f.key}>
                        {f.nodeId} · {f.title} / {f.input}
                      </option>
                    ))}
                  </select>
                  {["steps", "cfg"].includes(name) && value && (
                    <input
                      aria-label={`工作流 ${label}`}
                      type="number"
                      step={name === "cfg" ? 0.1 : 1}
                      value={
                        (settings.parameters[name] as number) ??
                        (typeof bound?.value === "number" ? bound.value : 0)
                      }
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v))
                          change({
                            parameters: { ...settings.parameters, [name]: v },
                          });
                      }}
                    />
                  )}
                </label>
              );
            })}
          </>
        )}
      </section>
      <section className="workflow-review">
        <div className="workflow-review-header">
          <div>
            <strong>提交预览</strong>
            <small>实际 API 图、参数差异与 LoRA 权重</small>
          </div>
          <button
            className="workflow-preview-button"
            disabled={busy || !workflow}
            onClick={() =>
              void run(async () => {
                setPreview(
                  await window.desktop.generationPreview(
                    useStore.getState().project,
                  ),
                );
                setAcknowledged(false);
              })
            }
          >
            {busy ? (
              <LoaderCircle size={14} className="spin" />
            ) : (
              <Eye size={14} />
            )}
            生成提交预览
          </button>
        </div>
        {error && (
          <p className="generation-error" role="alert">
            {error}
          </p>
        )}
        <div className="workflow-review-body">
          {preview ? (
            <>
              <div
                className={
                  "workflow-plan-status " +
                  (preview.errors.length ? "invalid" : "valid")
                }
              >
                <strong>
                  {preview.errors.length
                    ? `${preview.errors.length} 项错误，暂不能提交`
                    : "预览已就绪"}
                </strong>
                <span>{preview.name}</span>
              </div>
              {preview.errors.map((e, i) => (
                <p className="workflow-plan-error" key={i}>
                  {e}
                </p>
              ))}
              {preview.warnings.map((w, i) => (
                <p className="workflow-plan-warning" key={i}>
                  {w}
                </p>
              ))}
              {preview.reference && (
                <p className="hint">
                  使用原图「{preview.reference.name}」 · LoadImage{" "}
                  {preview.reference.nodeId}
                </p>
              )}
              <div className="workflow-loras-summary">
                {preview.loras.map((l, index) => (
                  <div key={`${l.path}-${index}`}>
                    <span>{l.path}</span>
                    <strong>
                      {l.weight} / {l.clipWeight}
                    </strong>
                    <small>{l.baseModel}</small>
                  </div>
                ))}
              </div>
              <div className="workflow-diff">
                {preview.changes.map((v, i) => (
                  <article key={i}>
                    <div>
                      <span>
                        {v.nodeId} / {v.input}
                      </span>
                      <small>
                        {Array.isArray(v.before)
                          ? "替换原输入连接"
                          : "替换原值"}
                      </small>
                    </div>
                    <pre>
                      {typeof v.after === "string"
                        ? v.after
                        : JSON.stringify(v.after)}
                    </pre>
                  </article>
                ))}
              </div>
              <button
                className="workflow-json-toggle"
                onClick={() => setShowJson((v) => !v)}
              >
                {showJson ? "收起" : "查看"}完整 API JSON
              </button>
              {showJson && (
                <pre className="workflow-json" data-testid="workflow-api-json">
                  {JSON.stringify(preview.graph, null, 2)}
                </pre>
              )}
            </>
          ) : (
            <div className="workflow-review-empty">
              <Eye size={33} strokeWidth={1} />
              <p>先选择工作流，再核对实际提交内容</p>
              <span>确认后发送到现有 ComfyUI；工作流由其现有队列执行。</span>
            </div>
          )}
        </div>
        {preview && (
          <div className="workflow-confirm">
            <label>
              <input
                aria-label="已核对工作流和 LoRA"
                type="checkbox"
                checked={acknowledged}
                onChange={(e) => setAcknowledged(e.target.checked)}
              />
              已核对工作流、模型、LoRA 权重与提示词
            </label>
            <div>
              <button
                onClick={() =>
                  void window.desktop.exportJson(
                    p.name + "-comfy-api",
                    JSON.stringify(preview.graph, null, 2),
                  )
                }
              >
                <Download size={13} />
                导出 API JSON
              </button>
              <button
                className="workflow-submit"
                disabled={busy || !!preview.errors.length || !acknowledged}
                onClick={() =>
                  void run(async () => {
                    const job = await window.desktop.generationSubmit(
                      preview.id,
                      useStore.getState().project,
                    );
                    setJobs((v) => [job, ...v]);
                    setPreview(null);
                  })
                }
              >
                <Send size={14} />
                确认发送到 ComfyUI
              </button>
            </div>
          </div>
        )}
        <div className="generation-jobs">
          <div className="section-label">Canvas 提交的任务 · {jobs.length}</div>
          {jobs.slice(0, 10).map((job) => (
            <article key={job.id}>
              <div>
                <strong>{job.name}</strong>
                <small>
                  {new Date(job.created).toLocaleString()} ·{" "}
                  {job.promptId?.slice(0, 8)}
                </small>
              </div>
              <span>
                {
                  {
                    submitting: "正在提交",
                    queued: "排队中",
                    running: "生成中",
                    completed: "已完成",
                    failed: "失败",
                    canceled: "已取消",
                    unknown: "状态待核对",
                  }[job.status]
                }
              </span>
              {job.status === "completed" ? (
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const projectId = useStore.getState().project.id;
                      const result = await window.desktop.generationCollect(
                        job.id,
                      );
                      if (projectId !== useStore.getState().project.id)
                        throw Error("已切换项目，请在目标项目重新回收");
                      addImported(result);
                    })
                  }
                >
                  <Plus size={13} />
                  回收 {job.imageCount} 张到画布
                </button>
              ) : ["queued", "running"].includes(job.status) ? (
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const next = await window.desktop.generationCancel(
                        job.id,
                      );
                      setJobs((v) =>
                        v.map((j) => (j.id === job.id ? next : j)),
                      );
                    })
                  }
                >
                  <Square size={12} />
                  取消此任务
                </button>
              ) : null}
              {job.message && <p>{job.message}</p>}
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
