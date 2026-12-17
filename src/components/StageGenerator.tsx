import { StageLoras } from "./StageLoras";
import { useEffect, useState, useRef } from "react";
import type { Project } from "../../shared/model";
import type { GenerationPreview, Workflow } from "../../shared/workflows";
import type { LoraLibrary } from "../../shared/loras";
import {
  initialStage,
  stageWorkflowId,
  stageRequest,
  type StageSettings,
} from "../../shared/stage-generation";
import { useStore } from "../core/store";
import { archiveAssetsOnly } from "../core/actions";

function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}
type Run = {
  job?: string;
  images?: string[];
  selected?: string;
  message?: string;
  failed?: boolean;
};
export function useStageResults(project: Project) {
  const key = "stage.outputs." + project.id;
  const [items, set] = useState<Record<string, Run>>(() => read(key, {}));
  const mem = useRef(items);
  function update(id: string, patch: Run) {
    if (useStore.getState().project.id !== project.id) return;
    const all = { ...mem.current, [id]: { ...mem.current[id], ...patch } };
    mem.current = all;
    set(all);
    localStorage.setItem(key, JSON.stringify(all));
  }
  useEffect(() => {
    mem.current = read(key, {});
    set(mem.current);
    let stop = false;
    const pending = new Set<string>();
    async function check(id: string, job: string) {
      if (pending.has(job)) return;
      pending.add(job);
      const valid = () =>
        !stop &&
        mem.current[id]?.job === job &&
        useStore.getState().project.id === project.id;
      try {
        const status = await window.desktop.generationStatus(job);
        if (!valid()) return;
        if (status.status === "completed") {
          const data = await window.desktop.generationCollect(job);
          if (!valid()) return;
          if (!data.assets.length)
            throw Error(data.errors.join(" ") || "没有输出图片");
          if (!archiveAssetsOnly(data.assets)) throw Error("图片未能保存");
          const images = [
            ...data.assets.map((a) => a.id),
            ...(mem.current[id]?.images ?? []),
          ].slice(0, 32);
          update(id, {
            job: undefined,
            images,
            selected: images[0],
            message: data.errors.join(" ") || "已生成并存入素材",
          });
        } else if (["failed", "canceled"].includes(status.status))
          update(id, {
            job: undefined,
            message: status.message || "生图失败或取消",
          });
        else if (status.status === "unknown")
          throw Error(status.message || "暂时无法取得进度");
        else {
          const message = status.status === "running" ? "正在生图…" : "排队中…";
          if (mem.current[id]?.message !== message) update(id, { message });
        }
      } catch (err) {
        if (valid()) update(id, { failed: true, message: String(err) });
      } finally {
        pending.delete(job);
      }
    }
    function poll() {
      for (const [id, r] of Object.entries(mem.current))
        if (r.job && !r.failed) void check(id, r.job);
    }
    poll();
    const timer = setInterval(poll, 2200);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [key]);
  return { items, update };
}

const ratios = [
  [1, 1],
  [2, 3],
  [3, 4],
  [4, 5],
  [5, 7],
  [7, 12],
  [9, 16],
  [9, 19],
  [9, 21],
];
export function StageGenerator({
  id,
  prompt,
  close,
  advanced,
  submitted,
  busy,
}: {
  id: string;
  prompt: string;
  close: () => void;
  advanced: () => void;
  submitted: (job: string) => void;
  busy: boolean;
}) {
  const p = useStore((s) => s.project);
  const key = "stage.options." + p.id,
    draftKey = key + "." + id;
  const [c, set] = useState<StageSettings>(() => ({
    ...initialStage,
    ...read(key, {}),
  }));
  const [custom, setCustom] = useState(() => localStorage.getItem(draftKey));
  const text = custom ?? prompt;
  const [wf, W] = useState<Workflow>(),
    [library, L] = useState<LoraLibrary>(),
    [error, E] = useState(""),
    [loading, B] = useState(false);
  const [plan, P] = useState<{ data: GenerationPreview; request: Project }>();
  const panel = useRef<HTMLDivElement>(null);
  function load() {
    P(undefined);
    E("");
    B(true);
    Promise.all([
      window.desktop.generationLoad(stageWorkflowId).then(W),
      window.desktop.loraLibrary().then(L),
    ])
      .catch((e) => E(String(e)))
      .finally(() => B(false));
  }
  useEffect(() => {
    load();
    panel.current?.scrollIntoView({ block: "nearest" });
  }, []);
  useEffect(() => {
    P(undefined);
  }, [text, p]);
  function patch(v: Partial<StageSettings>) {
    const next = { ...c, ...v };
    P(undefined);
    set(next);
    localStorage.setItem(key, JSON.stringify(next));
  }
  function values(v: StageSettings["values"]) {
    patch({ values: { ...c.values, ...v } });
  }
  const width = Number(c.values["130:width"] ?? 1024),
    height = Number(c.values["130:height"] ?? 1536);
  function size(w: number, h: number) {
    values({ "130:width": w, "130:height": h });
  }
  function scale(x: number, y: number, side: number) {
    const round = (v: number) => Math.max(64, Math.round(v / 16) * 16);
    size(
      round((side * x) / Math.max(x, y)),
      round((side * y) / Math.max(x, y)),
    );
  }
  function field(k: string, label: string) {
    const f = wf?.fields.find((v) => v.key === k);
    if (!f) return null;
    const val = String(c.values[k] ?? f.value);
    return (
      <label key={k}>
        {label}
        {f.options ? (
          <select
            title={val}
            value={val}
            onChange={(e) => values({ [k]: e.target.value })}
          >
            {!f.options.includes(val) && (
              <option value={val}>缺失 · {val}</option>
            )}
            {f.options.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        ) : (
          <input
            type="number"
            step={
              ["steps", "width", "height", "seed", "batch_size"].includes(
                f.input,
              )
                ? 1
                : 0.05
            }
            value={val}
            onChange={(e) => values({ [k]: Number(e.target.value) })}
          />
        )}
      </label>
    );
  }
  function sampler(node: string, label: string) {
    return (
      <section>
        <b>{label}</b>
        {field(node + ":steps", "步数")}
        {field(node + ":cfg", "CFG")}
        {field(node + ":sampler_name", "采样器")}
        {field(node + ":scheduler", "调度器")}
        {field(node + ":denoise", "降噪")}
        {!c.random && field(node + ":seed", "种子")}
      </section>
    );
  }
  async function generate() {
    B(true);
    E("");
    try {
      if (!plan) {
        const request = stageRequest(p, c, text);
        const data = await window.desktop.generationPreview(request);
        if (useStore.getState().project === p) P({ request, data });
        else E("方案已变化，请重新预览");
      } else {
        const job = await window.desktop.generationSubmit(
          plan.data.id,
          plan.request,
        );
        submitted(job.id);
        P(undefined);
      }
    } catch (e) {
      P(undefined);
      E(String(e));
    } finally {
      B(false);
    }
  }
  return (
    <div
      className="stage-gen"
      ref={panel}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <section>
        <strong>MOSS 文生图</strong>
        <button onClick={load} disabled={loading}>
          刷新模型
        </button>
        <button onClick={advanced}>其他工作流</button>
        <button onClick={close}>收起生图</button>
      </section>
      <fieldset disabled={loading}>
        <section>
          <b>正向提示词</b>
          {custom === null ? "跟随方案" : "独立编辑"}
          <button
            onClick={() => {
              localStorage.removeItem(draftKey);
              setCustom(null);
            }}
          >
            恢复跟随方案
          </button>
        </section>
        <textarea
          aria-label="生图正向提示词"
          placeholder="直接写提示词，或使用上方方案结果"
          value={text}
          onChange={(e) => {
            setCustom(e.target.value);
            localStorage.setItem(draftKey, e.target.value);
          }}
        />
        <textarea
          aria-label="生图负向提示词"
          rows={1}
          placeholder="负向提示词"
          value={String(c.values["68:text"] ?? "")}
          onChange={(e) => values({ "68:text": e.target.value })}
        />
        <section>
          {field("1:unet_name", "扩散模型")}
          {field("1:weight_dtype", "数据类型")}
          {field("120:clip_name", "文本编码器")}
          {field("123:vae_name", "VAE")}
        </section>
        <small>
          列出 ComfyUI 的全部 UNet，需与 MOSS 编码器和 VAE
          兼容。生图参数在本项目共用。
        </small>
        <StageLoras
          c={c}
          patch={patch}
          library={library}
          saved={(group) =>
            L((prev) =>
              prev
                ? {
                    ...prev,
                    groups: [
                      ...prev.groups.filter((g) => g.id !== group.id),
                      group,
                    ],
                  }
                : prev,
            )
          }
        />
        <section>
          <b>画幅</b>
          {ratios.map(([x, y]) => (
            <button
              key={y + ":" + x}
              aria-pressed={
                Math.abs(
                  Math.min(width, height) / Math.max(width, height) - x / y,
                ) < 0.006
              }
              onClick={() =>
                width > height
                  ? scale(y, x, Math.max(width, height))
                  : scale(x, y, Math.max(width, height))
              }
            >
              {width > height ? y + ":" + x : x + ":" + y}
            </button>
          ))}
          <button onClick={() => size(height, width)}>横竖互换</button>
        </section>
        <section>
          {field("130:width", "宽")}
          {field("130:height", "高")}
          {field("121:batch_size", "张数")}
          {[768, 1024, 1280, 1536, 1792, 2048].map((n) => (
            <button
              key={n}
              aria-pressed={Math.max(width, height) === n}
              onClick={() => scale(width, height, n)}
            >
              长边 {n}
            </button>
          ))}
        </section>
        <section>
          {(
            [
              ["second", "二次采样"],
              ["upscale", "放大"],
              ["random", "各阶段随机种子"],
            ] as const
          ).map(([k, name]) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={c[k]}
                onChange={(e) => patch({ [k]: e.target.checked })}
              />
              {name}
            </label>
          ))}
        </section>
        {sampler("3", "首采")}
        {c.second && sampler("106", "二采")}
        {c.upscale && (
          <>
            {(c.values["91:mode_type"] ?? "None") !== "None" ? (
              sampler("91", "放大")
            ) : (
              <small>重绘模式为 None，仅使用放大模型，不做分块重绘。</small>
            )}
            <section>
              {field("86:model_name", "放大模型")}
              {field("91:upscale_by", "倍数")}
              {field("91:mode_type", "重绘模式")}
              {(c.values["91:mode_type"] ?? "None") !== "None" && (
                <>
                  {field("91:tile_width", "分块宽")}
                  {field("91:tile_height", "分块高")}
                </>
              )}
            </section>
          </>
        )}
        <section>
          <button
            className="graph-button graph-primary"
            disabled={busy || !wf || !text.trim() || !!plan?.data.errors.length}
            onClick={() => void generate()}
          >
            {loading ? "处理中…" : plan ? "确认提交 ComfyUI" : "预览生图参数"}
          </button>
          {plan && <button onClick={() => P(undefined)}>取消预览</button>}预计{" "}
          {Math.round(
            width * (c.upscale ? Number(c.values["91:upscale_by"] ?? 2) : 1),
          )}{" "}
          ×{" "}
          {Math.round(
            height * (c.upscale ? Number(c.values["91:upscale_by"] ?? 2) : 1),
          )}
        </section>
      </fieldset>
      {plan && (
        <details>
          <summary>
            查看实际提交的 {Object.keys(plan.data.graph).length} 个节点
          </summary>
          <pre>{JSON.stringify(plan.data.graph, null, 2)}</pre>
        </details>
      )}
      <div role="status">
        {[
          error,
          ...(library?.warnings.filter((w) =>
            library.groups.some((g) => g.id === c.group && w.includes(g.name)),
          ) ?? []),
          ...(plan?.data.errors ?? []),
          ...(plan?.data.warnings ?? []),
        ]
          .filter(Boolean)
          .join(" · ")}
      </div>
    </div>
  );
}
